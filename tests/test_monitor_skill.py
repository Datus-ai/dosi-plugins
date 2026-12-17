import json
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "skills/datus-monitor"


class MonitorWorkflows(unittest.TestCase):
    def test_host_discovery_and_reference(self):
        for host in (".claude-plugin", ".codex-plugin"):
            plugin = json.loads((ROOT / host / "plugin.json").read_text())
            self.assertEqual(plugin.get("skills", "./skills").rstrip("/"), "./skills")
        self.assertIn("skills", json.loads((ROOT / "package.json").read_text())["files"])
        entry = (SKILL / "SKILL.md").read_text()
        self.assertEqual(entry.splitlines()[1], "name: " + SKILL.name)
        self.assertIn("(references/monitor-metrics.md)", entry)
        self.assertTrue((SKILL / "references/monitor-metrics.md").is_file())

    def test_preview_for_daily_drop(self):
        workflows = (SKILL / "references/monitor-metrics.md").read_text()
        request = json.loads(workflows.split("```json\n")[1].split("```")[0])
        self.assertEqual(set(request), {"action", "metricUid", "config"})
        self.assertEqual(request["action"], "create")
        config = request["config"]
        self.assertEqual((config["scheduleCron"], config["timezone"]), ("0 9 * * *", "Asia/Shanghai"))
        self.assertEqual(config["rules"][0]["maxDrop"], 0.2)
        self.assertEqual(config["channelRefs"], [])
        self.assertEqual(config["filters"], [])
        self.assertNotIn("target", config)
        self.assertNotIn("where", config)
