#!/usr/bin/env python3
"""dosi-check-mcp, against the real dosi-server: DOSI_DEV_BIN_DIR=<bin> python3 tests/check_mcp.py

The configuration is the one in dosi's own guide on running decisions, which
the dosi-decision skill sends the agent to, so this also says when that guide
and this plugin's folders part.
"""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BIN = Path(os.environ["DOSI_DEV_BIN_DIR"]).resolve()
MODEL = """version: 0.3.0.dev0
name: shop
datasets:
  - name: orders
    source: orders
    primary_key: [id]
    fields:
      - {name: id, expression: {sql: id}}
      - {name: amount, expression: {sql: amount}}
metrics:
  - {name: revenue, expression: {sql: SUM(orders.amount)}}
"""
OLD = """version: 0.2.0.dev0
semantic_model:
  - name: shop
    datasets:
      - name: orders
        source: orders
        primary_key: [id]
        fields:
          - name: id
            expression: {dialects: [{dialect: ANSI_SQL, expression: id}]}
          - name: amount
            expression: {dialects: [{dialect: ANSI_SQL, expression: amount}]}
    metrics:
      - name: revenue
        expression: {dialects: [{dialect: ANSI_SQL, expression: 'SUM(orders.amount)'}]}
"""
PLAIN = "decision size for orders\n  if revenue() > 100 then BIG\n  else SMALL\n"
SCORED = 'use # the scorecard\n  python "score.py"\ndecision scored for orders\n  if score(revenue()) > 1 then HIGH\n  else LOW\n'


def main():
    guide = subprocess.run([BIN / "dosi", "skill", "show", "dosi-decision/running"], capture_output=True, text=True, check=True).stdout
    ((_, server),) = json.loads(re.search(r"^```json\n(.*?)^```$", guide, re.M | re.S)[1])["mcpServers"].items()
    with tempfile.TemporaryDirectory() as directory:
        project = Path(directory)
        model = project / "subject/semantic_models/local/shop.yml"
        for folder in (model.parent, project / "decisions/size", project / "decisions/scored"):
            folder.mkdir(parents=True)
        model.write_text(MODEL)
        (project / "dosi-connections.yaml").write_text(f"datasources:\n  local: {{type: duckdb, uri: {project}/shop.duckdb}}\n")
        (project / "decisions/size/definition.decision").write_text(PLAIN)

        def check(name, code, *texts, args=(), without=(), env=None, serve=None):
            entry = {**server, "args": serve or [a for a in server["args"] if a not in without] + list(args), "env": env or {}}
            (project / "mcp.json").write_text(json.dumps({"mcpServers": {"dosi": entry}}))
            done = subprocess.run([sys.executable, ROOT / "bin/dosi-check-mcp", "mcp.json"], cwd=project, capture_output=True,
                                  text=True, env={**os.environ, "PATH": f"{BIN}:{os.environ['PATH']}", "RUST_LOG": "error"})
            said = done.stdout + done.stderr
            assert done.returncode == code and all(text in said for text in texts), f"{name}: {done.returncode}\n{said}"
            print("ok  ", name)

        check("one that can decide is ready", 0, "dosi: ready", "decision: size")
        check("without its decisions", 1, "no decision to run", without=["--decisions", "decisions"])
        (project / "decisions/scored/definition.decision").write_text(SCORED)
        (project / "decisions/scored/score.py").write_text(
            'from dosi_decision import function\n\n@function(returns="number")\ndef score(value):\n    return value\n')
        check("Python functions the server refuses", 1, "scored calls Python functions")
        for how in ({"args": ["--allow-program"]}, {"env": {"DOSI_ALLOW_PROGRAM": "true"}}):
            check(f"and allows with {list(how)[0]}", 0, "ready", "scored (runs Python functions)", **how)
        model.write_text(MODEL.replace("revenue", "turnover"))
        check("a decision that reads what the models lack", 1, "dosi validate", "revenue", args=["--allow-program"])

        # The connection each decision runs on, by the data source of what it reads.
        shutil.rmtree(project / "decisions/scored")
        model.write_text(MODEL)
        people = project / "subject/semantic_models/crm/people.yml"
        people.parent.mkdir()
        people.write_text(MODEL.replace("shop", "people").replace("revenue", "budget"))
        connections = (project / "dosi-connections.yaml").read_text()
        crm = '  crm: {type: postgres, host: h, username: u, password: "${CHECK_MCP_PASSWORD}"}\n'
        (project / "dosi-connections.yaml").write_text(connections + crm)
        check("a connection no decision runs on may be unready", 0, "ready")
        (project / "decisions/size/definition.decision").write_text(PLAIN.replace("revenue", "budget"))
        check("one a decision runs on may not", 1, "size runs on the connection crm", "CHECK_MCP_PASSWORD")
        check("with its password in the environment", 0, "ready", env={"CHECK_MCP_PASSWORD": "x"})
        (project / "secrets").write_text("CHECK_MCP_PASSWORD=x\n")
        check("or in the server's own file", 0, "ready", args=["--env-file", "secrets"])
        (project / "dosi-connections.yaml").write_text(connections)
        check("a data source without a connection", 1, "none is named crm")
        shutil.rmtree(people.parent)
        (project / "decisions/size/definition.decision").write_text(PLAIN)
        alone = project / "old.yml"
        alone.write_text(OLD)
        check("a model alone, in an older format, is left as it is", 0, "ready",
              serve=["--mcp-stdio", "--model", "old.yml", "--decisions", "decisions"])
        assert alone.read_text() == OLD
        shutil.rmtree(project / "subject")
        check("no model", 1, "list_models", "no_model", args=["--allow-program"])
        assert not (project / ".dosi").exists(), "it left a log"


if __name__ == "__main__":
    main()
