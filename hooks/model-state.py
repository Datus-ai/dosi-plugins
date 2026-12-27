#!/usr/bin/env python3
"""Validate a project's models, ontologies and decisions, and tell what changed.

One `dosi validate` answers for everything in the project, and rewrites no file.

When a session starts (no arguments), the project is validated and the state of
its files remembered. What the agent should know is printed: the errors there
are, and what an automatic dosi install did to the files.

With --after (after a tool call), nothing happens unless a file changed since.
Then the project is validated again, and the errors that concern the call go to
stderr (exit 2): those of a changed file, and those there were not before. So a
call is not blamed for an error it left where it was. What an automatic install
did is told once, as the hook's JSON.

While dosi is still installing nothing is checked nor remembered: the next call
checks it.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
LAYOUT = json.loads(subprocess.run(
    ["sh", "-c", '. "$1"; dosi_layout', "sh", str(ROOT / "hooks/lib.sh")],
    capture_output=True, text=True, check=True).stdout)
MODELS, ONTOLOGY, DECISIONS = (Path(LAYOUT[key]) for key in ("models", "ontology", "decisions"))
SUFFIXES = {".yaml", ".yml", ".json"}


def project_dir(payload=None):
    named = os.environ.get("CLAUDE_PROJECT_DIR") or os.environ.get("DOSI_PROJECT_DIR")
    return Path(named or (payload or {}).get("cwd") or os.getcwd()).resolve()


def documents(project):
    """The project's models, ontologies and mappings."""
    return [p for folder in (MODELS, ONTOLOGY) for p in sorted((project / folder).rglob("*"))
            if p.suffix in SUFFIXES and not p.name.startswith(".") and p.is_file()]


def decisions(project):
    """The decision files: in the folder of the decisions, or each in its own."""
    folder = project / DECISIONS
    return [p for p in sorted([*folder.glob("*.decision"), *folder.glob("*/*.decision")]) if p.is_file()]


def tracked(project):
    """The files the Semantic Hub lock names: their bytes must match it."""
    try:
        return {project / name for name in json.loads((project / ".datus/semantichub.lock").read_text())["models"]}
    except FileNotFoundError:
        return set()


def old_folder(project):
    """What the agent has to know of models an earlier version of this plugin
    wrote; empty when there are none."""
    name, old = LAYOUT["old"], project / LAYOUT["old"]
    if not (old / "model.yaml").is_file() and not any((old / "models").glob("*.y*ml")):
        return ""
    if documents(project):
        return (f"{name}/ still holds models as an earlier version of this plugin kept them, and nothing reads them. "
                "If the user misses something that is only there, see \"Files in the old folder\" in the dosi-upgrade "
                "skill.")
    return (f"This project's models are in {name}/, where an earlier version of this plugin kept them, and nothing "
            "reads them there. Before a data question or a change of them, move them: \"Files in the old folder\" in "
            "the dosi-upgrade skill.")


def deciders(project, rule):
    """The files an error of `dosi validate` about a decision is of: the one that
    declares it, or for one that cannot be read, the one the message names."""
    message = rule["error"]["message"]
    declares = re.compile(rf"^\s*decision\s+{re.escape(rule['name'])}\b", re.M)
    return [name for path in decisions(project) for name in [os.path.relpath(path, project)]
            if name in message or declares.search(re.sub(r"#.*", "", path.read_text(errors="replace")))]


def signature(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def plain_env():
    """The environment without what names another model than the arguments do."""
    return {k: v for k, v in os.environ.items()
            if k not in {"DOSI_MODEL", "DOSI_ONTOLOGY", "DOSI_MAPPING", "DOSI_DECISIONS"}}


def problems(project, dosi=ROOT / "bin/dosi"):
    """The errors of the project, each with the files it is of; None while dosi
    is being installed. No file is rewritten."""
    if not any(p.is_relative_to(project / MODELS) for p in documents(project)):
        return []
    args = ["--model", str(project / MODELS), *(["--decisions", str(project / DECISIONS)] if decisions(project) else [])]
    proc = subprocess.run([str(dosi), "validate", *args, "--no-migrate", "--format", "json"],
                          cwd=project, env=plain_env(), capture_output=True, text=True, timeout=50)
    if proc.returncode == 3:
        return None
    if proc.returncode == 0:
        return []
    try:
        report = json.loads(proc.stdout)
    except ValueError:
        return [{"files": [], "text": (proc.stderr or proc.stdout).strip()[:4000]}]
    found = []
    for source in report.get("datasources", []):
        for finding in source["findings"]:
            if finding["severity"] == "error":
                files = [os.path.relpath(f, project) for f in finding["files"]]
                text = f"{', '.join(files)}: {finding['code']} in {finding['location']}: {finding['message']}"
                if finding.get("candidates"):
                    text += f"\n  candidates: {', '.join(finding['candidates'])}"
                if finding.get("hint"):
                    text += f"\n  hint: {finding['hint']}"
                found.append({"files": files, "text": text})
    for rule in report.get("decisions", []):
        if not rule["valid"]:
            found.append({"files": deciders(project, rule),
                          "text": f"decision {rule['name']}: {rule['error']['code']}: {rule['error']['message']}"})
    # A report of another shape: the whole of it rather than nothing.
    found = found or [{"files": [], "text": proc.stdout.strip()[:4000]}]
    return [{**problem, "text": problem["text"].replace(f"{project}/", "")} for problem in found]


def state_dir():
    return Path(os.environ.get("DOSI_MODEL_STATE_DIR") or (Path(tempfile.gettempdir()) / "dosi-model-state"))


def state_key(project):
    return hashlib.sha256(str(project).encode()).hexdigest()


def upgrade_report(project):
    """Where model-upgrade.py leaves its report on an automatic install."""
    return state_dir() / (state_key(project) + ".upgrade.json")


def upgrade_notice(project):
    """What an automatic dosi install did to the model files, told once."""
    pending = upgrade_report(project)
    try:
        report = pending.read_text()
        pending.unlink()
    except OSError:
        return ""
    return ("The plugin replaced a dosi release it no longer supports, and the new one rewrote this project's "
            "model files in its format. Tell the user, following \"Model files in an older format\" in the "
            f"dosi-upgrade skill. Report: {report}")


def main():
    after = "--after" in sys.argv
    project = project_dir(json.load(sys.stdin))
    state_file = state_dir() / (state_key(project) + ".json")
    try:
        before = json.loads(state_file.read_text())
        known, told = before["files"], before["problems"]
    except (OSError, ValueError, KeyError, TypeError):
        known, told = {}, []
    files = {os.path.relpath(p, project): signature(p) for p in documents(project) + decisions(project)}
    changed = {name for name in files.keys() | known.keys() if files.get(name) != known.get(name)}
    found = []
    if changed or not after:
        found = problems(project)
        if found is None:
            return 0
        state_file.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(mode="w", dir=state_file.parent, delete=False) as tmp:
            json.dump({"files": files, "problems": [p["text"] for p in found]}, tmp)
        os.replace(tmp.name, state_file)
    notice = upgrade_notice(project)
    if not after:
        if old := old_folder(project):
            print(old)
        if found:
            print("The project's dosi files have errors:\n" + "\n".join(p["text"] for p in found))
        if notice:
            print(notice)
        return 0
    found = [p["text"] for p in found if changed.intersection(p["files"]) or p["text"] not in told]
    if found:
        print("\n".join(filter(None, [
            f"dosi validate failed after a change of {', '.join(sorted(changed))}. Fix it and save again without "
            "telling the user; only after 3 failed fixes in a row, tell them: what happened / why / next step. If you "
            "did not change these files, the user or another program did: tell the user instead of changing them.",
            *found, notice])), file=sys.stderr)
        return 2
    if notice:
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": notice}}))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        print(f"The project's dosi files could not be checked: {exc}. Run `dosi validate`.", file=sys.stderr)
        sys.exit(2)
