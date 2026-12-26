"""Loading and checking model files with the real CLI; run with DOSI_DEV_BIN_DIR set."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
HISTORICAL = """version: 0.2.0.dev0
semantic_model:
  - name: shop
    datasets:
      - name: orders
        source: orders
        fields:
          - name: amount
            expression: {dialects: [{dialect: ANSI_SQL, expression: amount}]}
    metrics:
      - name: revenue
        expression: {dialects: [{dialect: ANSI_SQL, expression: 'SUM(orders.amount)'}]}
"""


@unittest.skipUnless(os.environ.get("DOSI_DEV_BIN_DIR"), "requires a locally built Dosi CLI")
class ModelLoadingTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.project = Path(self.directory.name)
        self.model = self.project / "dosi" / "sales.yaml"
        self.model.parent.mkdir()
        self.model.write_text(HISTORICAL)
        self.env = {
            **os.environ, "CLAUDE_PROJECT_DIR": str(self.project),
            "DOSI_MODEL_STATE_DIR": str(self.project / "cache"),
            "DOSI_PLUGIN_DATA": str(self.project / "plugin-data"),
            "DOSI_SECRETS_FILE": str(self.project / "absent-secrets"),
        }
        for key in ("DOSI_MODEL", "DOSI_MAPPING", "DOSI_ONTOLOGY", "DOSI_SECRETS_ENV"):
            self.env.pop(key, None)

    def hook(self, tool="Bash", after=False):
        return subprocess.run(
            ["python3", str(ROOT / "hooks/model-state.py"), *(["--after"] if after else [])],
            input=json.dumps({"tool_name": tool, "tool_input": {"file_path": str(self.model)}, "cwd": str(self.project)}
                             if after else {"cwd": str(self.project)}),
            cwd=self.project, env=self.env, text=True, capture_output=True, timeout=60,
        )

    def assertRewrittenInPlace(self):
        """A 0.2 file is rewritten as 0.3 where it is, and dosi leaves no backup beside it."""
        text = self.model.read_text()
        self.assertIn("version: 0.3.0.dev0\n", text)
        self.assertIn("\nname: shop\n", text)
        self.assertNotIn("semantic_model:", text)
        self.assertEqual(sorted(path.name for path in self.model.parent.iterdir()), [self.model.name])

    def test_session_start_normalizes_every_file_and_reuses_signatures(self):
        result = self.hook()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertRewrittenInPlace()
        snapshot = self.model.read_bytes(), self.model.stat().st_mtime_ns
        result = self.hook()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.model.read_bytes(), self.model.stat().st_mtime_ns), snapshot)

    def test_explicit_model_does_not_load_unrelated_default_companions(self):
        self.env["DOSI_ONTOLOGY"] = str(self.model.parent / "ontology.yaml")
        (self.model.parent / "ontology.yaml").write_text("not-a-document: true\n")
        result = subprocess.run(
            [str(ROOT / "bin/dosi"), "--model", str(self.model), "validate"],
            cwd=self.project, env=self.env, text=True, capture_output=True, timeout=60,
        )
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertIn("\nname: shop\n", self.model.read_text())

    def test_unselected_hub_files_keep_their_source_bytes(self):
        hub = self.model.parent / "models"
        hub.mkdir()
        other = hub / "other.yml"
        other.write_text(HISTORICAL)
        self.assertEqual(self.hook().returncode, 0)
        self.assertEqual(other.read_text(), HISTORICAL)
        self.model = other
        self.assertEqual(self.hook("Edit", after=True).returncode, 0)
        self.assertRewrittenInPlace()

    def test_first_write_continues_and_post_edit_loading_preserves_changes(self):
        edited = HISTORICAL.replace("name: revenue", "name: gross_revenue")
        result = self.hook()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertRewrittenInPlace()
        self.model.write_text(edited)
        result = self.hook("Write", after=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertRewrittenInPlace()
        self.assertIn("name: gross_revenue", self.model.read_text())

    def test_external_historical_replacement_triggers_a_new_load(self):
        self.assertEqual(self.hook().returncode, 0)
        self.model.write_text(HISTORICAL.replace("name: revenue", "name: gross_revenue"))
        self.assertEqual(self.hook().returncode, 0)
        self.assertRewrittenInPlace()
        self.assertIn("name: gross_revenue", self.model.read_text())

    def test_cached_validation_error_remains_visible_and_repairable(self):
        broken = HISTORICAL.replace("SUM(orders.amount)", "SUM(orders.missing)")
        self.model.write_text(broken)
        for _ in range(2):
            result = self.hook()
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("missing", result.stdout)
        # A call that left the file alone is not blamed for its errors.
        result = self.hook("Bash", after=True)
        self.assertEqual((result.returncode, result.stdout), (0, ""), result.stderr)
        self.model.write_text(broken.replace("name: revenue", "name: gross_revenue"))
        result = self.hook("Bash", after=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn("missing", result.stderr)

    def test_after_a_call_only_changed_files_under_dosi_are_loaded(self):
        self.assertEqual(self.hook().returncode, 0)
        (self.project / "dosi" / "build").mkdir()
        (self.project / "dosi" / "build" / "lineage.json").write_text('{"not": "a model"}')
        (self.project / "other.yaml").write_text("not: [a model\n")
        result = self.hook("Bash", after=True)
        self.assertEqual((result.returncode, result.stdout), (0, ""), result.stderr)
        extra = self.project / "dosi" / "extra.json"
        extra.write_text('{"version": "0.2.0.dev0", "name": "x", "datasets": [{"name": "a", "metrics": []}]}')
        result = self.hook("Bash", after=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn("extra.json", result.stderr)
        extra.unlink()
        result = self.hook("Bash", after=True)
        self.assertEqual((result.returncode, result.stdout.split()), (0, [str(Path("dosi") / "extra.json")]), result.stderr)

    def test_after_a_call_hub_files_are_loaded_only_when_named(self):
        self.assertEqual(self.hook().returncode, 0)
        default = self.model
        hub = self.model.parent / "models"
        hub.mkdir()
        pulled = hub / "pulled.yml"
        pulled.write_text(HISTORICAL)
        # A transfer script wrote it: its bytes must keep matching the lock.
        result = self.hook("Bash", after=True)
        self.assertEqual((result.returncode, result.stdout), (0, ""), result.stderr)
        self.assertEqual(pulled.read_text(), HISTORICAL)
        # An edit that names it loads it, and it alone.
        self.model = pulled
        result = self.hook("Edit", after=True)
        self.assertEqual((result.returncode, result.stdout), (0, ""), result.stderr)
        self.assertRewrittenInPlace()
        pulled.write_text(HISTORICAL.replace("SUM(orders.amount)", "SUM(orders.missing)"))
        result = self.hook("Edit", after=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn("pulled.yml", result.stderr)
        pulled.unlink()
        self.model = default
        result = self.hook("Bash", after=True)
        self.assertEqual((result.returncode, result.stdout), (0, ""), result.stderr)

    def test_a_changed_decision_is_listed_not_loaded(self):
        self.assertEqual(self.hook().returncode, 0)
        rule = self.project / "dosi" / "decisions" / "churn.decision"
        rule.parent.mkdir()
        rule.write_text("validate-on-edit.sh checks decisions with the model\n")
        result = self.hook("Bash", after=True)
        expected = [str(Path("dosi") / "decisions" / "churn.decision")]
        self.assertEqual((result.returncode, result.stdout.split()), (0, expected), result.stderr)
        result = self.hook("Bash", after=True)
        self.assertEqual((result.returncode, result.stdout), (0, ""), result.stderr)

    def test_readonly_historical_dry_run_preserves_source_and_directory(self):
        self.model.chmod(0o444)
        before = self.model.read_bytes(), self.model.stat().st_mtime_ns
        files = sorted(path.name for path in self.model.parent.iterdir())
        result = subprocess.run(
            [str(ROOT / "bin/dosi-fill-derived"), "--model", str(self.model), "--dry-run"],
            cwd=self.project, env=self.env, text=True, capture_output=True, timeout=60,
        )
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertTrue(json.loads(result.stdout)["dry_run"])
        self.assertEqual((self.model.read_bytes(), self.model.stat().st_mtime_ns), before)
        self.assertEqual(sorted(path.name for path in self.model.parent.iterdir()), files)


if __name__ == "__main__":
    unittest.main()
