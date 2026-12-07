"""The dosi the evaluation grades with, and what its runs are compared by."""
import json
import os
import subprocess
import sys
from pathlib import Path


class DosiError(Exception):
    pass


class Dosi:
    """Runs the installed `dosi` in a project, with the project's own model and decisions."""

    def __init__(self, project, bin_dir, decisions="dosi/decisions"):
        self.project, self.bin, self.decisions = Path(project), Path(bin_dir), decisions

    def __call__(self, *args, model=True):
        command = [str(self.bin / "dosi"), *map(str, args), "--format", "json"]
        if model:
            mapping = self.project / "dosi/mapping.yaml"
            command += ["--mapping", "dosi/mapping.yaml"] if mapping.exists() else ["--model", "dosi/model.yaml"]
        env = {k: v for k, v in os.environ.items() if not k.startswith(("DOSI_", "CLAUDE"))}
        env["PATH"] = f"{self.bin}:{env['PATH']}"
        done = subprocess.run(command, cwd=self.project, env=env, capture_output=True, text=True, timeout=600)
        if done.returncode:
            raise DosiError((done.stderr or done.stdout).strip()[-2000:])
        return json.loads(done.stdout)

    def run(self, name, log, as_of=None, every=None, params=None, replay=None):
        """A run (or a replay) into the directory `log`; gives its header."""
        args = ["decision", "run", name, "--decisions", self.decisions, "--allow-program", "--log", log]
        args += ["--replay", replay] if replay else ["--connection", "warehouse", "--as-of", as_of]
        if every and not replay:
            args += ["--every", every]
        for key, value in (params or {}).items():
            args += ["--param", f"{key}={value}"]
        return self(*args)

    def runs(self, *args):
        return self("decision", "runs", *args, "--limit", 1000, "--decisions", self.decisions, model=False)

    def check(self, logs, lines, today, as_of=None):
        args = ["decision", "check", *logs, "--connection", "warehouse", "--today", today]
        for line in lines:
            args += ["--expect", line]
        return self(*args, *(["--as-of", as_of] if as_of else []))["lines"]


def rows(log):
    """{(key…, as_of): (outcome, args)} of a log directory."""
    out = {}
    for line in (Path(log) / "subjects.jsonl").read_text().splitlines():
        row = json.loads(line)
        out[(*map(str, row["key"].values()), row["as_of"])] = (row.get("outcome"), row.get("args") or {})
    return out


def header(log):
    return json.loads((Path(log) / "run.json").read_text())


def testkit(root):
    """The testkit's own reading and comparing of expected rows."""
    sys.path.insert(0, str(Path(root) / "src"))
    from datus_db_testkit import corpus_decision
    return corpus_decision


def lines_of(text):
    return [line.strip() for line in text.splitlines() if line.strip() and not line.strip().startswith("#")]
