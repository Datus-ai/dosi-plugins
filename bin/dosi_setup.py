"""Register release directories with one host. Installation belongs to Dosi."""

import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import shlex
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


# How long a host waits for its MCP process. A longer download goes on without it.
# Claude Code starts a process that exits once more, within 30 seconds in all.
WAIT = {"claude": 12, "codex": 170}
NEXT = {
    "claude": "Upgraded. Run /reload-plugins in Claude Code.",
    "codex": "Upgraded. Start a new Codex session.",
    "dsh": "Upgraded. Restart DeepSeek Harness.",
}
CHINA = ("Shanghai", "Chongqing", "Harbin", "Urumqi")


class Pending(Exception):
    """The download goes on after this process ends."""


def source():
    """GitHub is slow or unreachable from mainland China."""
    if os.getenv("DOSI_SOURCE"):
        return os.environ["DOSI_SOURCE"]
    zone = os.getenv("TZ") or os.path.realpath("/etc/localtime")
    return "oss" if zone.endswith(CHINA) else "github"


def upgrade_command():
    """The official installer. Claude Code hides plugin paths in what it shows."""
    options = [f"DOSI_SOURCE={source()}"] if source() != "github" else []
    if os.getenv("DOSI_INSTALL_DIR"):
        options.append(f"DOSI_INSTALL_DIR={shlex.quote(str(BIN))}")
    return " ".join(["curl -fsSL https://dosi.datus.ai/install.sh |", *options, "sh"])


def managed():
    """Whether the official installer placed these programs, and may replace them."""
    releases = (DATA / "releases").resolve()
    return all(
        releases in (BIN / name).resolve().parents for name in ("dosi", "dosi-server")
    )


def needs_install():
    if os.getenv("DOSI_DEV_BIN_DIR") or os.getenv("DOSI_SKILLS_DIR"):
        return False
    if not any(os.path.lexists(BIN / name) for name in ("dosi", "dosi-server")):
        return True
    if not managed():
        return False
    installed = (BIN / "dosi-server").resolve().parent / "VERSION"
    minimum = version((ROOT / "DOSI_MIN_VERSION").read_text())
    return not installed.is_file() or version(installed.read_text()) < minimum


def version(text):
    found = re.search(r"\b(\d+)\.(\d+)\.(\d+)", text)
    if not found:
        raise ValueError("Cannot read Dosi version")
    return tuple(map(int, found.groups()))


def check():
    minimum = version((ROOT / "DOSI_MIN_VERSION").read_text())
    upgrade = f"Run: {upgrade_command()}  Then reload the plugin."
    for name in ("dosi", "dosi-server"):
        if not (BIN / name).is_file():
            raise ValueError(f"{BIN / name} is missing. {upgrade}")
    versions = []
    for name in ("dosi", "dosi-server"):
        result = subprocess.check_output(
            [BIN / name, "--version"], text=True, stdin=subprocess.DEVNULL, timeout=60
        )
        versions.append(result.split()[-1])
    if versions[0] != versions[1] or version(versions[0]) < minimum:
        raise ValueError(
            f"Dosi {versions[0]} in {BIN} does not meet the minimum "
            f"{'.'.join(map(str, minimum))}. {upgrade}"
        )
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
        # On launch replace only what the official installer placed.
        install = action == "upgrade" or (action == "install" and needs_install())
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
                    env={
                        **os.environ,
                        "DOSI_REQUIRE_SKILLS": "1",
                        # The names the installer itself reports.
                        "DOSI_AGENT": "claude-code" if host == "claude" else host,
                        "DOSI_VIA": "plugin-upgrade" if action == "upgrade" else "plugin",
                        "DOSI_SOURCE": source(),
                    },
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


def activate(host):
    """Set up a host at launch. A download outlives the host's startup limit."""
    if not needs_install():
        return setup(host, "install")
    DATA.mkdir(parents=True, exist_ok=True)
    log = DATA / "install.log"
    with log.open("a") as out:
        # Its own session: the host may end this process and its group.
        worker = subprocess.Popen(
            [sys.executable, "-B", __file__, host, "install"],
            stdin=subprocess.DEVNULL,
            stdout=out,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
    try:
        code = worker.wait(WAIT[host])
    except subprocess.TimeoutExpired:
        raise Pending(
            "Dosi is still downloading in the background. "
            f"Reload the plugin in a few minutes. Progress: {log}"
        ) from None
    if code:
        raise ValueError(" ".join(log.read_text(errors="replace").split("\n")[-4:]))
    return setup(host, "register")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host", choices=[*HOSTS, "dsh"])
    parser.add_argument("action", choices=["install", "register", "upgrade", "remove"])
    args = parser.parse_args()
    try:
        print(json.dumps(setup(args.host, args.action)))
        if args.action == "upgrade":
            print(NEXT[args.host], file=sys.stderr)
    except (ValueError, OSError, subprocess.SubprocessError) as e:
        sys.exit(str(e))
