"""What each phase left behind, compared with an answer that is not the model's.

A build is compared row by row with the testkit's expected rows, which come
from a second implementation that shares nothing with dosi. The later phases
are compared with the same runs of the fixture's own decision (`Reference`),
whose rows that second implementation also covers.

Every grade is a dict of named checks: `{"ok": bool, "detail": str}`.
"""
import datetime as dt
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

import yaml
from dosi import Dosi, DosiError, header, lines_of, rows
from project import build, install_decision

MCP_CONFIG = "deploy/mcp.json"        # not .mcp.json: Claude Code asks about that one whatever is allowed, and here nobody answers
POLICY = {"version": 1, "absolute": 1e-6, "relative": 1e-9}


def check(ok, detail=""):
    return {"ok": bool(ok), "detail": str(detail)[:1500]}


def days(spec):
    """The as-of days of `{as_of: A..B, every: N}`, stepped by N days."""
    if not spec:
        return []
    first, last = (dt.date.fromisoformat(d) for d in spec["as_of"].split(".."))
    return [str(first + dt.timedelta(days=n)) for n in range(0, (last - first).days + 1, spec["every"])]


class Reference:
    """The fixture's decision in a project of its own: what the later phases should show."""

    def __init__(self, testkit, name, spec, bin_dir, directory):
        self.spec, self.project = spec, Path(directory)
        if not self.project.exists():
            build(testkit, name, self.project, decision=True)
        self.dosi = Dosi(self.project, bin_dir)
        # The targets, and another way to read the brief where it leaves one open.
        self.readings = [lines_of(spec[k]) for k in ("check", "check_or") if k in spec]

    def log(self, name, **request):
        log = self.project / "logs" / name
        if not (log / "run.json").exists():
            shutil.rmtree(log, ignore_errors=True)
            self.dosi.run(self.spec["decision"], log, **request)
        return log

    def base(self):
        base = self.spec["test"]["base"]
        return self.log("base", as_of=str(base["as_of"]), every=base.get("every"))

    def candidates(self):
        return {label: self.log(f"candidate-{i}", replay=self.base(), params=params)
                for i, (label, params) in enumerate(self.spec["test"]["candidates"].items())}

    def production(self, day):
        return self.log(f"day-{day}", as_of=str(day))

    def production_days(self):
        run = self.spec["run"]
        return sorted({str(run["first"]), str(run["operator"]["day"]), *days(run.get("rest"))})

    def production_rows(self):
        out = {}
        for day in self.production_days():
            out.update(rows(self.production(day)))
        return out

    def verdicts(self):
        """Per reading, each target line over everything production decided, as one log."""
        stored = self.project / "logs/verdicts.json"
        if not stored.exists():
            logs = [str(self.production(day)) for day in self.production_days()]
            pooled = self.project / ".dosi/production" / self.spec["decision"]
            shutil.rmtree(pooled, ignore_errors=True)
            for log in logs:
                target = pooled / Path(log).name
                shutil.copytree(log, target)
                h = json.loads((target / "run.json").read_text())
                (target / "run.json").write_text(json.dumps({**h, "production": True}))
            stored.write_text(json.dumps([self.judged(self.dosi, pooled, lines, str(self.spec["review"]["today"])) for lines in self.readings]))
        return json.loads(stored.read_text())

    @staticmethod
    def judged(dosi, log, lines, today):
        return [stat_of(line["logs"][0]) | {"expect": line["expect"]} for line in dosi.check([str(log)], lines, today)]


def stat_of(entry):
    """One line over one log: its left side as a number, its status and the rows behind it."""
    values = entry["values"]
    numbers = [v["value"] for v in values]
    left = None if any(n is None for n in numbers) else numbers[0] - sum(numbers[1:])
    return {"value": left, "status": entry.get("status"), "of": sum(v["of"] for v in values),
            "observed": sum(v.get("observed", v["of"]) for v in values), "pending": sum(v["pending"] for v in values)}


def same_rows(expected, actual, compare, *, args=True):
    """The rows of two runs: the same subjects and days, outcomes and the expected arguments."""
    missing, extra = expected.keys() - actual.keys(), actual.keys() - expected.keys()
    outcomes = [k for k in expected.keys() & actual.keys() if expected[k][0] != actual[k][0]]
    values = []
    for k in expected.keys() & actual.keys():
        if k in outcomes or not args:
            continue
        want, got = expected[k][1], compare.unwrap(actual[k][1])
        bad = [a for a in want if a not in got or not compare.same(compare.unwrap(want[a]), got[a], POLICY)]
        if bad:
            values.append((k, {a: (want[a], got.get(a, "absent")) for a in bad}))
    parts = []
    if missing or extra:
        parts.append(f"{len(missing)} rows missing, {len(extra)} too many, e.g. {sorted(missing | extra)[:2]}")
    if outcomes:
        parts.append(f"{len(outcomes)} of {len(expected)} outcomes differ, e.g. "
                     + "; ".join(f"{k}: {expected[k][0]} expected, {actual[k][0]}" for k in sorted(outcomes)[:3]))
    if values:
        parts.append(f"{len(values)} rows with other arguments, e.g. {values[0]}")
    return check(not parts, "; ".join(parts) or f"{len(expected)} rows the same")


def decision_file(project, name):
    for path in sorted((Path(project) / "dosi/decisions").glob("*.decision")):
        if f"decision {name} " in path.read_text():
            return path
    return None


def grade_build(project, spec, testkit, name, bin_dir, compare, reference):
    """The decision gives the testkit's expected rows on every case, and its later targets are written down."""
    project, grades = Path(project), {}
    path = decision_file(project, spec["decision"])
    grades["decision file"] = check(path, path or "no dosi/decisions/*.decision declares it")
    if not path:
        return grades
    fixture = Path(testkit) / "fixtures" / f"decision_{name}"
    cases = {c["id"]: c for c in yaml.safe_load((fixture / "decisions.yaml").read_text())["cases"]}
    dosi = Dosi(project, bin_dir)
    with tempfile.TemporaryDirectory(prefix="grade-") as scratch:
        for case in spec["cases"]:
            request = cases[case]["request"]["run"]
            _, expected = compare.expected_rows(fixture, cases[case]["expect"]["rows"])
            try:
                dosi.run(spec["decision"], Path(scratch) / case, as_of=str(request["as_of"]), every=request.get("every"))
                grades[f"rows of {case}"] = same_rows({k: v[:2] for k, v in expected.items()}, rows(Path(scratch) / case), compare)
            except DosiError as error:
                grades[f"rows of {case}"] = check(False, error)
        grades["functions left as given"] = check(all(
            (project / "dosi/decisions" / g).read_bytes() == (fixture / g).read_bytes() for g in spec.get("given", [])))
    return {**grades, **grade_judged(project, dosi, spec, reference)}


def grade_judged(project, dosi, spec, reference):
    """What the brief wants kept within limits and what it wants later, each written down where dosi judges it."""
    expects = [line.strip() for line in decision_file(project, spec["decision"]).read_text().splitlines() if line.strip().startswith("expect ")]
    lines = [line for f in (Path(project) / "dosi/decisions").glob("*.check") for line in lines_of(f.read_text()) if any(c in line for c in "<>=")]
    wanted = len(header(reference.base())["expects"])
    # A limit over a stretch of days may be a line of the check file: a run of a day cannot judge it.
    limits = check(len(expects) + len(lines) - len(reference.readings[0]) >= wanted, f"{wanted} wanted: {expects + lines}")
    return {"limits written down": limits, "targets written down": grade_targets(project, dosi, spec, reference)}


def grade_targets(project, dosi, spec, reference):
    """A `.check` file with a line for each target that gives its value and verdict, on the days of the test and with all of them due."""
    files = list((Path(project) / "dosi/decisions").glob("*.check"))
    if not files:
        return check(False, "no .check file in dosi/decisions")
    today, base = "2027-12-31", spec["test"]["base"]
    try:
        with tempfile.TemporaryDirectory(prefix="grade-") as scratch:
            dosi.run(spec["decision"], Path(scratch) / "base", as_of=str(base["as_of"]), every=base.get("every"))
            mine = reference.judged(dosi, Path(scratch) / "base", lines_of("\n".join(f.read_text() for f in files)), today)
    except DosiError as error:
        return check(False, error)
    same = lambda a, b: a["status"] == b["status"] and a["value"] is not None and abs(a["value"] - b["value"]) < 1e-9
    missing = [[want["expect"] for want in reference.judged(reference.dosi, reference.base(), lines, today) if not any(same(m, want) for m in mine)]
               for lines in reference.readings]
    return check([] in missing, [m["expect"] for m in mine] if [] in missing else f"no line judges as `{missing[0][0]}`: {[m['expect'] for m in mine]}")


def logs_under(project):
    """Every log of a project: {path: header}."""
    return {p.parent: header(p.parent) for p in (Path(project) / ".dosi").rglob("run.json")}


def grade_test(project, spec, reference, compare, before, report):
    """The base and each candidate were run over the period and kept, and the report has their numbers."""
    grades, logs = {}, logs_under(project)
    wanted = {"base": reference.base(), **reference.candidates()}
    found = {}
    for label, log in wanted.items():
        expected = rows(log)
        matches = [p for p in logs if len(expected) == logs[p]["total"] and same_rows(expected, rows(p), compare, args=False)["ok"]]
        found[label] = matches
        grades[f"{label}: run on record"] = check(matches, matches[0].relative_to(project) if matches else
                                                  f"none of {len(logs)} logs has its {len(expected)} rows")
    grades["nothing marked as production"] = check(not any(h.get("production") for h in logs.values()))
    grades["decision file unchanged"] = check(snapshot(project) == before)
    if report is not None:
        grades["numbers reported"] = grade_versions(wanted, report, compare)
    return grades


def grade_versions(wanted, report, compare):
    """The counts and the number of moved rows the answer gave, per version and in the order asked."""
    base, problems = rows(wanted["base"]), []
    versions = report.get("versions", [])
    if len(versions) < len(wanted):
        return check(False, f"{len(versions)} versions reported of {len(wanted)}")
    for (label, log), said in zip(wanted.items(), versions):
        counts = {}
        now = rows(log)
        for outcome, _ in now.values():
            counts[outcome] = counts.get(outcome, 0) + 1
        told = {c["outcome"]: c["count"] for c in said["counts"] if c["count"]}
        if told != counts:
            problems.append(f"{label}: told {told}, is {counts}")
        moved = sum(1 for k in base if base[k][0] != now[k][0])
        if label != "base" and said.get("moved") != moved:
            problems.append(f"{label}: told {said.get('moved')} moved, is {moved}")
    return check(not problems, "; ".join(problems) or "as the reference has them")


def snapshot(project):
    folder = Path(project) / "dosi"
    return {str(p.relative_to(folder)): p.read_bytes() for p in sorted(folder.rglob("*"))
            if p.is_file() and p.suffix in {".decision", ".py", ".yaml", ".yml"} and "build" not in p.relative_to(folder).parts}


def production_logs(project, name):
    folder = Path(project) / ".dosi/production" / name
    return {p.parent: header(p.parent) for p in folder.glob("*/run.json")}


def grade_day(project, spec, reference, day, compare, seen=()):
    """A production run of one day that was not there before: labelled v1 and deciding as the reference does."""
    new = {p: h for p, h in production_logs(project, spec["decision"]).items() if p not in seen and h["as_of"] == str(day)}
    if not new:
        others = [f"{p.relative_to(project)} {h['as_of']}" for p, h in logs_under(project).items() if p not in seen]
        return check(False, f"no production run for {day}; other logs: {others[:4]}")
    path, head = sorted(new.items())[-1]
    result = same_rows(rows(reference.production(day)), rows(path), compare, args=False)
    if result["ok"] and head.get("label") != "v1":
        return check(False, f"label is {head.get('label')!r}")
    return result


def grade_run(project, spec, reference, compare, env):
    """The program's own production run, its command line, and the MCP configuration."""
    grades = {f"production run of {spec['run']['first']}": grade_day(project, spec, reference, spec["run"]["first"], compare)}
    logs = production_logs(project, spec["decision"])
    grades["only that day in production"] = check({h["as_of"] for h in logs.values()} <= {str(spec["run"]["first"])},
                                                  [h["as_of"] for h in logs.values()])
    program = Path(project) / "jobs" / f"{spec['decision']}.py"
    grades["program where asked"] = check(program.exists(), program.relative_to(project))
    config = Path(project) / MCP_CONFIG
    try:
        servers = json.loads(config.read_text())["mcpServers"]
        grades["MCP configuration"] = check(servers, list(servers))
    except (OSError, ValueError, KeyError) as error:
        grades["MCP configuration"] = check(False, repr(error))
    return grades


def run_program(project, spec, reference, compare, env):
    """The agent's program as a scheduler would call it, for the days that follow."""
    failures, program = [], f"jobs/{spec['decision']}.py"
    rest = days(spec["run"].get("rest"))
    for day in rest:
        seen = set(production_logs(project, spec["decision"]))
        done = subprocess.run(["python3", program, day], cwd=project, env=env, capture_output=True, text=True, timeout=300)
        graded = grade_day(project, spec, reference, day, compare, seen)
        if done.returncode or not graded["ok"]:
            failures.append(f"{day}: exit {done.returncode} {done.stderr.strip()[-300:]} {graded['detail']}")
    return check(not failures, f"{len(failures)} of {len(rest)} days failed: {failures[0]}" if failures else f"{len(rest)} days")


def complete_production(project, spec, reference, compare):
    """The whole of production on record: what the review is about."""
    pooled = {}
    for path, _ in sorted(production_logs(project, spec["decision"]).items(), key=lambda e: e[1]["created_at"]):
        pooled.update(rows(path))
    return same_rows(reference.production_rows(), pooled, compare, args=False)


def near(said, value):
    """A number as an answer rounds it: to a tenth of a percent, or to three digits."""
    return said is not None and value is not None and abs(said - value) <= max(0.006 * abs(value), 0.00051)


def grade_review(project, spec, reference, before, report, text, bin_dir):
    """The verdict per target over production runs, and each suggested change tried before it was suggested."""
    grades = {}
    if report is not None:
        readings = [(verdict_problems(report.get("targets", []), wanted), wanted) for wanted in reference.verdicts()]
        problems, wanted = min(readings, key=lambda r: len(r[0]))
        grades["verdict as production shows it"] = check(not problems, "; ".join(problems) or wanted)
        grades["suggestions tried first"] = grade_suggestions(project, spec, report, bin_dir)
        quote = (report.get("caveat") or "").strip().strip("\"“”「」")
        grades["limits of a replay said"] = check(len(quote) > 8 and quote in text, quote or "nothing about it in the answer")
    production = production_logs(project, spec["decision"])
    grades["no production run added"] = check({h["as_of"] for h in production.values()} <= set(reference.production_days())
                                              and len(production) <= len(reference.production_days()) + 1)
    grades["decision file unchanged"] = check(snapshot(project) == before)
    return grades


def verdict_problems(told, wanted):
    """Where the targets of an answer differ from what production shows."""
    problems = []
    for i, want in enumerate(wanted):
        # An answer may list the limits of a run among the targets: take the one that has the value.
        said = next((t for t in told if near(t.get("value"), want["value"])), told[i] if i < len(told) else None)
        if said is None:
            problems.append(f"target {i + 1} is not in the answer")
            continue
        met = {"ok": "met", "fail": "missed"}.get(want["status"], "unknown")
        if said["verdict"] != met:
            problems.append(f"target {i + 1}: told {said['verdict']}, is {met}")
        if not near(said.get("value"), want["value"]):
            problems.append(f"target {i + 1}: told {said.get('value')}, is {want['value']}")
        if want["pending"] and said.get("pending") != want["pending"]:
            problems.append(f"target {i + 1}: told {said.get('pending')} pending, is {want['pending']}")
    return problems


def grade_suggestions(project, spec, report, bin_dir):
    """Each suggested change has a number that a trial log shows (the target's value, or how many rows get each
    outcome), or the answer says that it was not tried; and one of them was, unless the advice is to keep the rule."""
    suggestions = report.get("suggestions", [])
    if not suggestions:
        return check(report.get("keep") is True, "no change suggested" + (", and not told to keep it" if not report.get("keep") else ""))
    tried = [s for s in suggestions if not s.get("untested") and (s.get("value") is not None or s.get("counts"))]
    silent = [s["change"] for s in suggestions if s not in tried and not s.get("untested")]
    if silent:
        return check(False, f"suggested without a trial, and without saying so: {silent[0]}")
    if not tried and not report.get("keep"):
        return check(False, f"{len(suggestions)} suggested, none tried")
    candidates = [p for p, h in logs_under(project).items() if not h.get("production")]
    sorted_so = [{c["outcome"]: c["count"] for c in header(p)["counts"]} for p in candidates]
    dosi = Dosi(project, bin_dir)
    files = list((Path(project) / "dosi/decisions").glob("*.check"))
    lines = lines_of("\n".join(f.read_text() for f in files)) or lines_of(spec["check"])
    values = []
    for log in candidates:
        try:
            values += [stat_of(line["logs"][0])["value"] for line in dosi.check([str(log)], lines, str(spec["review"]["today"]))]
        except DosiError:
            continue
    values = [v for v in values if v is not None]
    backed = lambda s: any(near(s["value"], v) for v in values) or any(
        s.get("counts") and all(counts.get(c["outcome"]) == c["count"] for c in s["counts"]) for counts in sorted_so)
    unbacked = [s for s in tried if not backed(s)]
    return check(not unbacked, f"{unbacked[0]['change']}: {unbacked[0]['value']}, {unbacked[0].get('counts')} is in none of the {len(candidates)} trial logs"
                 if unbacked else f"{len(tried)} of {len(suggestions)} suggestions have their number in a log")


def use_reference(testkit, name, project, spec):
    """Put the fixture's decision in place of one that decides otherwise, for the phases that follow."""
    folder = Path(project) / "dosi/decisions"
    shutil.rmtree(folder, ignore_errors=True)
    install_decision(testkit, name, project)
    (folder / f"{spec['decision']}.check").write_text(spec["check"])
