"""Run both manifests against an empty project. Uses a real Dosi child."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
MODEL = """version: 0.3.0.dev0
name: measurements
datasets:
  - name: samples
    source: main.samples
    primary_key: [id]
    fields:
      - {name: id, expression: {sql: id}}
      - {name: amount, expression: {sql: amount}}
metrics:
  - name: total
    expression: {sql: SUM(samples.amount)}
    nonportable_extensions:
      - {vendor_name: DATUS, data: {v: "1.17", subject_path: [Measures]}}
"""


def host(root, host, **options):
    home = root.parent / "home"
    env = {
        k: v
        for k, v in os.environ.items()
        if not k.startswith(("DOSI_", "CODEX_", "CLAUDE_", "PLUGIN_"))
    }
    env.update(
        HOME=str(home),
        DOSI_DEV_BIN_DIR=os.environ["DOSI_DEV_BIN_DIR"],
        DOSI_SKILLS_DIR=os.environ["DOSI_SKILLS_DIR"],
        CLAUDE_PLUGIN_ROOT=str(ROOT),
        CODEX_HOME=str(home / ".codex"),
        XDG_DATA_HOME=str(home / "data"),
        XDG_RUNTIME_DIR=str(home / "run"),
    )
    env.update(options)
    if host == "codex":
        plugin = home / ".codex/plugins/cache/test/dosi/local"
        plugin.parent.mkdir(parents=True, exist_ok=True)
        if not plugin.exists():
            plugin.symlink_to(ROOT)
    manifest = ROOT / (".codex-plugin/plugin.json" if host == "codex" else ".mcp.json")
    config = json.loads(manifest.read_text())["mcpServers"]["dosi"]
    cmd = config["command"].replace("$" + "{CLAUDE_PLUGIN_ROOT}", str(ROOT))
    return [cmd, *config.get("args", [])], env


def cli(root, *args, success=True):
    result = subprocess.run(
        [Path(os.environ["DOSI_DEV_BIN_DIR"]) / "dosi", "--project", root, *args],
        cwd=root,
        text=True,
        capture_output=True,
    )
    assert (result.returncode == 0) == success, (result.stdout, result.stderr)
    return result.stdout + result.stderr


def connect(root, name, db):
    path = root / "candidate.yaml"
    path.write_text(
        f"datasources:\n  {name}: {{type: duckdb, uri: {json.dumps(str(db))}}}\n"
    )
    cli(root, "--connections", path, "connection", "test", name)
    path.rename(root / "dosi-connections.yaml")


class Client:
    def __init__(self, root, host_name, **options):
        cmd, self.env = host(root, host_name, **options)
        self.child = subprocess.Popen(
            cmd,
            cwd=root,
            env=self.env,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
        )
        self.seq = 0
        self.ask(
            "initialize",
            {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "host-test", "version": "1"},
            },
        )
        self.ask("notifications/initialized", {}, True)

    def ask(self, method, params, notify=False):
        self.seq += 1
        msg = {"jsonrpc": "2.0", "method": method, "params": params}
        if not notify:
            msg["id"] = self.seq
        self.child.stdin.write(json.dumps(msg) + "\n")
        self.child.stdin.flush()
        if not notify:
            for line in self.child.stdout:
                r = json.loads(line)
                if r.get("id") == self.seq:
                    return r["result"]
            raise RuntimeError("server stopped before replying")

    def close(self):
        if self.child.stdin.closed:
            return
        self.child.stdin.close()
        self.child.stdout.close()
        assert self.child.wait(timeout=10) == 0

    def tools(self):
        return {r["name"] for r in self.ask("tools/list", {})["tools"]}

    def call(self, tool, **args):
        result = self.ask("tools/call", {"name": tool, "arguments": args})
        text = result["content"][0]["text"]
        assert not result.get("isError"), text
        return text


class Integration(unittest.TestCase):
    def test_mcp_catalog_keeps_program_inputs_out(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "project"
            file = root / "subject/semantic_models/local/model.yml"
            file.parent.mkdir(parents=True)
            file.write_text(
                MODEL
                + """  - name: large
    description: Large samples
    expression: {sql: SUM(CASE WHEN samples.amount > 10 THEN samples.amount END)}
    nonportable_extensions:
      - vendor_name: DATUS
        data:
          v: "1.17"
          params: [{name: old_limit, type: int, default: 10}]
          derive: {type: filter, base: total, where: "samples.amount > :old_limit"}
"""
            )
            for host_name in ("claude", "codex"):
                with self.subTest(host=host_name):
                    client = Client(root, host_name)
                    self.addCleanup(client.close)
                    text = client.call("list_metrics")
                    self.assertIn("total", text)
                    self.assertIn("large", text)
                    for key in ("params", "param_schema", "old_limit", "as_of"):
                        self.assertNotIn(key, text)
                    detail = client.call("get_metric", name="large")
                    self.assertIn("samples.amount > 10", detail)
                    self.assertNotIn("old_limit", detail)

    def test_scope_is_preserved_without_hooks(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "project"
            path = root / "subject/semantic_models/local/model.yml"
            path.parent.mkdir(parents=True)
            path.write_text(
                MODEL + "  - {name: count_rows, expression: {sql: COUNT(*)}}\n"
            )
            for name in ("claude", "codex"):
                with self.subTest(host=name):
                    client = Client(
                        root,
                        name,
                        DOSI_ONLY_METRICS="total",
                        DOSI_VISIBLE_DATASOURCES="local",
                    )
                    self.addCleanup(client.close)
                    self.assertIn("total", client.call("list_metrics"))
                    self.assertNotIn("count_rows", client.call("list_metrics"))
                    client.close()
                    self.assertFalse(list((Path(tmp) / "home/run").rglob("*.json")))

    def test_hub_handoff(self):
        from test_semantic_hub_files import LocalHub, pull

        # The Hub fixture simulates authenticated responses. The file transfer,
        # MCP server, validation, probe and query are real.
        suite = LocalHub()
        suite.setUp()
        self.addCleanup(suite.doCleanups)
        root = Path.cwd()
        client = Client(root, "codex", DOSI_MODEL="custom/semantic_models")
        self.addCleanup(client.close)
        target = root / "custom/semantic_models/selected/model.yml"
        suite.args["localPath"] = str(target.relative_to(root))
        data = MODEL.encode()
        pull(suite.ticket(data, snapshotCommit="a" * 40))
        self.assertTrue(target.is_file())
        self.assertFalse((root / "subject").exists())
        self.assertIn("total", client.call("list_metrics"))
        self.assertIn("valid", client.call("validate"))
        db = root / "selected.duckdb"
        subprocess.run(
            [
                os.getenv("DUCKDB", "duckdb"),
                str(db),
                "-c",
                "create table samples as select 1 id, 123 amount",
            ],
            check=True,
        )
        connect(root, "selected", db)
        self.assertIn("123", client.call("query_metrics", metrics=["total"]))
        target.write_text(MODEL + "# local change")
        with self.assertRaises(ValueError):
            pull(suite.ticket(data, snapshotCommit="b" * 40))
        self.assertTrue(target.read_text().endswith("# local change"))

    def test_manifests_without_hooks(self):
        self.assertNotIn(
            "hooks", json.loads((ROOT / ".codex-plugin/plugin.json").read_text())
        )
        self.assertFalse((ROOT / "hooks").exists())
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "empty"
            root.mkdir()
            a = Client(root, "claude")
            self.addCleanup(a.close)
            b = Client(root, "codex")
            self.addCleanup(b.close)
            dynamic = a.tools()
            fixed = b.tools()
            self.assertNotIn("run_decision", dynamic)
            self.assertIn("run_decision", fixed)
            self.assertNotIn("compile_metrics", fixed)
            self.assertFalse((root / "dosi-connections.yaml").exists())
            db = root / "test.duckdb"
            subprocess.run(
                [
                    os.getenv("DUCKDB", "duckdb"),
                    str(db),
                    "-c",
                    "create table samples as select * from (values (1,70),(2,80)) t(id,amount)",
                ],
                check=True,
            )
            connect(root, "local", db)
            file = root / "subject/semantic_models/local/model.yml"
            file.parent.mkdir(parents=True)
            file.write_text(MODEL)
            for client in (a, b):
                self.assertIn("150", client.call("query_metrics", metrics=["total"]))
                self.assertIn("total", client.call("list_metrics"))
            file.write_text("invalid: [")
            self.assertIn("model.yml", cli(root, "validate", success=False))
            file.write_text(MODEL)
            cli(root, "validate")
            d = root / "decisions/rule/definition.decision"
            d.parent.mkdir(parents=True)
            d.write_text(
                "decision rule for samples\n  if samples.amount >= 80 then PASS\n  else FAIL\n"
            )
            good = d.read_text()
            d.write_text(good.replace("samples.amount", "samples.missing"))
            self.assertIn("missing", cli(root, "validate", success=False))
            self.assertIn("Decision rules were not checked", b.call("validate"))
            d.write_text(good)
            cli(root, "validate")
            self.assertIn("run_decision", a.tools())
            self.assertEqual(b.tools(), fixed)
            self.assertFalse((root / ".dosi").exists())
            a.close()
            self.assertIn("150", b.call("query_metrics", metrics=["total"]))
            b.close()
            self.assertEqual(
                list((Path(tmp) / "home/run").rglob("connection.json")), []
            )


if __name__ == "__main__":
    unittest.main()
