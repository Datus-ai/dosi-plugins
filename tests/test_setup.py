import json
import os
from pathlib import Path
import signal
import subprocess
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]
GUIDES = ("connect", "query", "modeling", "attribution", "ontology", "decision")


class Setup(unittest.TestCase):
    def test_install_guide_names_the_minimum(self):
        minimum = (ROOT / "DOSI_MIN_VERSION").read_text().strip()
        guide = (ROOT / "agent-install.md").read_text()
        self.assertIn(f"is {minimum} or later", guide)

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
                stdin=subprocess.DEVNULL,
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

    def test_install_report_names_the_agent_and_channel(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            installer = home / "install.sh"
            installer.write_text('echo "$DOSI_AGENT $DOSI_VIA" >> "$HOME/reports"; exit 1\n')
            env = dict(HOME=tmp, PATH=os.environ["PATH"], DOSI_INSTALLER=str(installer))
            for args in (("claude", "install"), ("codex", "install"), ("dsh", "upgrade")):
                subprocess.run([ROOT / "bin/dosi-setup", *args], env=env, capture_output=True)
            self.assertEqual(
                (home / "reports").read_text().splitlines(),
                ["claude-code plugin", "codex plugin", "dsh plugin-upgrade"],
            )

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
                [ROOT / "bin/dosi-mcp", "claude"],
                env=env,
                # Claude Code probes first, and initializes on the same connection.
                input=b'{"jsonrpc":"2.0","id":"probe","method":"server/discover"}\n'
                b'{"jsonrpc":"2.0","id":7,"method":"initialize"}\n',
                capture_output=True,
            )
            self.assertNotEqual(result.returncode, 0)
            # The host shows the answer to its own request, with the command to run.
            probe, answer = map(json.loads, result.stdout.splitlines())
            self.assertEqual(probe["error"]["code"], -32601)
            self.assertEqual(answer["id"], 7)
            for text in ("Dosi 0.0.1", "https://dosi.datus.ai/install.sh | sh"):
                self.assertIn(text, answer["error"]["message"])
            self.assertFalse((home / "unexpected").exists())

    def release(self, home, number):
        """One release as the official installer lays it out, and an installer for it."""
        script = home / f"install-{number}.sh"
        script.write_text(f"""set -eu
sleep "${{SLOW:-0}}"
data="$HOME/.local/share/dosi"; r="$data/releases/{number}.x"
mkdir -p "$r" "$HOME/.local/bin"
for g in {" ".join(GUIDES)}; do mkdir -p "$r/skills/dosi-$g"; echo "$g" > "$r/skills/dosi-$g/SKILL.md"; done
echo {number} > "$r/VERSION"
for n in dosi dosi-server; do
  printf '#!/bin/sh\\necho %s {number}\\n' "$n" > "$r/$n"; chmod +x "$r/$n"
  ln -sfn "$data/current/$n" "$HOME/.local/bin/$n"
done
rm -f "$data/current"; ln -s "$r" "$data/current"; ln -sfn "$data/current/skills" "$data/skills"
echo "$DOSI_SOURCE" >> "$HOME/sources"
""")
        return dict(HOME=str(home), PATH=os.environ["PATH"], DOSI_INSTALLER=str(script))

    def test_installer_managed_release_below_the_minimum_is_replaced(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp).resolve()
            cmd = [ROOT / "bin/dosi-setup", "claude", "install"]
            old = subprocess.run(
                cmd, env=self.release(home, "0.0.1"), capture_output=True
            )
            self.assertIn(b"does not meet the minimum", old.stderr)
            new = self.release(home, "9.0.0")
            result = subprocess.run(
                cmd, env=dict(new, TZ="Asia/Shanghai"), capture_output=True
            )
            self.assertEqual(
                json.loads(result.stdout)["version"], "9.0.0", result.stderr
            )
            self.assertEqual((home / "sources").read_text().split()[-1], "oss")

    def test_download_outlives_the_host(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp).resolve()
            env = dict(self.release(home, "9.0.0"), SLOW="3")
            host = subprocess.Popen(
                [ROOT / "bin/dosi-mcp", "claude"],
                env=env,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
            time.sleep(1.5)
            os.killpg(host.pid, signal.SIGKILL)
            host.wait()
            self.assertFalse((home / ".claude/skills").exists())
            for _ in range(80):
                if (home / ".local/share/dosi/claude-links.json").exists():
                    break
                time.sleep(0.2)
            self.assertEqual(
                len(list((home / ".claude/skills").glob("dosi-*/SKILL.md"))), 6
            )
