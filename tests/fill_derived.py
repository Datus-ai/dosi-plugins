"""dosi-fill-derived writes each expansion in its placeholder's shape.

The shape tests need nothing; the end-to-end ones run the real CLI and are
skipped without DOSI_DEV_BIN_DIR.
"""

from importlib.machinery import SourceFileLoader
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "bin" / "dosi-fill-derived"
_loader = SourceFileLoader("dosi_fill_derived", str(SCRIPT))
_spec = importlib.util.spec_from_loader(_loader.name, _loader)
fill_derived = importlib.util.module_from_spec(_spec)
_loader.exec_module(fill_derived)

EXPANSION = "CAST(SUM(orders.amount) AS DOUBLE) / COUNT(orders.order_id)"

MODEL = """version: 0.3.0.dev0
name: shop
datasets:
  - name: orders
    source: orders
    fields:
      - name: order_id
        expression: {sql: order_id}
      - name: amount
        expression: {sql: amount}
metrics:
  - name: revenue
    expression: {sql: "SUM(orders.amount)"}
  - name: order_count
    expression: {sql: "COUNT(orders.order_id)"}
  - name: aov
    expression: %s
    nonportable_extensions: [{vendor_name: DATUS, data: {v: "1.14", derive: {type: compose, expr: "revenue / order_count"}}}]
  - name: aov_pct
    expression:
      sql: COUNT(orders.order_id)
    nonportable_extensions: [{vendor_name: DATUS, data: {v: "1.14", derive: {type: compose, expr: "aov * 100"}}}]
"""


class ShapeTests(unittest.TestCase):
    def shape(self, old):
        return fill_derived.expression_for(old, EXPANSION)

    def test_sql_placeholder_is_written_as_sql(self):
        self.assertEqual(self.shape(' {sql: "COUNT(orders.order_id)"}'), '{sql: "%s"}' % EXPANSION)
        self.assertEqual(self.shape("\n      sql: COUNT(orders.order_id)"), '{sql: "%s"}' % EXPANSION)

    def test_sql_wins_over_entries_beside_it(self):
        old = ' {sql: "COUNT(x)", nonportable_dialects: [{dialect: STARROCKS, expression: "COUNT(x)"}]}'
        self.assertEqual(self.shape(old), '{sql: "%s"}' % EXPANSION)

    def test_entry_placeholder_keeps_its_dialect_and_key(self):
        self.assertEqual(
            self.shape(' {nonportable_dialects: [{dialect: STARROCKS, expression: "COUNT(x)"}]}'),
            '{nonportable_dialects: [{dialect: STARROCKS, expression: "%s"}]}' % EXPANSION)
        self.assertEqual(
            self.shape("\n      dialects:\n        - dialect: ANSI_SQL\n          expression: COUNT(x)"),
            '{dialects: [{dialect: ANSI_SQL, expression: "%s"}]}' % EXPANSION)

    def test_no_shape_is_written_as_sql(self):
        self.assertEqual(self.shape(" COUNT(x)"), '{sql: "%s"}' % EXPANSION)


@unittest.skipUnless(os.environ.get("DOSI_DEV_BIN_DIR"), "requires a locally built Dosi CLI")
class FillTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.project = Path(directory.name)
        (self.project / "dosi").mkdir()
        self.default_model = self.project / "dosi" / "model.yaml"

    def fill(self, *args):
        env = {**os.environ, "DOSI_PLUGIN_DATA": str(self.project / "plugin-data"),
               "DOSI_SECRETS_FILE": str(self.project / "absent-secrets")}
        env.pop("DOSI_MODEL", None)
        result = subprocess.run([str(SCRIPT), *args], cwd=self.project, env=env, text=True,
                                capture_output=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def run_fill(self, placeholder):
        self.default_model.write_text(MODEL % placeholder)
        return self.fill(), self.default_model.read_text()

    def test_rename_in_selected_model_preserves_identity_and_other_files(self):
        original = MODEL % '{sql: "COUNT(orders.order_id)"}'
        self.default_model.write_text(original)
        path = "dosi/models/shop.yml"
        selected = self.project / path
        selected.parent.mkdir()
        identity = "uid: metric_aov, subject_path: [sales, value]"
        governed = original.replace("derive:", f"{identity}, derive:", 1)
        renamed = governed.replace("name: aov\n", "name: average_order_value\n")
        selected.write_text(renamed)
        # The old name still exists in the default model. The selected
        # model must reject the stale reference in its dependent metric.
        invalid = self.fill("--model", path)
        self.assertFalse(invalid["valid"], invalid)
        self.assertTrue(any("aov_pct" in p.get("location", "") for p in invalid["remaining"]), invalid)

        selected.write_text(renamed.replace("aov * 100", "average_order_value * 100"))
        result = self.fill("--model", path)
        self.assertEqual((result["filled"], result["valid"]), (2, True), result)
        self.assertIn(identity, selected.read_text())
        self.assertEqual(self.default_model.read_text(), original)

    def test_sql_placeholders_get_sql_expansions(self):
        out, text = self.run_fill('{sql: "COUNT(orders.order_id)"}')
        self.assertEqual((out["filled"], out["valid"]), (2, True), out)
        self.assertIn('expression: {sql: "%s"}' % EXPANSION, text)
        self.assertIn('expression: {sql: "(%s) * 100"}' % EXPANSION, text)
        self.assertNotIn("dialects", text)

    def test_entry_placeholder_stays_an_entry(self):
        out, text = self.run_fill('{nonportable_dialects: [{dialect: DUCKDB, expression: "COUNT(orders.order_id)"}]}')
        self.assertEqual((out["filled"], out["valid"]), (2, True), out)
        self.assertIn('expression: {nonportable_dialects: [{dialect: DUCKDB, expression: "%s"}]}' % EXPANSION, text)
        self.assertIn('expression: {sql: "(%s) * 100"}' % EXPANSION, text)


if __name__ == "__main__":
    unittest.main()
