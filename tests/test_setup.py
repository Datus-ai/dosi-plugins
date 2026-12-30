import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class Setup(unittest.TestCase):
    def test_failed_registration_restores_previous_release_and_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            data = home / "data/dosi"
            current = data / "current"
            for label in ("before", "after"):
                release = data / label
                for name in (
                    ("connect", "query") if label == "before" else ("connect", "added")
                ):
                    skill = release / "skills" / ("dosi-" + name)
                    skill.mkdir(parents=True)
                    (skill / "SKILL.md").write_text(label)
                for binary in ("dosi", "dosi-server"):
                    path = release / binary
                    path.write_text(f"#!/bin/sh\necho {binary} 1.0.0\n")
                    path.chmod(0o755)
                (release / "VERSION").write_text("1.0.0")
            current.symlink_to(data / "before")
            (data / "skills").symlink_to(current / "skills")
            installer = home / "switch.sh"
            installer.write_text(
                'cd "$XDG_DATA_HOME/dosi" && unlink current && ln -s "$PWD/after" current\n'
            )
            env = dict(
                HOME=tmp,
                PATH=os.environ["PATH"],
                XDG_DATA_HOME=str(home / "data"),
                DOSI_INSTALL_DIR=str(current),
                DOSI_INSTALLER=str(installer),
            )
            cmd = [ROOT / "bin/dosi-setup", "codex"]
            subprocess.run([*cmd, "register"], env=env, check=True, capture_output=True)
            links = home / ".agents/skills"
            before = (data / "codex-links.json").read_bytes()
            # Fail at the last step, after stale and new entries have changed.
            (data / "codex-links.tmp").mkdir()
            result = subprocess.run([*cmd, "upgrade"], env=env, capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(current.resolve(), (data / "before").resolve())
            self.assertEqual((data / "codex-links.json").read_bytes(), before)
            self.assertEqual((links / "dosi-query/SKILL.md").read_text(), "before")
            self.assertFalse(os.path.lexists(links / "dosi-added"))

    def test_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            env = {
                **os.environ,
                "HOME": tmp,
                "XDG_DATA_HOME": str(home / "data"),
                "DOSI_SKILLS_DIR": str(home / "skills"),
            }
            for n in ("connect", "query", "other"):
                d = home / "skills" / ("dosi-" + n)
                d.mkdir(parents=True)
                (d / "SKILL.md").write_text(n)
            fake = home / "bin"
            fake.mkdir()
            for name in ("dosi", "dosi-server"):
                cmd = fake / name
                cmd.write_text(f"#!/bin/sh\necho {name} 1.0.0\n")
                cmd.chmod(0o755)
            env["DOSI_DEV_BIN_DIR"] = str(fake)

            def run(host, action):
                return json.loads(
                    subprocess.check_output(
                        [ROOT / "bin/dosi-setup", host, action], env=env
                    )
                )

            dest = home / ".agents/skills"
            dest.mkdir(parents=True)
            own = dest / "dosi-query"
            own.write_text("mine")
            for _ in range(2):
                self.assertEqual(run("codex", "register")["preserved"], [str(own)])
            run("claude", "register")
            changed = dest / "dosi-other"
            changed.unlink()
            changed.symlink_to(own)
            run("codex", "remove")
            self.assertEqual(own.read_text(), "mine")
            self.assertEqual(changed.read_text(), "mine")
            self.assertFalse(os.path.lexists(dest / "dosi-connect"))
            self.assertTrue((home / ".claude/skills/dosi-connect/SKILL.md").is_file())
            self.assertFalse((home / ".datus").exists())
