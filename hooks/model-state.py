#!/usr/bin/env python3
"""Load a project's model files through Dosi, and tell which ones changed.

This is ordinary model validation, not a YAML converter; loading a file in an
older format rewrites it. Cache only stable versions actually loaded.

When a session starts (no arguments), every model file is loaded, so that later
only what changed since is. What the agent should know is printed: the errors
there are, and what an automatic dosi install did to the files.

With --after (after a tool call), only the YAML/JSON files under dosi/ that
changed since their last load are loaded. Their problems go to stderr
(exit 2). Without problems, the changed paths are printed, one per line,
with any changed dosi/**/*.decision (remembered, not loaded here). Hub
snapshots (dosi/models/) are loaded only when the call names them, and are
not printed: nothing else reads them. A line that starts with "!" is what an
automatic install did, told once.

While dosi is still installing nothing is checked nor remembered: the next call
checks it.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
SUFFIXES = {".yaml", ".yml", ".json"}
PROTECTED = {"profiles.yml", "dosi-connections.yaml", "secrets.env", ".env"}


def hub(project):
    """Where independent Hub snapshots live: dosi/models/."""
    return (project / "dosi" / "models").resolve()


def under_dosi(project, suffixes):
    """The files under dosi/ with these suffixes, outside dosi/build/ (scratch).

    Only load independent Hub snapshots when explicitly selected. A scan
    during transfer could otherwise rewrite another file and its digest.
    """
    model_dir = project / "dosi"
    return {p.resolve() for p in model_dir.rglob("*") if p.is_file() and p.suffix.lower() in suffixes
            and p.parent != model_dir / "models"
            and p.name not in PROTECTED and "build" not in p.relative_to(model_dir).parts}


def independent(project, path):
    """Whether no other document under dosi/ reads this file: a Hub snapshot or scratch."""
    model_dir = (project / "dosi").resolve()
    return path.parent == hub(project) or (
        path.is_relative_to(model_dir) and "build" in path.relative_to(model_dir).parts)


def targets(payload, project):
    model_dir = project / "dosi"
    paths = under_dosi(project, SUFFIXES)
    explicit = os.environ.get("DOSI_MODEL")
    if explicit:
        paths.add((project / explicit).resolve())
    args = payload.get("tool_input") or payload.get("input") or {}
    file = args.get("file_path") or args.get("path")
    if file and Path(file).name in {"model.yaml", "model.yml", "model.json"}:
        paths.add((project / file).resolve())
    command = args.get("command") or payload.get("command") or ""
    # Explicit CLI model arguments and structured patch targets are supported.
    # Arbitrary shell programs remain outside the host's file-tool contract.
    try:
        words = shlex.split(command)
    except ValueError:
        words = []
    for index, word in enumerate(words):
        if word == "--model" and index + 1 < len(words):
            paths.add((project / words[index + 1]).resolve())
        elif word.startswith("--model="):
            paths.add((project / word.split("=", 1)[1]).resolve())
    for file in re.findall(r"^\*\*\* (?:Add|Update) File: (.+)$", command, re.M):
        path = (project / file).resolve()
        if path.is_relative_to(model_dir.resolve()):
            paths.add(path)
    selected = args.get("file_path") or args.get("path")
    if selected and (project / selected).parent.resolve() == hub(project):
        paths = {(project / selected).resolve()}
    return sorted(
        p for p in paths if p.is_relative_to(project) and p.is_file()
        and p.suffix.lower() in SUFFIXES and p.name not in PROTECTED
        and not p.name.startswith(".env")
    )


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


def signature(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    payload = json.load(sys.stdin)
    project = Path(payload.get("cwd") or os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()).resolve()
    after = "--after" in sys.argv
    cache_dir = state_dir()
    cache_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    cache_file = cache_dir / (state_key(project) + ".json")
    try:
        cache = json.loads(cache_file.read_text())
    except (OSError, ValueError):
        cache = {}
    problems = []
    changed = []
    env = {k: v for k, v in os.environ.items() if k not in {"DOSI_MODEL", "DOSI_ONTOLOGY", "DOSI_MAPPING"}}
    # Decisions (dosi/decisions/*.decision) read the model, so validate-on-edit.sh
    # checks them together with it; here their contents are only remembered,
    # so that a later call can tell whether it changed one.
    rules = under_dosi(project, {".decision"})
    for path in sorted(rules):
        current = signature(path)
        cached = cache.get(str(path))
        if not (isinstance(cached, dict) and cached.get("signature") == current):
            cache[str(path)] = {"signature": current, "version": "", "error": ""}
            if after:
                changed.append(str(path))
    if after:
        # Only the files under dosi/ that changed since they were last loaded,
        # so that a call which left the model alone is not told its errors. A
        # Hub snapshot counts only when the call names it.
        files = under_dosi(project, SUFFIXES)
        prefix = str((project / "dosi").resolve()) + os.sep
        for gone in [k for k in cache if k.startswith(prefix) and not Path(k).is_file()]:
            del cache[gone]
            changed.append(gone)
        paths = [p for p in targets(payload, project) if p in files or p.parent == hub(project)]
    else:
        paths = targets(payload, project)
    # Asked only when there is a file to load: a call in a project without a
    # model must not depend on dosi at all.
    version = subprocess.run([str(ROOT / "bin/dosi"), "--version"], cwd=project, capture_output=True,
                             text=True, timeout=10).stdout.strip() if paths else ""
    for path in paths:
        before = signature(path)
        cached = cache.get(str(path))
        if isinstance(cached, dict) and cached.get("signature") == before and cached.get("version") == version:
            if cached.get("error") and not after:
                problems.append(cached["error"])
            continue
        changed.append(str(path))
        for _ in range(3):
            proc = subprocess.run([str(ROOT / "bin/dosi"), "--model", str(path), "--format", "json", "validate"],
                                  cwd=project, env=env, capture_output=True, text=True, timeout=50)
            if proc.returncode == 3:
                return 0
            current = signature(path)
            if current == before:
                # Cache failures too so an invalid file remains editable. Its next
                # content change always triggers another native load.
                error = f"{path}: {proc.stderr or proc.stdout}" if proc.returncode else ""
                cache[str(path)] = {"signature": current, "version": version, "error": error}
                if error:
                    problems.append(error)
                break
            before = current
        else:
            print(f"{path} changed repeatedly during model loading; read it again.", file=sys.stderr)
            return 2
    with tempfile.NamedTemporaryFile(mode="w", dir=cache_dir, delete=False) as tmp:
        json.dump(cache, tmp)
    os.replace(tmp.name, cache_file)
    notice = upgrade_notice(project)
    if problems:
        found = "Model validation found errors; read the file to repair them:\n" + "\n".join(problems)
        if after:
            found += "\nIf you did not change them, the user or another program did: tell the user instead of changing them."
            print("\n".join(filter(None, [found, notice])), file=sys.stderr)
            return 2
        print(found)
    if notice:
        print("!" + notice if after else notice)
    if after:
        # validate-on-edit.sh reads these and checks the documents together;
        # an independent file is done once it has loaded on its own.
        for path in changed:
            if not independent(project, Path(path)):
                print(os.path.relpath(path, project))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
        print(f"Dosi model loading failed: {exc}. Retry before using model fields.", file=sys.stderr)
        sys.exit(2)
