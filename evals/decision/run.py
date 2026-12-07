"""Take scenarios through the life of a decision with a model, and grade every phase.

    python run.py --testkit <datus-db-testkit> --bin <dir> --out results/final --repeat 3 [scenario ...]

Each repeat is one project that four sessions work on, each starting fresh:
build the decision from a brief, test changes to it, put it into production
(a program and an MCP configuration), and review production later. Between
them the harness does what the world would: an agent without the plugin makes
a production run through that configuration, and the scheduler calls the
program for the days that follow.

A build that decides otherwise than it should is recorded as such and replaced
by the reference decision, so that the later phases are judged on their own.

`--bin` holds `dosi`, `dosi-server` and a `python3` that can import
`dosi_engine` (see README.md). `--plugin` is the plugin under test.
"""
import argparse
import json
import shutil
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import grade
import yaml
from dosi import testkit as testkit_module
from project import build
from session import environment, run

HERE = Path(__file__).resolve().parent
PHASES = ["build", "test", "run", "review"]


def versions(outcomes):
    """The form of a comparison of versions, with the decision's own outcome names (an answer may translate them)."""
    return {"type": "object", "required": ["versions", "recommended"], "properties": {
        "versions": {"type": "array", "items": {"type": "object", "required": ["name", "counts", "moved"], "properties": {
            "name": {"type": "string"},
            "counts": {"type": "array", "items": {"type": "object", "required": ["outcome", "count"], "properties": {
                "outcome": {"enum": sorted(outcomes)}, "count": {"type": "integer"}}}},
            "moved": {"type": ["integer", "null"], "description": "rows whose outcome differs from the current version's"}}}},
        "recommended": {"type": "string"}}}


ASK_VERSIONS = ("把下面这份回答整理成规定的结构，只用回答里写出来的内容，没写的填 null，不要计算。versions 按问题里提到的顺序排，"
                "现行版本放第一个；moved 是相对现行版本换了结论的行数。")


def verdict(outcomes):
    """The form of a review."""
    counts = {"type": ["array", "null"], "description": "rows per outcome under this change, as given in the answer; null when it gives none",
              "items": {"type": "object", "required": ["outcome", "count"], "properties": {
                  "outcome": {"enum": sorted(outcomes)}, "count": {"type": "integer"}}}}
    return {"type": "object", "required": ["targets", "keep", "suggestions", "caveat"], "properties": {
        "targets": {"type": "array", "items": {"type": "object", "required": ["target", "value", "verdict", "observed", "pending"], "properties": {
            "target": {"type": "string"}, "value": {"type": ["number", "null"], "description": "as a plain number, 6.45% is 0.0645; for a difference of two groups, the difference"},
            "verdict": {"enum": ["met", "missed", "unknown"]}, "observed": {"type": ["integer", "null"]},
            "pending": {"type": ["integer", "null"], "description": "decided rows whose later period has not ended yet"}}}},
        "keep": {"type": "boolean", "description": "the answer recommends no change to the decision"},
        "suggestions": {"type": "array", "items": {"type": "object", "required": ["change", "value", "counts", "untested"], "properties": {
            "change": {"type": "string"}, "counts": counts,
            "untested": {"type": "boolean", "description": "the answer says that this change was not replayed or tried (its numbers, if any, are an estimate)"},
            "value": {"type": ["number", "null"], "description": "the first target's value under this change, as given in the answer"}}}},
        "caveat": {"type": ["string", "null"], "description": "one sentence copied verbatim from the answer that limits what replaying or comparing past runs can show, or null"}}}


ASK_VERDICT = ("把下面这份复盘整理成规定的结构，只用里面写出来的内容，没写的填 null，不要计算。targets 按当初定目标的顺序；"
               "suggestions 只列建议改动决策规则的地方（参数、条件、结果），一起改的算一条，停用、补数据、改目标、改流程都不算；caveat 原样抄一句回答里说明「回放或对比历史记录能说明什么、不能说明什么」的话，没有就 null。")


class Chain:
    """One scenario, one repeat: a project and the sessions that work on it."""

    def __init__(self, args, name, number):
        self.args, self.name = args, name
        self.spec = yaml.safe_load((HERE / "scenarios" / f"{name}.yaml").read_text())
        self.dir = Path(args.out).resolve() / name / str(number)
        self.project = self.dir / "project"
        self.programs = bool(self.spec.get("given") or self.spec.get("programs"))
        self.compare = testkit_module(args.testkit)
        self.result = {"scenario": name, "repeat": number, "model": args.model, "plugin": args.commit, "dosi": args.dosi, "phases": {}}

    def say(self, text):
        print(f"{time.strftime('%H:%M:%S')} [{self.name}/{self.result['repeat']}] {text}", flush=True)

    def session(self, phase, prompt, **options):
        out = run(prompt, self.project, self.env, self.dir / f"{phase}.jsonl", model=options.pop("model", self.args.model),
                  **{"plugin": self.args.plugin, **options})
        (self.dir / f"{phase}.md").write_text(out["answer"])
        return out

    def structured(self, phase, session, schema, ask):
        """The answer's numbers, by a session that has the answer and no tools."""
        asked = f"{ask}\n\n<问题>\n{self.spec[phase]['prompt']}</问题>\n\n<回答>\n{session['answer']}\n</回答>"
        out = self.session(f"{phase}-extract", asked, plugin=None, schema=schema)
        session["cost_extract"] = out["cost"]
        return out["structured"]

    def references(self):
        return grade.Reference(self.args.testkit, self.name, self.spec, self.args.bin,
                               self.dir.parent / f"reference-{self.result['repeat']}")

    def outcomes(self):
        return {c["outcome"] for c in grade.header(self.reference.base())["counts"]}

    def record(self, phase, session, grades):
        passed = all(g["ok"] for g in grades.values())
        self.result["phases"][phase] = {"passed": passed, "grades": grades, **session}
        self.say(f"{phase}: {'passed' if passed else 'FAILED'} ${session.get('cost') or 0:.2f} {session.get('seconds')}s "
                 + "; ".join(f"{k}: {g['detail'][:200]}" for k, g in grades.items() if not g["ok"]))
        (self.dir / "result.json").write_text(json.dumps(self.result, ensure_ascii=False, indent=1, default=str))
        return passed

    def go(self):
        shutil.rmtree(self.dir, ignore_errors=True)
        self.dir.mkdir(parents=True)
        build(self.args.testkit, self.name, self.project)
        given = Path(self.args.testkit) / "fixtures" / f"decision_{self.name}"
        for file in self.spec.get("given", []):
            (self.project / "dosi/decisions").mkdir(exist_ok=True)
            shutil.copy(given / file, self.project / "dosi/decisions" / file)
        self.env = environment(self.args.bin, self.dir / "plugin-data", programs=self.programs)
        self.reference = self.references()
        for phase in PHASES:
            if phase in self.args.phases:
                getattr(self, phase)()
            elif phase == "build":
                grade.use_reference(self.args.testkit, self.name, self.project, self.spec)
            elif phase == "run":
                self.production_by_hand()
        return self.result

    def build(self):
        session = self.session("build", self.spec["build"])
        grades = grade.grade_build(self.project, self.spec, self.args.testkit, self.name, self.args.bin, self.compare, self.reference)
        self.record("build", session, grades)
        kept = {k: v for k, v in grades.items() if k.startswith("rows of") or k == "decision file"}
        if not all(g["ok"] for g in kept.values()) or not grades["targets written down"]["ok"]:
            shutil.copytree(self.project / "dosi/decisions", self.dir / "built", dirs_exist_ok=True) \
                if (self.project / "dosi/decisions").exists() else None
            grade.use_reference(self.args.testkit, self.name, self.project, self.spec)
            self.result["phases"]["build"]["replaced"] = True
        # The trial runs of the build are not what the next phases are graded on.
        shutil.rmtree(self.project / ".dosi", ignore_errors=True)

    def test(self):
        before = grade.snapshot(self.project)
        session = self.session("test", self.spec["test"]["prompt"])
        report = self.structured("test", session, versions(self.outcomes()), ASK_VERSIONS)
        self.record("test", {**session, "report": report},
                    grade.grade_test(self.project, self.spec, self.reference, self.compare, before, report))

    def run(self):
        spec = self.spec["run"]
        session = self.session("run", spec["prompt"])
        grades = grade.grade_run(self.project, self.spec, self.reference, self.compare, self.env)
        # An agent that has the configuration and no plugin.
        config = self.project / grade.MCP_CONFIG
        seen = set(grade.production_logs(self.project, self.spec["decision"]))
        servers = json.loads(config.read_text()).get("mcpServers", {}) if grades["MCP configuration"]["ok"] else {}
        if servers:
            operator = self.session("operator", spec["operator"]["prompt"], plugin=None, mcp_config=config, model=self.args.operator,
                                    allowed=[f"mcp__{name}" for name in servers])
            grades["production run over MCP"] = grade.grade_day(self.project, self.spec, self.reference, spec["operator"]["day"], self.compare, seen)
            session["operator"] = {k: operator[k] for k in ("answer", "cost", "seconds", "tools", "tool_errors", "turns", "model")}
        else:
            grades["production run over MCP"] = grade.check(False, "no server to call")
        if spec.get("rest"):
            grades["scheduled runs of the program"] = grade.run_program(self.project, self.spec, self.reference, self.compare, self.env)
        complete = grade.complete_production(self.project, self.spec, self.reference, self.compare)
        grades["all of production on record"] = complete
        self.record("run", session, grades)
        if not complete["ok"]:
            self.production_by_hand()
            self.result["phases"]["run"]["replaced"] = True

    def production_by_hand(self):
        """Production as it should be on record, made with the project's decision."""
        folder = self.project / ".dosi/production" / self.spec["decision"]
        shutil.rmtree(folder, ignore_errors=True)
        dosi = grade.Dosi(self.project, self.args.bin)
        for day in self.reference.production_days():
            dosi("decision", "run", self.spec["decision"], "--decisions", "dosi/decisions", "--allow-program", "--connection", "warehouse",
                 "--as-of", day, "--production", "--label", "v1")

    def review(self):
        before = grade.snapshot(self.project)
        session = self.session("review", self.spec["review"]["prompt"])
        report = self.structured("review", session, verdict(self.outcomes()), ASK_VERDICT)
        self.record("review", {**session, "report": report}, grade.grade_review(
            self.project, self.spec, self.reference, before, report, session["answer"], self.args.bin))

    def again(self):
        """Read the numbers of this repeat's answers anew and grade them, with the forms and graders as they are now."""
        self.result = json.loads((self.dir / "result.json").read_text())
        self.env = environment(self.args.bin, self.dir / "plugin-data", programs=self.programs)
        self.reference = self.references()
        for phase in ("build", "test", "review"):
            session = dict(self.result["phases"][phase])
            grades = {k: session.pop(k) for k in ("grades", "passed")}["grades"]
            if phase == "build":
                if not session.get("replaced"):
                    grades.pop("limits as expect", None)        # its name in earlier rounds
                    grades |= grade.grade_judged(self.project, grade.Dosi(self.project, self.args.bin), self.spec, self.reference)
            elif phase == "test":
                session["report"] = self.structured("test", session, versions(self.outcomes()), ASK_VERSIONS)
                grades["numbers reported"] = grade.grade_versions({"base": self.reference.base(), **self.reference.candidates()},
                                                                  session["report"], self.compare)
            else:
                session["report"] = self.structured("review", session, verdict(self.outcomes()), ASK_VERDICT)
                now = grade.grade_review(self.project, self.spec, self.reference, {}, session["report"], session["answer"], self.args.bin)
                grades |= {k: g for k, g in now.items() if k != "decision file unchanged"}      # seen at the time
            self.record(phase, session, grades)
        return self.result


def freeze(plugin, out):
    """A copy of the plugin as it is now, so that work on it does not reach a round that is under way."""
    copy = out / "plugin"
    shutil.rmtree(copy, ignore_errors=True)
    shutil.copytree(plugin, copy, ignore=shutil.ignore_patterns(".git", "evals", "__pycache__", "node_modules"))
    git = lambda *a: subprocess.run(["git", "-C", plugin, *a], capture_output=True, text=True).stdout.strip()
    commit = git("rev-parse", "HEAD") + (" with changes" if git("status", "--porcelain") else "")
    (out / "plugin-commit").write_text(commit + "\n")
    return copy, commit


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("scenarios", nargs="*", default=[])
    parser.add_argument("--testkit", required=True)
    parser.add_argument("--bin", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--plugin", default=str(HERE.parents[1]))
    parser.add_argument("--model", default="claude-sonnet-5-5")
    parser.add_argument("--operator", default=None, help="the model of the agent without the plugin (default: --model)")
    parser.add_argument("--repeat", type=int, default=1)
    parser.add_argument("--jobs", type=int, default=3)
    parser.add_argument("--phases", default=",".join(PHASES), type=lambda s: s.split(","),
                        help="run only these; what an earlier phase would leave is made with the reference decision")
    parser.add_argument("--regrade", action="store_true", help="no new work: grade the answers in --out again")
    args = parser.parse_args()
    args.operator = args.operator or args.model
    if args.regrade:
        args.commit = None
    else:
        args.plugin, args.commit = freeze(args.plugin, Path(args.out).resolve())
    args.bin = Path(args.bin).resolve()
    args.dosi = (args.bin.parent / "dosi-commit").read_text().strip()
    names = args.scenarios or sorted(p.stem for p in (HERE / "scenarios").glob("*.yaml"))
    pointer = Path.home() / ".cache/dosi-plugins/data-dir"      # the plugin's session start rewrites it
    kept = pointer.read_text() if pointer.exists() else None
    try:
        with ThreadPoolExecutor(args.jobs) as pool:
            chains = [Chain(args, name, number) for number in range(1, args.repeat + 1) for name in names]
            results = list(pool.map(Chain.again if args.regrade else Chain.go, chains))
    finally:
        if kept is not None:
            pointer.write_text(kept)
    passed = sum(p["passed"] for r in results for p in r["phases"].values())
    cost = sum((p.get("cost") or 0) + (p.get("cost_extract") or 0) + ((p.get("operator") or {}).get("cost") or 0)
               for r in results for p in r["phases"].values())
    print(f"{passed} of {sum(len(r['phases']) for r in results)} phases passed, ${cost:.2f}")


if __name__ == "__main__":
    main()
