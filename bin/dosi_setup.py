"""Register release directories with one host. Installation belongs to Dosi."""

import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.getenv("XDG_DATA_HOME") or Path.home() / ".local/share") / "dosi"
BIN = Path(
    os.getenv("DOSI_DEV_BIN_DIR")
    or os.getenv("DOSI_INSTALL_DIR")
    or Path.home() / ".local/bin"
)
SKILLS = Path(os.getenv("DOSI_SKILLS_DIR") or DATA / "skills")
HOSTS = {
    "claude": Path(os.getenv("CLAUDE_CONFIG_DIR") or Path.home() / ".claude"),
    "codex": Path.home() / ".agents",
}
GUIDES = ("connect", "modeling", "query", "attribution", "ontology", "decision")


def version(text):
    found = re.search(r"\b(\d+)\.(\d+)\.(\d+)", text)
    if not found:
        raise ValueError("Cannot read Dosi version")
    return tuple(map(int, found.groups()))


def check():
    minimum = version((ROOT / "DOSI_MIN_VERSION").read_text())
    versions = []
    for name in ("dosi", "dosi-server"):
        result = subprocess.check_output(
            [BIN / name, "--version"], text=True, stdin=subprocess.DEVNULL, timeout=60
        )
        versions.append(result.split()[-1])
    if versions[0] != versions[1] or version(versions[0]) < minimum:
        raise ValueError("Dosi installation needs an upgrade")
    for guide in GUIDES:
        if not (SKILLS / f"dosi-{guide}/SKILL.md").is_file():
            raise ValueError(
                f"Missing dosi-{guide}. Check the installed Dosi distribution."
            )
    if not os.getenv("DOSI_DEV_BIN_DIR"):
        release = (BIN / "dosi-server").resolve().parent
        if (
            BIN / "dosi"
        ).resolve().parent != release or SKILLS.resolve().parent != release:
            raise ValueError("Programs and guides are from different releases")
        if (release / "VERSION").read_text().strip() != versions[0]:
            raise ValueError("Version mismatch")
    return versions[0]


def link(target, path):
    temp = path.with_name(f".{path.name}-{os.getpid()}")
    temp.symlink_to(target)
    try:
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def sync(host, remove=False):
    if host == "dsh":
        return []
    folder = HOSTS[host] / "skills"
    folder.mkdir(parents=True, exist_ok=True)
    record = DATA / f"{host}-links.json"
    old = json.loads(record.read_text()) if record.exists() else {}
    wanted = (
        {}
        if remove
        else {p.parent.name: str(p.parent) for p in SKILLS.glob("dosi-*/SKILL.md")}
    )
    managed = {}
    conflicts = []
    undo = []
    try:
        for name in sorted(set(old) | set(wanted)):
            if not re.fullmatch(r"dosi-[\w-]+", name):
                raise ValueError("Invalid skill registration")
            path = folder / name
            if os.path.lexists(path):
                if not path.is_symlink() or os.readlink(path) != old.get(name):
                    if name in wanted:
                        conflicts.append(str(path))
                    continue
                if old[name] == wanted.get(name):
                    managed[name] = old[name]
                    continue
                path.unlink()
                undo.append((path, old[name]))
            if name in wanted:
                path.symlink_to(wanted[name])
                managed[name] = wanted[name]
                undo.append((path, None))
        if managed != old:
            tmp = record.with_suffix(".tmp")
            tmp.write_text(json.dumps(managed))
            os.replace(tmp, record)
    except Exception:
        for path, target in reversed(undo):
            if target is None:
                path.unlink(missing_ok=True)
            else:
                path.symlink_to(target)
        raise
    return conflicts


def setup(host, action):
    DATA.mkdir(parents=True, exist_ok=True)
    with (DATA / ".registration.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if action == "remove":
            sync(host, True)
            return {"removed": host}
        active = DATA / "current"
        previous = os.readlink(active) if active.is_symlink() else None
        # Decide under the lock so concurrent host starts share one download.
        # Never overwrite existing programs or an explicit development setup on launch.
        install = action == "upgrade" or (
            action == "install"
            and not os.getenv("DOSI_DEV_BIN_DIR")
            and not os.getenv("DOSI_SKILLS_DIR")
            and not any(os.path.lexists(BIN / name) for name in ("dosi", "dosi-server"))
        )
        if install:
            if os.getenv("DOSI_DEV_BIN_DIR"):
                raise ValueError("Unset DOSI_DEV_BIN_DIR for a real installation")
            with tempfile.TemporaryDirectory() as tmp:
                sh = os.getenv("DOSI_INSTALLER")
                if not sh:
                    sh = str(Path(tmp) / "install.sh")
                    subprocess.run(
                        [
                            "curl",
                            "-fsSL",
                            "--max-time",
                            "30",
                            "https://dosi.datus.ai/install.sh",
                            "-o",
                            sh,
                        ],
                        check=True,
                    )
                subprocess.run(
                    ["sh", sh],
                    env={**os.environ, "DOSI_REQUIRE_SKILLS": "1", "DOSI_AGENT": host},
                    check=True,
                    stdin=subprocess.DEVNULL,
                    stdout=sys.stderr,
                )
        try:
            installed = check()
            conflicts = sync(host)
        except Exception:
            if install and previous and active.is_symlink():
                link(previous, active)
            raise
        return {
            "version": installed,
            "skills": str(SKILLS),
            "preserved": conflicts,
            "reconnect": True,
        }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host", choices=[*HOSTS, "dsh"])
    parser.add_argument("action", choices=["install", "register", "upgrade", "remove"])
    args = parser.parse_args()
    try:
        print(json.dumps(setup(args.host, args.action)))
    except (ValueError, OSError, subprocess.SubprocessError) as e:
        sys.exit(str(e))
