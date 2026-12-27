#!/usr/bin/env python3
"""Take the project's model files through a dosi upgrade that changes their format.

    model-upgrade.py <new dosi> <from> <to> <backup root> [--stop-on-errors] [--notify]

ensure-binary.sh runs it with the release it just installed, before
bin/current points there: from then on any load (a hook, the MCP server, a
query) rewrites an old file, valid or not, and an older dosi can no longer
read it. In order:

  1. find the files the new release would rewrite, by loading a copy
  2. check the project, which changes nothing
  3. with --stop-on-errors and errors: stop here, exit 1, nothing changed
  4. back the files up, then rewrite them with a normal `validate`

Prints a JSON report; prints nothing when no file changes format. Files the
Semantic Hub lock names are left alone: their bytes must match it.
"""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

HOOKS = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("model_state", HOOKS / "model-state.py")
model_state = importlib.util.module_from_spec(spec)
spec.loader.exec_module(model_state)

def load(dosi, project, path):
    """A normal load of one file: it rewrites one in an older format."""
    subprocess.run([dosi, "validate", "--model", str(path)], cwd=project, env=model_state.plain_env(),
                   capture_output=True, text=True, timeout=50)


def old_format(dosi, project, files):
    """The files a normal load by the new release would rewrite."""
    found = []
    with tempfile.TemporaryDirectory() as tmp:
        for path in files:
            copy = Path(tmp) / path.relative_to(project)
            copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, copy)
        for path in files:
            copy = Path(tmp) / path.relative_to(project)
            load(dosi, tmp, copy)
            if copy.read_bytes() != path.read_bytes():
                found.append(path)
    return found


def uncommitted(project, path):
    """Whether git has no committed copy of the file as it is now."""
    try:
        proc = subprocess.run(["git", "status", "--porcelain", "--ignored", "--", str(path)], cwd=project,
                              capture_output=True, text=True, timeout=10)
    except OSError:
        return True
    return proc.returncode != 0 or bool(proc.stdout.strip())


def main():
    dosi, old, new, backups = sys.argv[1:5]
    stop = "--stop-on-errors" in sys.argv[5:]
    project = model_state.project_dir()
    tracked = model_state.tracked(project)
    files = old_format(dosi, project, [p for p in model_state.documents(project) if p not in tracked])
    if not files:
        return 0

    def name(path):
        return str(path.relative_to(project))

    errors = {}
    for problem in model_state.problems(project, dosi) or []:
        errors.setdefault(", ".join(problem["files"]) or "the project", []).append(problem["text"])
    report = {"project": str(project), "from": old, "to": new, "files": [name(p) for p in files],
              "errors": errors, "rewritten": False}
    if errors and stop:
        print(json.dumps(report, ensure_ascii=False))
        return 1

    report["uncommitted_before"] = [name(p) for p in files if uncommitted(project, p)]
    backup = Path(backups) / f"{time.strftime('%Y%m%d-%H%M%S')}-{old}-to-{new}-{os.getpid()}"
    for path in files:
        copy = backup / path.relative_to(project)
        copy.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, copy)
    report["backup"] = str(backup)
    for path in files:
        load(dosi, project, path)
    report["rewritten"] = True
    if "--notify" in sys.argv[5:]:
        # Nobody waits for this output (an automatic install): model-state.py
        # hands the report to the agent after its next tool call.
        pending = model_state.upgrade_report(project)
        pending.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        pending.write_text(json.dumps(report, ensure_ascii=False))
    print(json.dumps(report, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
        print(json.dumps({"errors": {"model-upgrade": [str(exc)]}, "rewritten": False}))
        sys.exit(1)
