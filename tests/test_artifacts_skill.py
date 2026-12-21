import json
from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "skills/datus-artifacts"


def examples(name):
    text = (SKILL / "references" / (name + ".md")).read_text()
    return [json.loads(raw) for raw in re.findall(r"```json\n(.*?)\n```", text, re.S)]


class PublishedArtifacts(unittest.TestCase):
    def test_host_discovery_and_references(self):
        for host in (".claude-plugin", ".codex-plugin"):
            plugin = json.loads((ROOT / host / "plugin.json").read_text())
            self.assertEqual(plugin.get("skills", "./skills").rstrip("/"), "./skills")
        self.assertIn("skills", json.loads((ROOT / "package.json").read_text())["files"])
        entry = (SKILL / "SKILL.md").read_text()
        self.assertEqual(entry.splitlines()[1], "name: datus-artifacts")
        for name in ("discover-artifacts", "ask-subagent", "run-decision"):
            self.assertIn(f"(references/{name}.md)", entry)
            self.assertTrue(examples(name))

    def test_poll_and_follow_up_have_distinct_inputs(self):
        _, selected = examples("discover-artifacts")
        first, poll, follow = examples("ask-subagent")
        self.assertEqual(set(poll), {"runId"})
        self.assertNotIn("sessionId", first)
        self.assertTrue(follow["sessionId"])
        self.assertEqual(first["subagentId"], selected["objectId"])
        for key in ("subagentId", "publicationVersion"):
            self.assertEqual(first[key], follow[key])
        self.assertNotEqual(first["idempotencyKey"], follow["idempotencyKey"])

    def test_decision_keeps_schema_version(self):
        schema, evaluation = examples("run-decision")
        self.assertEqual(set(schema), {"decisionId", "publicationVersion"})
        self.assertEqual(schema, {key: evaluation[key] for key in schema})
        self.assertEqual(evaluation["as_of"], "2026-11-30")
        self.assertEqual(evaluation["keys"], {"customer_id": ["C101", "C102"]})
