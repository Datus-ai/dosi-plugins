"""What this plugin tells an agent leaves dosi's own language to dosi.

dosi ships the text of its tools and the guides of `dosi skill show`, and this
plugin sends the agent there. A copy here would be wrong with the next dosi.
With DOSI_DEV_BIN_DIR set, what is named here is also compared with that dosi.
"""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
BIN = os.environ.get("DOSI_DEV_BIN_DIR")
OURS = ["dosi-query", "dosi-attribution", "dosi-modeling", "dosi-ontology", "dosi-decision"]
FORMER_TOOLS = ["describe_metric", "describe_dataset", "list_dimensions", "run_query", "compile_sql", "explain_query",
                "explain_select", "validate_model", "list_connections", "get_capabilities"]
FORMER = [
    *(rf"\b{name}\b" for name in FORMER_TOOLS),
    # Ordinary words: only where they are written as a tool.
    r"`(select|describe|paths)`", r"mcp__plugin_dosi_dosi__(select|describe|paths)\b",
    r"dosi-reconcile", r"dosi-fill-derived", r"dosi-model\b(?!-)",
    # Declarations of the model format.
    r'"derive"', r'"window"', r"\bsemi_additive\b", r"\bfill_nulls_with\b", r"nonportable_extensions", r"\bderive_\w+",
    # Parameters of its queries.
    r"\bwhere_sql\b", r"\bcontext_filter\b", r"\btime_ranges?\b", r"\brow_limit\b",
]


def texts(*folders):
    for folder in folders:
        for path in sorted((ROOT / folder).rglob("*")):
            if path.is_file() and path.suffix in {".md", ".sh", ".py", ".json", ".ts", ".tsx", ".mjs", ".yaml", ".yml", ""}:
                yield path, path.read_text()


class AgentText(unittest.TestCase):
    def test_nothing_of_dosis_language_is_repeated(self):
        # A monitor rule of Datus Studio has a "window" too, of its own.
        found = [f"{path.relative_to(ROOT)}: {match[0]}" for path, text in texts("skills", "agents", "hooks", "bin")
                 for pattern in FORMER for match in re.finditer(pattern, text)
                 if not (path.name == "monitor-metrics.md" and match[0] == '"window"')]
        self.assertEqual(found, [])

    def test_the_folders_of_a_project_are_written_in_one_place(self):
        found = [str(path.relative_to(ROOT)) for path, text in texts("hooks", "bin", "dsh", "skills")
                 if path.suffix not in {".md", ".json"} and "subject/" in text]
        self.assertEqual(found, ["hooks/lib.sh"])

    def test_each_skill_begins_with_dosis_own(self):
        for name in OURS:
            body = (ROOT / "skills" / name / "SKILL.md").read_text().split("\n---\n", 1)[1]
            first = next(line for line in body.splitlines() if line and not line.startswith("#"))
            self.assertIn(f"`dosi skill show {name}`", first)

    def test_no_skill_lets_a_dosi_command_through(self):
        # hooks/allow-dosi.sh decides on each; an allowed-tools entry would let through what it leaves to the user.
        for path, text in texts("skills"):
            if path.name == "SKILL.md":
                self.assertNotRegex(text.split("\n---\n", 1)[0], r"Bash\((dosi|\*)", path)

    def test_the_search_for_old_paths_prints_no_line_of_a_file(self):
        command = re.search(r"^\s*(grep -r.*)$", (ROOT / "skills/dosi-upgrade/SKILL.md").read_text(), re.M)[1]
        with tempfile.TemporaryDirectory() as project:
            for name in ("dosi-connections.yaml", ".env", ".env.local", ".dosi/run/a.json", "secrets.env", "jobs/daily.sh"):
                path = Path(project, name)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("run dosi/model.yaml secret\n")
            done = subprocess.run(["sh", "-c", command], cwd=project, capture_output=True, text=True)
        self.assertEqual(done.stdout, "./jobs/daily.sh\n", done.stderr)

    def test_links_between_the_files_lead_somewhere(self):
        for path, text in texts("skills"):
            if path.suffix == ".md":
                for link in re.findall(r"\]\(([\w./-]+/[\w.-]+|[\w-]+\.md)(?:#[^)]*)?\)", text):
                    self.assertTrue((path.parent / link).resolve().exists(), f"{path.relative_to(ROOT)}: {link}")

    @unittest.skipUnless(BIN, "needs a dosi")
    def test_the_guides_named_here_are_there(self):
        pages = {m for _, text in texts("skills", "agents") for m in re.findall(r"dosi\s+skill\s+show\s+([\w/-]+)", text)}
        self.assertLessEqual(set(OURS), pages)
        for page in pages:
            done = subprocess.run([f"{BIN}/dosi", "skill", "show", page], capture_output=True, text=True)
            self.assertEqual(done.returncode, 0, done.stderr)

    @unittest.skipUnless(BIN, "needs a dosi")
    def test_the_tools_let_through_are_those_that_only_read(self):
        block = re.search(r"tool#mcp__plugin_dosi_dosi__\}\" in\n(.*?)\) allow", (ROOT / "hooks/allow-dosi.sh").read_text(), re.S)[1]
        ask = [{"id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {},
                                                             "clientInfo": {"name": "test", "version": "0"}}},
               {"method": "notifications/initialized"}, {"id": 2, "method": "tools/list"}]
        with tempfile.TemporaryDirectory() as empty:
            env = {**{k: v for k, v in os.environ.items() if not k.startswith("DOSI_")}, "HOME": empty,
                   "DOSI_DEV_BIN_DIR": BIN, "DOSI_PLUGIN_DATA": empty, "CLAUDE_PROJECT_DIR": empty}
            server = subprocess.Popen([ROOT / "bin/dosi-mcp", "--mcp-static-catalog"], env=env, text=True,
                                      stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            for message in ask:
                server.stdin.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
            server.stdin.flush()
            tools = next(reply for reply in map(json.loads, server.stdout) if reply.get("id") == 2)["result"]["tools"]
            server.stdin.close()
            server.stdout.close()
            server.wait(timeout=20)
        self.assertEqual({t["name"] for t in tools if t["annotations"]["readOnlyHint"]}, set(re.findall(r"\w+", block)))
        self.assertEqual({t["name"] for t in tools if not t["annotations"]["readOnlyHint"]}, {"run_decision"})


if __name__ == "__main__":
    unittest.main()
