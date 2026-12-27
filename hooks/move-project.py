#!/usr/bin/env python3
"""Copy a project's files from the folder an earlier version of this plugin kept
them in to the folders of hooks/lib.sh. `dosi-upgrade` runs it.

    move-project.py            what would be copied where; changes nothing
    move-project.py --move     copy it
        --to NAME              the data source of the models
        --to FILE=NAME         of one model file (repeatable)
        --add                  although the new folders have files already

The originals stay, and no file is overwritten. A model in an older format is
copied in the current one, except one the Semantic Hub lock names: its bytes
must stay, and the lock is told its new path. Prints a JSON report. Exit 0 when
that is all there is to say, 4 when the user has something to choose first
(JSON `code`).
"""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

HOOKS = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("model_state", HOOKS / "model-state.py")
model_state = importlib.util.module_from_spec(spec)
spec.loader.exec_module(model_state)
MODELS, ONTOLOGY, DECISIONS = model_state.MODELS, model_state.ONTOLOGY, model_state.DECISIONS
OLD = Path(model_state.LAYOUT["old"])
DOSI = str(HOOKS.parent / "bin/dosi")


def connections(project):
    """The names of the project's connections, and of the one its model ran on."""
    proc = subprocess.run([DOSI, "connection", "list", "--format", "json"], cwd=project,
                          env=model_state.plain_env(), capture_output=True, text=True, timeout=50)
    try:
        listed = json.loads(proc.stdout)
        names = [c["name"] for c in listed]
        default = [c["name"] for c in listed if c["default"]]
    except (ValueError, KeyError, TypeError):
        return [], None
    return names, (default or (names if len(names) == 1 else [None]))[0]


def name_of(text):
    """The model's own name, where it can be that of a file."""
    found = re.search(r"^name:\s*[\"']?([\w-]+)[\"']?\s*$", text, re.M)
    return found[1] if found else "model"


def plan(project, stage, chosen):
    """What goes where, with the new files written under `stage`."""
    old, tracked = project / OLD, model_state.tracked(project)
    names, default = connections(project)
    moves, undecided = [], []

    def put(source, target, data):
        path = stage / target
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        moves.append({"from": str(source.relative_to(project)), "to": str(target)})

    main = old / "model.yaml"
    model_at = None
    for path in [*([main] if main.is_file() else []), *sorted((old / "models").glob("*.y*ml"))]:
        name = str(path.relative_to(project))
        source = chosen.get(name) or chosen.get("") or (default if path == main or len(names) == 1 else None)
        if not source:
            undecided.append(name)
            continue
        if not re.fullmatch(r"\w[\w.-]*", source):
            raise ValueError(f"{source!r} cannot be the name of a folder")
        data, kept = path.read_bytes(), path in tracked
        if not kept:
            with tempfile.TemporaryDirectory() as tmp:
                copy = Path(tmp) / path.name
                copy.write_bytes(data)
                subprocess.run([DOSI, "validate", "--model", str(copy)], cwd=tmp, env=model_state.plain_env(),
                               capture_output=True, text=True, timeout=50)
                data = copy.read_bytes()
        file = path.name if path != main else name_of(data.decode()) + ".yml"
        put(path, MODELS / source / file, data)
        if kept:
            moves[-1]["tracked"] = True
        if path == main:
            model_at = MODELS / source / file
    for name in ("ontology.yaml", "mapping.yaml"):
        path = old / name
        # A mapping names the file of its model.
        if path.is_file() and (model_at or not main.is_file()):
            text = path.read_text()
            if name == "mapping.yaml" and model_at:
                text = re.sub(r"(\biri:\s*[\"']?)(?:\./)?model\.yaml\b",
                              lambda m: m[1] + os.path.relpath(model_at, ONTOLOGY), text)
            put(path, ONTOLOGY / name, text.encode())
    for rule in sorted((old / "decisions").glob("*.decision")):
        folder, text = DECISIONS / rule.stem, rule.read_text()
        put(rule, folder / "definition.decision", rule.read_bytes())
        for program in re.findall(r'\buse\s+python\s+"([\w.-]+)"', re.sub(r"#.*", "", text)):
            if (rule.parent / program).is_file():
                put(rule.parent / program, folder / program, (rule.parent / program).read_bytes())
        if (goal := rule.with_suffix(".check")).is_file():
            put(goal, folder / "goal.check", goal.read_bytes())
    taken = {move["from"] for move in moves} | set(undecided)
    left = [str(p.relative_to(project)) for p in sorted(old.rglob("*")) if p.is_file() and not p.name.startswith(".")]
    return {"moves": moves, "data_sources": names, "choose_data_source_for": undecided,
            "stays": [name for name in left if name not in taken]}


def write(project, stage, moves):
    """Every file or none: a target another program wrote meanwhile stops it."""
    written = []
    try:
        for move in moves:
            path = project / move["to"]
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as file:
                written.append(path)
                file.write((stage / move["to"]).read_bytes())
    except OSError:
        for path in written:
            path.unlink()
        raise
    tracked = {move["from"]: move["to"] for move in moves if move.get("tracked")}
    if tracked:
        sys.path.insert(0, str(HOOKS.parent / "skills/datus-semantichub/scripts"))
        from transfer import locked_models, safe, save
        os.chdir(project)
        with locked_models() as state:
            state["models"] = {tracked.get(name, name): entry for name, entry in state["models"].items()}
            save(safe(".datus/semantichub.lock", True), state)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--move", action="store_true")
    parser.add_argument("--add", action="store_true")
    parser.add_argument("--to", action="append", default=[])
    args = parser.parse_args()
    chosen = {file: name for file, _, name in (to.rpartition("=") for to in args.to)}
    project = model_state.project_dir()
    there = [p for p in model_state.documents(project) + model_state.decisions(project)]
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp).resolve()
        report = plan(project, stage, chosen)
        # What an earlier run copied is done.
        done = [move for move in report["moves"] if (project / move["to"]).is_file()
                and (project / move["to"]).read_bytes() == (stage / move["to"]).read_bytes()]
        moves = report["moves"] = [move for move in report["moves"] if move not in done]
        report["there_already"] = [str(p.relative_to(project)) for p in there]
        taken = [move["to"] for move in moves if (project / move["to"]).exists()]
        twice = {move["to"] for move in moves if [m["to"] for m in moves].count(move["to"]) > 1}
        for path in there:
            copy = stage / path.relative_to(project)
            copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, copy)
        # As they would be together. An error is no reason not to copy: the
        # originals stay, and it is mended in the new place.
        report["errors"] = [problem["text"] for problem in model_state.problems(stage) or []]
        code = None
        if not moves and not report["choose_data_source_for"]:
            code = "nothing_to_move"
        elif taken or twice:
            code, report["conflicts"] = "target_exists", sorted({*taken, *twice})
        elif report["choose_data_source_for"]:
            code = "choose_data_source"
        elif there and not args.add:
            code = "both_have_files"
        elif args.move:
            write(project, stage, moves)
        report["moved"] = args.move and code is None
    print(json.dumps({**({"code": code} if code else {}), **report}, ensure_ascii=False, indent=1))
    return 4 if code and code != "nothing_to_move" else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        print(json.dumps({"code": "move_failed", "message": str(exc)}, ensure_ascii=False))
        sys.exit(3)
