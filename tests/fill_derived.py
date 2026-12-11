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
    def run_fill(self, placeholder):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        project = Path(directory.name)
        (project / "dosi").mkdir()
        model = project / "dosi" / "model.yaml"
        model.write_text(MODEL % placeholder)
        env = {**os.environ, "DOSI_PLUGIN_DATA": str(project / "plugin-data"),
               "DOSI_SECRETS_FILE": str(project / "absent-secrets")}
        env.pop("DOSI_MODEL", None)
        result = subprocess.run([str(SCRIPT)], cwd=project, env=env, text=True,
                                capture_output=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout), model.read_text()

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
