import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
GUIDES = ("connect", "query", "modeling", "attribution", "ontology", "decision")


class Setup(unittest.TestCase):
    def test_failed_registration_restores_previous_release_and_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            data = home / "data/dosi"
            current = data / "current"
            for label in ("before", "after"):
                release = data / label
                for name in (*GUIDES, label):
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
            self.assertFalse(os.path.lexists(links / "dosi-after"))

    def test_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            env = {
                "PATH": os.environ["PATH"],
                "HOME": tmp,
                "XDG_DATA_HOME": str(home / "data"),
                "DOSI_SKILLS_DIR": str(home / "skills"),
            }
            for n in (*GUIDES, "other"):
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

    def test_retry_concurrent_install_and_offline_reuse(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            installer = home / "install.sh"
            data = home / ".local/share/dosi"
            release = data / "release"
            for name in GUIDES:
                skill = release / "skills" / f"dosi-{name}"
                skill.mkdir(parents=True)
                (skill / "SKILL.md").write_text(name)
            (release / "VERSION").write_text("1.0.0")
            for name in ("dosi", "dosi-server"):
                binary = release / name
                binary.write_text(f"#!/bin/sh\necho {name} 1.0.0\n")
                binary.chmod(0o755)
            installer.write_text("""set -eu
if [ -n "${FAIL:-}" ]; then echo "network unavailable"; exit 1; fi
echo "installer output"
echo installed >> "$HOME/installs"
test "$DOSI_REQUIRE_SKILLS" = 1
cd "$HOME/.local/share/dosi"
ln -s release current
ln -s current/skills skills
mkdir -p "$HOME/.local/bin"
for n in dosi dosi-server; do ln -s "$PWD/current/$n" "$HOME/.local/bin/$n"; done
""")
            env = dict(HOME=tmp, PATH=os.environ["PATH"], DOSI_INSTALLER=str(installer))
            cmd = ROOT / "bin/dosi-setup"
            first = subprocess.run(
                [ROOT / "bin/dosi-mcp", "codex", "--mcp-static-catalog"],
                env=dict(env, FAIL="1"),
                capture_output=True,
            )
            self.assertNotEqual(first.returncode, 0)
            self.assertIn(b"network unavailable", first.stderr)
            self.assertFalse(first.stdout)
            self.assertFalse((home / ".agents/skills").exists())
            jobs = [
                subprocess.Popen(
                    [cmd, host, "install"],
                    env=env,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                )
                for host in ("codex", "claude", "dsh", "codex")
            ]
            for job in jobs:
                out, err = job.communicate(timeout=20)
                self.assertEqual(job.returncode, 0, err)
                self.assertEqual(json.loads(out)["version"], "1.0.0")
            self.assertEqual((home / "installs").read_text(), "installed\n")
            installer.unlink()
            dest = home / ".agents/skills/dosi-query"
            dest.unlink()
            subprocess.run(
                [cmd, "codex", "install"], env=env, check=True, capture_output=True
            )
            for folder in (home / ".agents/skills", home / ".claude/skills"):
                self.assertEqual(len(list(folder.glob("dosi-*/SKILL.md"))), 6)
                self.assertTrue(
                    (folder / "dosi-query").samefile(release / "skills/dosi-query")
                )
            (release / "skills/dosi-ontology/SKILL.md").unlink()
            result = subprocess.run(
                [cmd, "dsh", "install"], env=env, capture_output=True
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(b"Missing dosi-ontology", result.stderr)

    def test_activation_preserves_existing_programs(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            installer = home / "install.sh"
            installer.write_text('touch "$HOME/unexpected"\n')
            env = dict(HOME=tmp, PATH=os.environ["PATH"], DOSI_INSTALLER=str(installer))
            folder = home / ".local/bin"
            folder.mkdir(parents=True)
            for name in ("dosi", "dosi-server"):
                path = folder / name
                path.write_text(f"#!/bin/sh\necho {name} 0.0.1\n")
                path.chmod(0o755)
            result = subprocess.run(
                [ROOT / "bin/dosi-mcp", "claude"], env=env, capture_output=True
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(b"upgrade", result.stderr)
            self.assertFalse(result.stdout)
            self.assertFalse((home / "unexpected").exists())
