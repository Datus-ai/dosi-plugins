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
        if not k.startswith(("DOSI_", "CODEX_", "CLAUDE_"))
    }
    env.update(
        HOME=str(home),
        DOSI_DEV_BIN_DIR=os.environ["DOSI_DEV_BIN_DIR"],
        DOSI_SKILLS_DIR=os.environ["DOSI_SKILLS_DIR"],
        CLAUDE_PLUGIN_ROOT=str(ROOT),
        CODEX_HOME=str(home / ".codex"),
        DOSI_SESSION_ID=host,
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


def hook(root, env, event, **data):
    result = subprocess.check_output(
        ["python3", ROOT / "hooks/host.py", "hook", event],
        input=json.dumps({"cwd": str(root), **data}),
        cwd=root,
        env=env,
        text=True,
    )
    return json.loads(result)["hookSpecificOutput"] if result else {}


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
    def test_metric_prompt_shows_catalog_and_keeps_program_inputs_out(self):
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
                    output = hook(
                        root, client.env, "UserPromptSubmit", prompt="dosi metrics"
                    )
                    text = output["additionalContext"]
                    rows = {row["name"]: row for row in json.loads(text)}
                    self.assertEqual(set(rows), {"total", "large"})
                    self.assertEqual(rows["large"]["description"], "Large samples")
                    self.assertEqual(rows["total"]["subject_path"], ["Measures"])
                    for key in ("params", "param_schema", "old_limit", "as_of"):
                        self.assertNotIn(key, text)
                    detail = client.call("get_metric", name="large")
                    self.assertIn("samples.amount > 10", detail)
                    self.assertNotIn("old_limit", detail)

    def test_connection_prompts_keep_local_credentials_private(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "project"
            root.mkdir()
            marker = "dosi-test-local-only"
            (root / ".env").write_text(
                "CUBEJS_DB_TYPE=postgres\nCUBEJS_DB_HOST=localhost\nCUBEJS_DB_USER=test\n"
                f"CUBEJS_DB_NAME=test\nCUBEJS_DB_PASS={marker}\n"
            )
            for host_name in ("claude", "codex"):
                with self.subTest(host=host_name):
                    client = Client(root, host_name)
                    self.addCleanup(client.close)

                    def submit(action):
                        reply = hook(
                            root,
                            client.env,
                            "UserPromptSubmit",
                            prompt="dosi connect " + action,
                        )
                        self.assertNotIn(marker, json.dumps(reply))
                        return json.loads(reply["additionalContext"])

                    found = submit("discover")
                    self.assertIn(
                        "cube", [s["kind"] for s in found["imports"]["sources"]]
                    )
                    probe = submit(
                        'test {"name":"test","settings":{"type":"postgres",'
                        '"password_env":"DOSI_TEST_MISSING"}}'
                    )
                    self.assertEqual(
                        probe,
                        {
                            "tested": False,
                            "saved": False,
                            "missing_env": ["DOSI_TEST_MISSING"],
                        },
                    )
                    self.assertFalse((root / "dosi-connections.yaml").exists())

    def test_session_start_before_mcp(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "project"
            root.mkdir()
            _, env = host(root, "claude")
            # Claude may finish startup hooks before it launches the MCP child.
            self.assertEqual(hook(root, env, "SessionStart"), {})
            self.assertIn(
                "unavailable",
                hook(root, env, "UserPromptSubmit", prompt="dosi status")[
                    "additionalContext"
                ],
            )
            client = Client(root, "claude")
            self.addCleanup(client.close)
            self.assertIn("list_metrics", client.tools())
            ready = hook(root, env, "UserPromptSubmit", prompt="dosi status")
            self.assertEqual(json.loads(ready["additionalContext"])["models"], [])
            other = root.parent / "other"
            other.mkdir()
            self.assertIn(
                "unavailable", hook(other, env, "SessionStart")["additionalContext"]
            )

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
        result = json.loads(hook(root, client.env, "SessionStart")["additionalContext"])
        target = Path(result["paths"]["models"]) / "selected/model.yml"
        suite.args["localPath"] = str(target.relative_to(root))
        data = MODEL.encode()
        pull(suite.ticket(data, snapshotCommit="a" * 40))
        self.assertTrue(target.is_file())
        self.assertFalse((root / "subject").exists())
        self.assertIn("total", client.call("list_metrics"))
        self.assertNotIn(
            "diagnostics",
            hook(
                root, client.env, "PostToolUse", tool_input={"file_path": str(target)}
            ).get("additionalContext", ""),
        )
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
        cfg = dict(
            name="selected", settings=dict(type="duckdb", uri=str(db)), confirm=True
        )
        out = hook(
            root,
            client.env,
            "UserPromptSubmit",
            prompt="dosi connect save " + json.dumps(cfg),
        )
        self.assertTrue(json.loads(out["additionalContext"])["saved"])
        self.assertIn("123", client.call("query_metrics", metrics=["total"]))
        target.write_text(MODEL + "# local change")
        with self.assertRaises(ValueError):
            pull(suite.ticket(data, snapshotCommit="b" * 40))
        self.assertTrue(target.read_text().endswith("# local change"))

    def test_manifests_and_hooks(self):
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
            for client in (a, b):
                welcome = hook(root, client.env, "SessionStart")
                self.assertEqual(json.loads(welcome["additionalContext"])["models"], [])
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
            config = {
                "name": "local",
                "settings": {"type": "duckdb", "uri": "test.duckdb"},
            }

            def connect(action):
                text = hook(
                    root,
                    a.env,
                    "UserPromptSubmit",
                    prompt="dosi connect " + action + " " + json.dumps(config),
                )
                return json.loads(text["additionalContext"])

            self.assertEqual(connect("test"), {"tested": True, "saved": False})
            self.assertEqual(
                connect("save"), {"saved": False, "confirmation_required": True}
            )
            self.assertFalse((root / "dosi-connections.yaml").exists())
            config["confirm"] = True
            self.assertTrue(connect("save")["saved"])
            file = root / "subject/semantic_models/local/model.yml"
            file.parent.mkdir(parents=True)
            file.write_text(MODEL)
            for client in (a, b):
                self.assertIn("150", client.call("query_metrics", metrics=["total"]))
                self.assertIn(
                    "total",
                    hook(root, client.env, "UserPromptSubmit", prompt="dosi metrics")[
                        "additionalContext"
                    ],
                )
                info = json.loads(
                    hook(
                        root,
                        client.env,
                        "UserPromptSubmit",
                        prompt="dosi lineage total",
                    )["additionalContext"]
                )
                self.assertTrue(info["url"].endswith("#path=metric:total"))
                html = Path(info["file"])
                self.assertIn("metric:total", html.read_text())
                html.unlink()
            file.write_text("invalid: [")
            bad = hook(root, b.env, "PostToolUse", tool_input={"file_path": str(file)})
            self.assertIn("model.yml", bad["additionalContext"])
            file.write_text(MODEL)

            def feedback(path):
                result = hook(
                    root, b.env, "PostToolUse", tool_input={"file_path": str(path)}
                )
                return json.loads(result["additionalContext"])

            repaired = feedback(file)
            self.assertTrue(repaired["project_validation"]["valid"])
            self.assertEqual(repaired["project_validation"]["validated_decisions"], [])
            self.assertNotIn("diagnostics", repaired)
            d = root / "decisions/rule/definition.decision"
            d.parent.mkdir(parents=True)
            d.write_text(
                "decision rule for samples\n  if samples.amount >= 80 then PASS\n  else FAIL\n"
            )
            good = d.read_text()
            d.write_text(good.replace("samples.amount", "samples.missing"))
            invalid = feedback(d)
            self.assertTrue(invalid["project_validation"]["models_valid"])
            self.assertFalse(invalid["project_validation"]["valid"])
            self.assertFalse(invalid["project_validation"]["validated_decisions"])
            self.assertIn("missing", json.dumps(invalid["diagnostics"]))
            self.assertIn("Decision rules were not checked", b.call("validate"))
            unrelated = feedback(file)
            self.assertFalse(unrelated["project_validation"]["valid"])
            d.write_text(good)
            fixed_rule = feedback(d)
            self.assertEqual(
                fixed_rule["project_validation"]["validated_decisions"], ["rule"]
            )
            self.assertTrue(fixed_rule["project_validation"]["valid"])
            self.assertNotIn("diagnostics", fixed_rule)
            self.assertEqual(
                json.loads(
                    hook(root, b.env, "UserPromptSubmit", prompt="dosi status")[
                        "additionalContext"
                    ]
                )["project_validation"],
                fixed_rule["project_validation"],
            )
            self.assertIn("run_decision", a.tools())
            self.assertEqual(b.tools(), fixed)
            # Codex prompts through its MCP client. Only Claude accepts
            # "ask" as the permission decision of a PreToolUse hook.
            codex = json.loads((ROOT / "hooks/codex-hooks.json").read_text())
            claude = json.loads((ROOT / "hooks/hooks.json").read_text())
            self.assertNotIn("PreToolUse", codex["hooks"])
            self.assertIn("PreToolUse", claude["hooks"])
            self.assertEqual(
                hook(
                    root,
                    a.env,
                    "PreToolUse",
                    tool_name="mcp__plugin_dosi_dosi__run_decision",
                )["permissionDecision"],
                "ask",
            )
            self.assertFalse((root / ".dosi").exists())
            other = dict(b.env, DOSI_SESSION_ID="different")
            self.assertEqual(hook(root, other, "SessionStart"), {})
            self.assertIn(
                "unavailable",
                hook(root, other, "UserPromptSubmit", prompt="dosi status")[
                    "additionalContext"
                ],
            )
            a.close()
            self.assertIn("150", b.call("query_metrics", metrics=["total"]))
            b.close()
            self.assertEqual(
                list((Path(tmp) / "home/run").rglob("connection.json")), []
            )


if __name__ == "__main__":
    unittest.main()
