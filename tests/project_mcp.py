#!/usr/bin/env python3
"""A project from its first session on, over the MCP server as each agent starts it.

    DOSI_DEV_BIN_DIR=<bin> python3 tests/project_mcp.py

In a temporary HOME: this checkout is put where Codex keeps plugins, and the
server is started once by the command of the Codex manifest and once by that of
.mcp.json. An empty project gets a connection and a model while the server
runs; a project in the old folder is moved with dosi-upgrade while it runs.
Needs the DuckDB command line, or its path in DUCKDB.
"""
import json
import os
from pathlib import Path
from queue import Empty, Queue
import shutil
import subprocess
import tempfile
from threading import Thread

ROOT = Path(__file__).resolve().parents[1]
OLD_MODEL = """version: 0.2.0.dev0
semantic_model:
  - name: shop
    datasets:
      - name: orders
        source: orders
        primary_key: [id]
        fields:
          - name: id
            expression: {dialects: [{dialect: ANSI_SQL, expression: id}]}
          - name: region
            expression: {dialects: [{dialect: ANSI_SQL, expression: region}]}
          - name: amount
            expression: {dialects: [{dialect: ANSI_SQL, expression: amount}]}
    metrics:
      - name: revenue
        expression: {dialects: [{dialect: ANSI_SQL, expression: 'SUM(orders.amount)'}]}
"""
MODEL = """version: 0.3.0.dev0
name: shop
datasets:
  - name: orders
    source: orders
    primary_key: [id]
    fields:
      - {name: id, expression: {sql: id}}
      - {name: region, expression: {sql: region}}
      - {name: amount, expression: {sql: amount}}
metrics:
  - {name: revenue, expression: {sql: SUM(orders.amount)}}
"""
QUESTION = {"metrics": ["revenue"], "group_by": ["orders.region"], "order_by": ["revenue DESC"]}


class Session:
    """One agent session: the server it starts, and its calls."""

    def __init__(self, server, project, env):
        self.number, self.replies, self.changes = 0, Queue(), Queue()
        self.process = subprocess.Popen([server["command"], *server.get("args", [])], cwd=project, env=env,
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        Thread(target=self.read, daemon=True).start()
        self.ask("initialize", protocolVersion="2025-06-18", capabilities={}, clientInfo={"name": "test", "version": "0"})
        self.send(method="notifications/initialized")

    def read(self):
        for line in self.process.stdout:
            message = json.loads(line)
            (self.replies if "id" in message else self.changes).put(message)

    def send(self, **message):
        self.process.stdin.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
        self.process.stdin.flush()

    def ask(self, method, **params):
        self.number += 1
        self.send(id=self.number, method=method, params=params)
        return self.replies.get(timeout=30)["result"]

    def tools(self):
        return {tool["name"] for tool in self.ask("tools/list")["tools"]}

    def call(self, tool, error=False, **arguments):
        result = self.ask("tools/call", name=tool, arguments=arguments)
        assert bool(result.get("isError")) == error, result
        return result["content"][0]["text"]

    def told(self):
        """Whether the server said that its list of tools changed."""
        try:
            return self.changes.get(timeout=15)["method"] == "notifications/tools/list_changed"
        except Empty:
            return False

    def close(self):
        self.process.stdin.close()
        self.process.wait(timeout=20)


def main():
    with tempfile.TemporaryDirectory(prefix="dosi-project-") as directory:
        root = Path(directory).resolve()
        plugin = root / ".codex/plugins/cache/dosi-plugins/dosi/local"
        # What an earlier install left: not to be started, whatever its name.
        before = plugin.parent / "0-before/bin/dosi-mcp"
        before.parent.mkdir(parents=True)
        before.write_text("#!/bin/sh\nexit 1\n")
        before.chmod(0o755)
        os.utime(before.parent, (1, 1))
        shutil.copytree(ROOT, plugin, ignore=shutil.ignore_patterns(".git", "__pycache__"))
        env = {"HOME": str(root), "PATH": os.environ["PATH"], "DOSI_DEV_BIN_DIR": str(Path(os.environ["DOSI_DEV_BIN_DIR"]).resolve()),
               "DOSI_MODEL_STATE_DIR": str(root / "state"), "DOSI_NO_TELEMETRY": "1"}
        codex = json.loads((plugin / ".codex-plugin/plugin.json").read_text())["mcpServers"]["dosi"]
        claude = json.loads((plugin / ".mcp.json").read_text().replace("${CLAUDE_PLUGIN_ROOT}", str(plugin)))["mcpServers"]["dosi"]

        def data(project):
            file = project / "shop.duckdb"
            subprocess.run([os.environ.get("DUCKDB", "duckdb"), file, "CREATE TABLE orders AS SELECT * FROM (VALUES "
                            "(1, 'north', 10), (2, 'north', 20), (3, 'south', 5)) t(id, region, amount)"], check=True, capture_output=True)
            (project / "dosi-connections.yaml").write_text(f"datasources:\n  local: {{type: duckdb, uri: {file}, default: true}}\n")

        for name, server in (("Claude Code", claude), ("Codex", codex)):
            # As each agent does it: Claude Code names the project, Codex starts the server in it.
            def session(project):
                named = {"CLAUDE_PROJECT_DIR": str(project)} if server is claude else {}
                return Session(server, project if server is codex else root, {**env, **named})

            clean = root / f"clean-{name[:2]}"
            clean.mkdir()
            agent = session(clean)
            first = agent.tools()
            assert {"list_metrics", "query_metrics", "compile_metrics", "validate"} <= first, first
            assert ("run_decision" in first and "describe_concept" in first) == (server is codex), first
            assert "no_model" in agent.call("list_metrics", error=True)
            data(clean)
            model = clean / "subject/semantic_models/local/shop.yml"
            model.parent.mkdir(parents=True)
            model.write_text(MODEL)
            assert "revenue" in agent.call("list_metrics")
            assert "north,30" in agent.call("query_metrics", **QUESTION).replace(".0", "")
            assert "SUM" in agent.call("compile_metrics", **QUESTION)
            rule = clean / "decisions/size/definition.decision"
            rule.parent.mkdir(parents=True)
            rule.write_text("decision size for orders\n  if revenue() > 8 then BIG\n  else SMALL\n")
            if server is claude:
                assert agent.told() and "run_decision" in agent.tools()
            assert "size" in agent.call("list_decisions")
            agent.close()
            print(f"ok   {name}: an empty project, then a connection, a model and a decision in one session")

            old = root / f"old-{name[:2]}"
            (old / "dosi").mkdir(parents=True)
            (old / "dosi/model.yaml").write_text(OLD_MODEL)
            data(old)
            agent = session(old)
            assert "no_model" in agent.call("list_metrics", error=True)
            start = subprocess.run(["sh", plugin / "hooks/session-start.sh"], cwd=old, capture_output=True, text=True,
                                   stdin=subprocess.DEVNULL, env={**env, "CLAUDE_PROJECT_DIR": str(old)})
            assert "move them" in start.stdout, start.stdout
            for step in ("--layout", "--move"):
                done = subprocess.run([plugin / "bin/dosi-upgrade", step], cwd=old, env=env, capture_output=True, text=True)
                assert done.returncode == 0, done.stdout + done.stderr
            assert "north,30" in agent.call("query_metrics", **QUESTION).replace(".0", "")
            assert (old / "dosi/model.yaml").read_text() == OLD_MODEL
            agent.close()
            print(f"ok   {name}: a project in the old folder answers after dosi-upgrade --move, in the same session")


if __name__ == "__main__":
    main()
