import json
import os
from pathlib import Path
import ssl
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "skills/datus-semantichub/scripts"))
import transfer
from doctor import doctor, ROOT


class Preflight(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, Path.cwd())
        self.home = Path(tmp.name)
        repo = self.home / "repo"
        repo.mkdir()
        os.chdir(repo)
        self.config = self.home / "datus_host"
        self.args = dict(operation="pull", server=transfer.PUBLIC + "/mcp", userId="u",
                         scopes=["context.read", "hub.read", "hub.export"], localPath="subject/semantic_models/dw/test.yml")
        for item in (patch.dict(os.environ, HOME=str(self.home), PATH="/usr/bin", clear=True),
                     patch("transfer.CONFIG", self.config), patch("http.client.HTTPSConnection")):
            self.client = item.start()
            self.addCleanup(item.stop)

    def test_missing_destination_does_not_create_anything(self):
        report = doctor(self.args)
        self.assertTrue(report["ok"])
        self.assertEqual(report["model"], "new_destination")
        self.assertEqual(report["warnings"], ["DOSI_UNAVAILABLE"])
        self.client.return_value.connect.assert_called_once()
        self.client.return_value.close.assert_called_once()
        self.client.return_value.request.assert_not_called()
        self.assertFalse(list(Path.cwd().iterdir()))
        self.assertFalse((self.home / ".datus-semantic-hub").exists())

    def test_reports_independent_failures_without_contacting_mismatched_server(self):
        report = doctor(dict(self.args, server="https://wrong.invalid/mcp",
                             operation="push", scopes=[]))
        self.assertEqual(report["errors"], ["MISSING_SCOPES", "IDENTITY_MISMATCH", "MODEL_MISSING"])
        self.assertIn("hub.mr.write", report["missingScopes"])
        self.assertEqual(report["tls"], "skipped")
        self.client.assert_not_called()
        self.assertNotIn("wrong.invalid", json.dumps(report))

    def test_identity_and_lock(self):
        Path("test.yml").write_text("name: test")
        args = dict(self.args, operation="push", modelUid="m", localPath="test.yml",
                    scopes=["context.read", "hub.read", "hub.mr.write"])
        self.assertIn("BASE_MISSING", doctor(args)["errors"])
        path = Path(".datus/semantichub.lock")
        path.parent.mkdir()
        path.write_text("invalid")
        self.assertIn("INVALID_BASE", doctor(args)["errors"])
        entry = dict(modelUid="m", contentHash=transfer.digest(b"name: test"),
                     baseCommit="a"*40, modelPath="models/test")
        path.write_text(json.dumps(dict(version=1, models={"test.yml": entry})))
        report = doctor(args)
        self.assertTrue(report["ok"])
        self.assertIn("WRITEBACK_SCOPE_MISSING", report["warnings"])
        self.assertEqual(report["model"], "clean")
        self.assertIn("MODEL_IDENTITY_MISMATCH", doctor(dict(args, modelUid="other"))["errors"])
        Path("test.yml").write_text("edited")
        self.assertEqual(doctor(args)["model"], "modified")
        self.assertIn("PROTECTED_FILE", doctor(dict(args, localPath="dosi-connections.yaml"))["errors"])

    def test_tls_failure_is_redacted_and_admin_host_respected(self):
        self.config.write_text("https://studio.example.org")
        self.config.chmod(0o600)
        self.client.return_value.connect.side_effect = ssl.SSLCertVerificationError("private")
        report = doctor(dict(self.args, server="https://studio.example.org/mcp"))
        self.assertEqual(self.client.call_args.args[0], "studio.example.org")
        self.assertEqual(report["errors"], ["TLS_CERTIFICATE_UNTRUSTED"])
        self.assertNotIn("private", json.dumps(report))

    @patch("transfer.sys.platform", "darwin")
    @patch("transfer.ssl.create_default_context")
    def test_ca_fallback_only_for_empty_implicit_store(self, create):
        context = create.return_value
        context.cert_store_stats.return_value = dict(x509_ca=0)
        with patch("transfer.Path.is_file", return_value=True):
            doctor(self.args)
        context.load_verify_locations.assert_called_once_with(cafile="/etc/ssl/cert.pem")
        context.load_verify_locations.reset_mock()
        with patch.dict(os.environ, SSL_CERT_FILE="/explicit"):
            doctor(self.args)
        context.cert_store_stats.return_value = dict(x509_ca=1)
        doctor(self.args)
        context.load_verify_locations.assert_not_called()

    def test_installed_engine_preferred_over_obsolete_path(self):
        def install(directory, version):
            directory.mkdir(parents=True)
            path = directory / "dosi"
            path.write_text("#!/bin/sh\necho dosi " + version)
            path.chmod(0o700)
        install(self.home / "bin", "0.0.1")
        os.environ["PATH"] = str(self.home / "bin")
        self.assertIn("DOSI_TOO_OLD", doctor(self.args)["warnings"])
        plugin = self.home / ".cache/dosi-plugins/codex/bin/current"
        install(plugin, (ROOT / "DOSI_MIN_VERSION").read_text().strip())
        (plugin / ".ok").touch()
        self.assertEqual(doctor(self.args)["dosi"]["source"], "plugin")
