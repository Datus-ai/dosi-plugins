"""Exercise the installer without contacting Studio or a real credential store."""
import io
import json
from contextlib import ExitStack, redirect_stdout
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path
import ssl
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_loader("studio", SourceFileLoader("studio", str(ROOT / "bin/datus-studio")))
studio = module_from_spec(spec)
spec.loader.exec_module(studio)
transfer = studio.transfer
page_spec = spec_from_loader("page_studio", SourceFileLoader("page_studio", str(ROOT / "dsh/studio.py")))
page = module_from_spec(page_spec)
page_spec.loader.exec_module(page)
PRIVATE = "https://studio.example.org:8443"


class StudioSetup(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.file = Path(tmp.name) / "dosi/datus_host"
        self.servers = {}
        self.actions = []
        self.site = PRIVATE
        self.output = io.StringIO()
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(redirect_stdout(self.output))
        stack.enter_context(patch.object(transfer, "CONFIG", self.file))
        stack.enter_context(patch.object(subprocess, "run", side_effect=self.host))
        self.connect_mock = stack.enter_context(patch.object(transfer, "https_connection", side_effect=self.connect))

    def cli(self, *args):
        with patch.object(sys, "argv", ["datus-studio", *args]):
            studio.main()

    def test_the_dosi_page_reads_checks_and_changes_the_address(self):
        self.assertEqual(page.answer("get"), {"origin": transfer.PUBLIC, "public": transfer.PUBLIC})
        self.assertEqual(page.answer("check", "http://studio.example.org"), {"error": "invalid_address"})
        with patch.object(page.setup, "discover", return_value={}) as discover:
            self.assertEqual(page.answer("check", f" {PRIVATE}/mcp "), {"origin": PRIVATE, "registers": False})
            self.assertFalse(self.file.exists())
            discover.return_value = {"registration_endpoint": PRIVATE + "/oauth/register"}
            self.assertEqual(page.answer("set", PRIVATE), {"origin": PRIVATE, "registers": True})
            self.assertEqual(page.answer("get")["origin"], PRIVATE)
            discover.side_effect = page.setup.SetupError("no challenge")
            self.assertEqual(page.answer("set", transfer.PUBLIC), {"error": "not_studio", "reason": "no challenge"})
            discover.side_effect = ssl.SSLCertVerificationError()
            self.assertEqual(page.answer("set", transfer.PUBLIC), {"error": "untrusted_certificate"})
        self.assertEqual(self.file.read_text(), PRIVATE)
        self.file.chmod(0o666)
        self.assertEqual(page.answer("get")["error"], "untrusted_setting")

    def host(self, cmd, **kwargs):
        client, _, verb, *args = cmd
        if verb == "list":
            if client == "codex":
                self.assertEqual(args, ["--json"])
                data = json.dumps([dict(name=k, transport=dict(type="streamable_http", url=v,
                                       http_headers={"X-Key": "private"})) for k, v in self.servers.items()])
            else:
                data = ("Checking MCP server health…\n\n" + "".join(
                    f"{k}: {v} (HTTP) - ✓ Connected\n" for k, v in self.servers.items())
                    if self.servers else "No MCP servers configured. Use claude mcp add.")
            return subprocess.CompletedProcess(cmd, 0, stdout=data)
        self.actions.append(cmd)
        if verb == "add":
            self.assertNotIn("datus", self.servers)
            self.servers["datus"] = args[-1]
        return subprocess.CompletedProcess(cmd, 0)

    def connect(self, origin, timeout):
        self.assertEqual(origin, self.site)
        conn = Mock()
        response = conn.getresponse.return_value
        response.status = 200
        response.getheader.return_value = (
            f'Bearer resource_metadata="{origin}/.well-known/oauth-protected-resource/mcp"')
        def request(method, path, **kwargs):
            self.assertEqual(method, "GET")
            # The official site's firewall refuses requests without one.
            self.assertEqual(kwargs["headers"]["User-Agent"], "dosi-plugins")
            if path == "/mcp":
                response.status = 401
                return
            self.assertEqual(kwargs, {"headers": {"Accept": "application/json", "User-Agent": "dosi-plugins"}})
            if path == "/.well-known/oauth-protected-resource/mcp":
                data = {"resource": origin + "/mcp", "authorization_servers": [origin]}
            else:
                self.assertEqual(path, "/.well-known/oauth-authorization-server")
                data = {"issuer": origin, "authorization_endpoint": origin + "/oauth/authorize",
                        "token_endpoint": origin + "/oauth/token"}
            response.read.return_value = json.dumps(data)
        conn.request.side_effect = request
        return conn

    def test_cloud_codex_idempotent_and_credentials_stay_in_client(self):
        self.site = transfer.PUBLIC
        for _ in range(2):
            self.cli("setup", "--client", "codex", "--cloud")
        self.assertEqual(self.actions, [["codex", "mcp", "add", "datus", "--url", self.site + "/mcp"]])
        self.assertEqual(self.file.read_text(), self.site)
        self.assertEqual(self.file.stat().st_mode & 0o777, 0o600)
        self.assertNotIn("private", self.output.getvalue())

    def test_private_claude_with_port_and_consistent_transfer(self):
        self.cli("setup", "--client", "claude", "--studio-url", PRIVATE + "/mcp")
        self.assertEqual(self.actions, [["claude", "mcp", "add", "--scope", "user", "--transport",
                                        "http", "datus", PRIVATE + "/mcp"]])
        self.assertEqual(transfer.checked_origin(dict(server=PRIVATE + "/mcp", userId="u")), PRIVATE)
        with self.assertRaisesRegex(ValueError, "IDENTITY_MISMATCH"):
            transfer.checked_origin(dict(server=transfer.PUBLIC + "/mcp", userId="u"))
        self.cli("doctor", "--client", "claude")
        self.assertEqual(self.connect_mock.call_count, 6)

    def test_existing_alias_and_studio_only_no_engine(self):
        self.servers["datus-studio-dev"] = PRIVATE + "/mcp"
        self.cli("setup", "--client", "codex", "--studio-url", PRIVATE + "/")
        self.cli("status", "--client", "codex")
        self.cli("login", "--client", "codex")
        self.cli("logout", "--client", "codex")
        self.assertEqual(self.actions, [["codex", "mcp", action, "datus-studio-dev"]
                                        for action in ("login", "logout")])
        self.assertEqual(self.file.read_text(), PRIVATE)

    def test_reject_invalid_addresses_before_client_or_network(self):
        for url in ["", "http://studio.example.org", PRIVATE + "/company/mcp", PRIVATE + "?a=b",
                    PRIVATE + "#fragment", "https://token@studio.example.org", "https://host:65536",
                    "https://host:0", "https://a..b", "https://host//", "https://host/mcp/"]:
            with self.subTest(url=url), self.assertRaises(SystemExit), patch.object(subprocess, "run") as run:
                self.cli("setup", "--client", "codex", "--studio-url", url)
            run.assert_not_called()
        self.assertEqual(transfer.validate_origin("https://EXAMPLE.ORG:443"), "https://example.org")
        self.connect_mock.assert_not_called()
        self.assertFalse(self.file.exists())

    def test_conflicts_never_overwrite_or_fall_back(self):
        for servers in ({"datus": "https://other.example.org/mcp"},
                        {"one": PRIVATE + "/mcp", "two": PRIVATE + "/mcp"}):
            self.servers = servers
            with self.assertRaises(SystemExit):
                self.cli("setup", "--client", "codex", "--studio-url", PRIVATE)
        self.assertFalse(self.file.exists())
        transfer.install_origin(PRIVATE)
        with self.assertRaises(SystemExit):
            self.cli("setup", "--client", "codex", "--cloud")
        with self.assertRaises(FileExistsError):
            transfer.install_origin(transfer.PUBLIC)
        self.assertEqual(self.file.read_text(), PRIVATE)
        self.file.unlink()
        self.file.symlink_to("missing")
        with self.assertRaises(SystemExit):
            self.cli("setup", "--client", "codex", "--cloud")
        self.connect_mock.assert_not_called()
        self.assertFalse(self.actions)

    def test_untrusted_discovery_never_adds_a_server(self):
        for failure in ("redirect", "issuer", "tls"):
            def wrong(origin, timeout):
                if failure == "tls":
                    raise ssl.SSLCertVerificationError("private")
                conn = self.connect(origin, timeout)
                response = conn.getresponse.return_value
                if failure == "redirect":
                    conn.request.side_effect = None
                    response.status = 302
                elif self.connect_mock.call_count == 3:
                    response.read.side_effect = lambda n: '{"issuer":"https://other.example.org"}'
                return conn
            self.connect_mock.reset_mock()
            self.connect_mock.side_effect = wrong
            with self.subTest(failure=failure), self.assertRaises(SystemExit):
                self.cli("setup", "--client", "codex", "--studio-url", PRIVATE)
        self.assertFalse(self.file.exists())
        self.assertFalse(self.actions)

    def test_ambiguous_inventory_and_failed_add_leave_host_unset(self):
        for client, data in [("claude", "unknown format"), ("codex", "invalid json")]:
            with patch.object(subprocess, "run", return_value=Mock(returncode=0, stdout=data)), \
                    self.assertRaises(SystemExit):
                self.cli("setup", "--client", client, "--studio-url", PRIVATE)
        with patch.object(studio, "registration", return_value=(None, None)), \
                patch.object(subprocess, "run", side_effect=subprocess.CalledProcessError(1, "add")), \
                self.assertRaises(SystemExit):
            self.cli("setup", "--client", "codex", "--studio-url", PRIVATE)
        self.assertFalse(self.file.exists())

    def test_no_target_is_never_implicit_cloud_setup(self):
        with patch.object(sys, "stderr", io.StringIO()), self.assertRaises(SystemExit):
            self.cli("setup", "--client", "codex")
        self.connect_mock.assert_not_called()
        self.assertFalse(self.file.exists())
        self.assertFalse(self.actions)

    def test_disabled_registration_and_user_scope_collision(self):
        for client, data in [
            ("codex", json.dumps([dict(name="datus", enabled=False,
                 transport=dict(type="streamable_http", url=PRIVATE + "/mcp"))])),
            ("claude", "Checking MCP server health…\n\ndatus: example-stdio - ✓ Connected"),
        ]:
            with patch.object(subprocess, "run", return_value=Mock(returncode=0, stdout=data)), \
                    self.assertRaises(SystemExit):
                self.cli("setup", "--client", client, "--studio-url", PRIVATE)
        self.connect_mock.assert_not_called()
        self.assertFalse(self.file.exists())
