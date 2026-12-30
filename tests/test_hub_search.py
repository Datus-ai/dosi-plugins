import json
from pathlib import Path
import re
import unittest


SKILLS = Path(__file__).resolve().parents[1] / "skills"
HUB = SKILLS / "datus-semantichub"


class HubSearch(unittest.TestCase):
    def test_discovery_examples_use_distinct_inputs(self):
        guide = HUB / "references/explore-metrics.md"
        body = guide.read_text().split("## Find metrics for reuse\n", 1)[1].split("\n## ", 1)[0]
        query, draft, reference = [
            json.loads(raw) for raw in re.findall(r"```json\n(.*?)\n```", body, re.S)
        ]
        self.assertEqual(query["mode"], "relevance")
        self.assertTrue(query["q"])
        self.assertNotIn("similarTo", query)
        for example in (query, draft):
            self.assertEqual(example["limit"], 5)
            self.assertNotIn("modelPath", example)
            self.assertNotIn("datasourceId", example)
        for example in (draft, reference):
            self.assertNotIn("q", example)
            self.assertNotIn("mode", example)
        self.assertEqual(set(draft["similarTo"]), {"name", "description", "subjectPath"})
        folders = draft["similarTo"]["subjectPath"]
        self.assertEqual(folders, ["销售分析", "销售明细", "收入"])
        self.assertNotIn(draft["similarTo"]["name"], folders)
        self.assertEqual(set(reference["similarTo"]), {"metricPath"})

    def test_hub_owns_reuse_and_delegates_edits_to_dosi(self):
        self.assertIn("dosi-modeling", (HUB / "SKILL.md").read_text())
        self.assertEqual([p.name for p in SKILLS.glob("dosi-*")], ["dosi-setup"])
        for path in (
            HUB / "SKILL.md",
            HUB / "references/push-metrics.md",
        ):
            with self.subTest(path=path):
                link = re.search(r"\(([^)]+)#find-metrics-for-reuse\)", path.read_text())
                self.assertIsNotNone(link)
                self.assertEqual(
                    (path.parent / link[1]).resolve(), HUB / "references/explore-metrics.md"
                )
