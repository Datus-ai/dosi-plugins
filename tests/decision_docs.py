#!/usr/bin/env python3
"""Every example of the dosi-decision skill, run by the real dosi.

The decisions and check lines of references/decision-language.md and the
Python program and MCP configuration of references/running.md are extracted
and run over a small project, so that what an agent copies works.

    DOSI_DEV_BIN_DIR=<dosi>/target/debug uv run --with 'duckdb==1.5.*' --with pyyaml tests/decision_docs.py

Needs dosi and dosi-server in DOSI_DEV_BIN_DIR. The duckdb module writes the
test's warehouse file, so it must be a DuckDB that dosi's own can read: 1.5
for dosi 0.2.3 (a 2.x module writes a file dosi refuses). The Python program
is checked when `dosi_engine` can be imported, and reported as skipped
otherwise.
"""
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parents[1]
REFERENCES = ROOT / "skills/dosi-decision/references"
BIN = Path(os.environ["DOSI_DEV_BIN_DIR"])

TABLES = {
    "markets": ["market_id", "market_name"],
    "stores": ["store_id", "market_id", "open_date", "status", "manager", "area_manager"],
    "sales": ["sale_id", "store_id", "sale_date", "daypart", "net_amount"],
    "targets": ["target_id", "store_id", "target_date", "amount"],
}
METRICS = {"net_sales": "SUM(sales.net_amount)", "sales_target": "SUM(targets.amount)"}
LINKS = [("stores", "markets", "market_id"), ("sales", "stores", "store_id"), ("targets", "stores", "store_id")]
SEED = """
CREATE TABLE markets AS SELECT * FROM (VALUES ('M1', 'East'), ('M2', 'South')) t(market_id, market_name);
CREATE TABLE stores AS SELECT 'S' || i AS store_id, 'M' || (1 + i % 2) AS market_id, DATE '2020-01-01' AS open_date,
  'OPEN' AS status, 's' || i AS manager, 'area' || (1 + i % 2) AS area_manager FROM range(1, 7) t(i);
CREATE TABLE sales AS SELECT row_number() OVER () AS sale_id, store_id, CAST(d AS DATE) AS sale_date, daypart,
  CASE WHEN store_id = 'S3' AND d >= DATE '2026-11-23' THEN 20.0 ELSE 50.0 + dayofweek(d) END AS net_amount
  FROM stores, generate_series(DATE '2025-11-01', DATE '2026-12-13', INTERVAL 1 DAY) g(d), (VALUES ('lunch'), ('dinner')) p(daypart);
CREATE TABLE targets AS SELECT row_number() OVER () AS target_id, store_id, CAST(d AS DATE) AS target_date, 100.0 AS amount
  FROM stores, generate_series(DATE '2026-09-01', DATE '2026-12-13', INTERVAL 1 DAY) g(d);
"""


def model():
    def field(name):
        time = "\n      dimension: {is_time: true}" if name.endswith("_date") else ""
        return f"    - name: {name}\n      expression: {{sql: {name}}}{time}\n"
    datasets = "".join(
        f"- name: {t}\n  source: {t}\n  primary_key: [{columns[0]}]\n  fields:\n" + "".join(map(field, columns))
        for t, columns in TABLES.items())
    links = "".join(f"- {{name: {a}_{b}, from: {a}, to: {b}, from_columns: [{c}], to_columns: [{c}]}}\n" for a, b, c in LINKS)
    metrics = "".join(f"- {{name: {n}, expression: {{sql: \"{e}\"}}}}\n" for n, e in METRICS.items())
    return f"version: 0.3.0.dev0\nname: stores\ndatasets:\n{datasets}relationships:\n{links}metrics:\n{metrics}"


def blocks(name, language):
    return re.findall(rf"^```{language}\n(.*?)^```$", (REFERENCES / name).read_text(), re.M | re.S)


def dosi(project, *args):
    env = {k: v for k, v in os.environ.items() if not k.startswith("DOSI_")}
    done = subprocess.run([BIN / "dosi", *args], cwd=project, env=env, capture_output=True, text=True)
    if done.returncode:
        sys.exit(f"dosi {' '.join(args)}\n{done.stdout}{done.stderr}")
    return done.stdout


def name_of(decision):
    return re.search(r"^decision (\w+)", decision, re.M).group(1)


def main():
    with tempfile.TemporaryDirectory(prefix="dosi-decision-docs-") as directory:
        project = Path(directory)
        folder = project / "dosi/decisions"
        folder.mkdir(parents=True)
        (project / "dosi/model.yaml").write_text(model())
        (project / "dosi-connections.yaml").write_text(
            f"datasources:\n  warehouse: {{type: duckdb, uri: {project}/warehouse.duckdb, default: true}}\n")
        duckdb.connect(str(project / "warehouse.duckdb")).execute(SEED).close()

        decisions = blocks("decision-language.md", "decision")
        (windows,) = [t for t in blocks("decision-language.md", "text") if "over (" in t]
        decisions.append("decision windows for stores\n  param budget = 10\n  let sales = net_sales(time_range: last week)\n"
                         "  let score = sales\n  let gain = sales\n  let cost = 5\n  let eligible = sales > 100\n"
                         f"{windows}  if spent <= budget then TAKEN(rk: rk, pct: pct)\n  else LEFT(rk: rk, pct: pct)\n")
        for text in decisions:
            (folder / f"{name_of(text)}.decision").write_text(text)
        (folder / "trend.py").write_text(blocks("decision-language.md", "python")[0])
        with_model = ["--model", "dosi/model.yaml", "--decisions", "dosi/decisions"]
        dosi(project, "validate", *with_model)
        warehouse = ["--connection", "warehouse"]
        for text in decisions:
            run = json.loads(dosi(project, "decision", "run", name_of(text), *with_model, *warehouse, "--as-of", "2026-11-30",
                                  "--allow-program", "--format", "json"))
            assert run["status"] == "ok" and run["total"] == 6, run
            print(f"{name_of(text)}: {({c['outcome']: c['count'] for c in run['counts']})}")

        (folder / "store_check.check").write_text("".join(blocks("decision-language.md", "check")))
        log = str(next((project / ".dosi/run/store_check").iterdir()).relative_to(project))
        report = json.loads(dosi(project, "decision", "check", log, "--model", "dosi/model.yaml", *warehouse, "--today", "2026-12-14",
                                 "--expect-file", "dosi/decisions/store_check.check", "--format", "json"))
        print("check:", [(line["expect"][:40], line["logs"][0].get("status", "reported")) for line in report["lines"]])

        (server,) = json.loads(blocks("running.md", "json")[0])["mcpServers"].values()
        run_over_mcp(project, server)
        check_mcp(project, server)
        if importlib.util.find_spec("dosi_engine"):
            program = project / "jobs/store_check.py"
            program.parent.mkdir()
            program.write_text(blocks("running.md", "python")[0])
            out = subprocess.run([sys.executable, program, "2026-11-23"], capture_output=True, text=True, cwd=project)
            assert out.returncode == 0, out.stderr
            print("program:", out.stdout.strip().splitlines()[-1])
        else:
            print("program: skipped, dosi_engine is not installed")
        runs = json.loads(dosi(project, "decision", "runs", "store_check", "--production", *with_model[2:], "--format", "json"))
        print("production runs on record:", runs["runs_total"])
        print("decision examples: all run")


def check_mcp(project, server):
    """`dosi-check-mcp` says ready only of a configuration that could decide."""
    def verdict(args=(), without=(), env=None):
        entry = {**server, "args": [a for a in server["args"] if a not in without] + list(args), "env": env or {}}
        (project / "mcp.json").write_text(json.dumps({"mcpServers": {"decisions": entry}}))
        done = subprocess.run([sys.executable, ROOT / "bin/dosi-check-mcp", "mcp.json"], cwd=project, capture_output=True, text=True,
                              env={**os.environ, "PATH": f"{BIN}:{os.environ['PATH']}", "RUST_LOG": "error"})
        return done.returncode, done.stdout + done.stderr

    # One of the decisions calls Python functions.
    code, text = verdict()
    assert code == 1 and "store_trend calls Python functions" in text, text
    for allowed in (verdict(["--allow-program"]), verdict(env={"DOSI_ALLOW_PROGRAM": "true"})):
        assert allowed[0] == 0 and "ready" in allowed[1], allowed[1]
    code, text = verdict(without=["--decisions", "dosi/decisions"])
    assert code == 1 and "no decision to run" in text, text
    (project / "dosi/model.yaml").rename(project / "model.yaml")
    code, text = verdict(["--allow-program"])
    assert code == 1 and "no_model" in text, text
    (project / "dosi/model.yaml").write_text((project / "model.yaml").read_text().replace("sales_target", "target_amount"))
    code, text = verdict(["--allow-program"])
    assert code == 1 and "reads what the model does not have" in text, text
    (project / "model.yaml").rename(project / "dosi/model.yaml")
    connections = (project / "dosi-connections.yaml").read_text()
    (project / "dosi-connections.yaml").write_text("datasources:\n  warehouse: {type: duckdb, uri: \"${DOSI_DOCS_DB}\"}\n")
    code, text = verdict(["--allow-program"])
    assert code == 1 and "no connection is ready" in text and "DOSI_DOCS_DB" in text, text
    (project / "dosi-connections.yaml").write_text(connections)
    print("dosi-check-mcp: ready only when it could decide")


def run_over_mcp(project, server):
    """The configuration as written, started by hand, makes a production run."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("DOSI_")}
    process = subprocess.Popen([BIN / server["command"], *server["args"]], cwd=project, env={**env, "RUST_LOG": "error"},
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def ask(number, method, params):
        process.stdin.write(json.dumps({"jsonrpc": "2.0", "id": number, "method": method, "params": params}) + "\n")
        process.stdin.flush()
        while True:
            answer = json.loads(process.stdout.readline())
            if answer.get("id") == number:
                return answer["result"]

    try:
        ask(1, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}})
        process.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
        request = re.search(r"`run_decision` with `(\{.*?\})`", (REFERENCES / "running.md").read_text().replace("\n", " ")).group(1)
        answer = ask(2, "tools/call", {"name": "run_decision", "arguments": json.loads(request)})
        run = json.loads(answer["content"][0]["text"])
        assert "/production/store_check/" in run["log"], run
        print("mcp:", run["log"].split("/.dosi/")[-1])
    finally:
        process.kill()


if __name__ == "__main__":
    main()
