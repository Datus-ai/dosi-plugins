"""Checking a project's files, and moving them from the old folder, with the real CLI; run with DOSI_DEV_BIN_DIR set."""

import hashlib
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
        primary_key: [id]
        fields:
          - name: id
            expression: {dialects: [{dialect: ANSI_SQL, expression: id}]}
          - name: amount
            expression: {dialects: [{dialect: ANSI_SQL, expression: amount}]}
    metrics:
      - name: revenue
        expression: {dialects: [{dialect: ANSI_SQL, expression: 'SUM(orders.amount)'}]}
"""
ONTOLOGY = """version: 0.3.0.dev0
name: Shop
ontology:
  - {concept: OrderId, type: ValueType, extends: [String]}
  - concept: Order
    type: EntityType
    identify_by: [id]
    relationships:
      - {name: id, roles: [{concept: OrderId}], multiplicity: OneToOne, verbalizes: ["{Order} is {OrderId}"]}
"""
MAPPING = """version: 0.3.0.dev0
name: shop_mapping
ontology_ref: {name: Shop, iri: ./ontology.yaml}
semantic_model_ref:
  name: shop
  iri: "./model.yaml"
concept_mappings:
  - concept: Order
    object_mappings:
      - referent_mappings: [{relationship: id, expression: orders.id}]
"""


@unittest.skipUnless(os.environ.get("DOSI_DEV_BIN_DIR"), "requires a locally built Dosi CLI")
class Project(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name).resolve()
        self.project = root / "project"
        self.project.mkdir()
        self.env = {
            **os.environ, "HOME": str(root), "CLAUDE_PROJECT_DIR": str(self.project),
            "DOSI_MODEL_STATE_DIR": str(root / "cache"),
            "DOSI_PLUGIN_DATA": str(root / "plugin-data"),
            "DOSI_SECRETS_FILE": str(root / "absent-secrets"),
        }
        for key in ("DOSI_MODEL", "DOSI_MAPPING", "DOSI_ONTOLOGY", "DOSI_DECISIONS", "DOSI_CONNECTIONS"):
            self.env.pop(key, None)

    def write(self, name, text):
        path = self.project / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        return path

    def connect(self, *names):
        entries = "".join(f"  {name}: {{type: duckdb, uri: {self.project}/shop.duckdb{default}}}\n"
                          for name, default in ((n, ", default: true" if n == names[0] else "") for n in names))
        self.write("dosi-connections.yaml", f"datasources:\n{entries}")

    def run_it(self, *command, payload=None):
        return subprocess.run([str(part) for part in command], input=json.dumps(payload) if payload else None,
                              cwd=self.project, env=self.env, text=True, capture_output=True, timeout=60)


class Loading(Project):
    def setUp(self):
        super().setUp()
        self.model = self.write("subject/semantic_models/local/sales.yaml", HISTORICAL)

    def hook(self, after=False):
        call = {"tool_name": "Bash", "tool_input": {"command": "ls"}} if after else {}
        return self.run_it("python3", ROOT / "hooks/model-state.py", *(["--after"] if after else []),
                           payload={**call, "cwd": str(self.project)})

    def assertQuiet(self, result):
        self.assertEqual((result.returncode, result.stdout), (0, ""), result.stderr)

    def test_a_project_is_checked_without_rewriting_a_file(self):
        self.write("subject/semantic_models/local/second.yml", HISTORICAL.replace("shop", "second").replace("revenue", "sales"))
        self.model.chmod(0o444)
        files = sorted(self.project.rglob("*"))
        before = self.model.read_bytes(), self.model.stat().st_mtime_ns
        self.assertQuiet(self.hook())
        self.assertQuiet(self.hook(after=True))
        self.assertEqual((self.model.read_bytes(), self.model.stat().st_mtime_ns), before)
        self.assertEqual(sorted(self.project.rglob("*")), files)

    def test_explicit_model_does_not_load_unrelated_default_companions(self):
        self.env["DOSI_ONTOLOGY"] = str(self.write("subject/ontology/ontology.yaml", "not-a-document: true\n"))
        result = self.run_it(ROOT / "bin/dosi", "--model", self.model, "validate")
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertIn("\nname: shop\n", self.model.read_text())

    def test_without_a_model_named_the_shim_uses_the_whole_project(self):
        self.write("subject/semantic_models/crm/people.yml", HISTORICAL.replace("shop", "people").replace("revenue", "budget"))
        result = self.run_it(ROOT / "bin/dosi", "list", "metrics", "--format", "json")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual({(m["datasource"], m["model"], m["name"]) for m in json.loads(result.stdout)},
                         {("crm", "people", "budget"), ("local", "shop", "revenue")})

    def test_a_file_replaced_by_another_program_is_checked_at_the_next_call(self):
        self.assertQuiet(self.hook())
        self.model.write_text(HISTORICAL.replace("SUM(orders.amount)", "SUM(orders.missing)"))
        result = self.hook(after=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn("missing", result.stderr)
        self.assertIn("tell the user instead of changing them", result.stderr)

    def test_an_error_remains_visible_and_repairable(self):
        broken = HISTORICAL.replace("SUM(orders.amount)", "SUM(orders.missing)")
        self.model.write_text(broken)
        for _ in range(2):
            result = self.hook()
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("missing", result.stdout)
        # A call that left the file alone is not blamed for its errors.
        self.assertQuiet(self.hook(after=True))
        self.model.write_text(broken.replace("name: revenue", "name: gross_revenue"))
        result = self.hook(after=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn("missing", result.stderr)

    def test_after_a_call_only_the_projects_own_files_count(self):
        self.assertQuiet(self.hook())
        self.write(".dosi/build/trial.yml", "not: [a model\n")
        self.write("other.yaml", "not: [a model\n")
        self.write("decisions/0001-record.md", "# A record of another kind\n")
        self.assertQuiet(self.hook(after=True))
        extra = self.write("subject/semantic_models/local/extra.json", '{"version": "0.3.0.dev0", "name": "x", "datasets": [{}]}')
        result = self.hook(after=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn("extra.json", result.stderr)
        extra.unlink()
        self.assertQuiet(self.hook(after=True))

    def test_a_changed_decision_is_checked_with_the_model_it_reads(self):
        self.assertQuiet(self.hook())
        rule = self.write("decisions/churn/definition.decision", "decision churn for orders\n  if then\n")
        result = self.hook(after=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn("decision_parse", result.stderr)
        self.assertQuiet(self.hook(after=True))
        rule.unlink()
        self.assertQuiet(self.hook(after=True))

    def test_a_changed_decision_is_not_blamed_for_another(self):
        self.write("decisions/lost/definition.decision", "decision lost for orders\n  if gone() > 1 then A\n  else B\n")
        rule = self.write("decisions/size/definition.decision", "decision size for orders\n  if revenue() > 1 then A\n  else B\n")
        self.assertIn("lost", self.hook().stdout)
        rule.write_text(rule.read_text().replace("> 1", "> 2"))
        self.assertQuiet(self.hook(after=True))
        rule.write_text(rule.read_text().replace("revenue", "gone"))
        result = self.hook(after=True)
        self.assertEqual((result.returncode, "decision size" in result.stderr, "decision lost" in result.stderr),
                         (2, True, False), result.stderr)
        # One that cannot be read is named by the message, and is told each time it changes.
        for text in ("if then", "if  then"):
            rule.write_text(f"decision size for orders\n  {text}\n")
            self.assertIn("decision_parse", self.hook(after=True).stderr)

    def test_a_model_outside_the_folders_of_data_sources_is_not_rewritten_either(self):
        self.model.rename(self.model.parent.parent / "sales.yaml")
        self.assertQuiet(self.hook())
        self.assertEqual((self.project / "subject/semantic_models/sales.yaml").read_text(), HISTORICAL)


class Moving(Project):
    def setUp(self):
        super().setUp()
        self.connect("local")
        self.model = self.write("dosi/model.yaml", HISTORICAL)

    def upgrade(self, *args, code=None, status=0):
        result = self.run_it(ROOT / "bin/dosi-upgrade", *args)
        self.assertEqual(result.returncode, status, result.stdout + result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report.get("code"), code, report)
        return report

    def files(self):
        return {str(p.relative_to(self.project)): p.read_bytes() for p in self.project.rglob("*") if p.is_file()}

    def test_everything_goes_to_its_place_and_the_originals_stay(self):
        self.write("dosi/ontology.yaml", ONTOLOGY)
        self.write("dosi/mapping.yaml", MAPPING)
        rule = 'use python "card.py"\ndecision churn for Order\n  # use python "gone.py"\n  if revenue(time_range: last month) > 1 then A\n  else B\n'
        self.write("dosi/decisions/churn.decision", rule)
        self.write("dosi/decisions/churn.check", "A.count\n")
        self.write("dosi/decisions/card.py", "def f(x): return x\n")
        self.write("dosi/build/ref.tsv", "a\n")
        before = self.files()
        plan = self.upgrade("--layout")
        self.assertEqual({m["from"]: m["to"] for m in plan["moves"]}, {
            "dosi/model.yaml": "subject/semantic_models/local/shop.yml",
            "dosi/ontology.yaml": "subject/ontology/ontology.yaml",
            "dosi/mapping.yaml": "subject/ontology/mapping.yaml",
            "dosi/decisions/churn.decision": "decisions/churn/definition.decision",
            "dosi/decisions/card.py": "decisions/churn/card.py",
            "dosi/decisions/churn.check": "decisions/churn/goal.check",
        })
        self.assertEqual((plan["stays"], plan["moved"]), (["dosi/build/ref.tsv"], False))
        self.assertEqual(self.files(), before)

        self.assertTrue(self.upgrade("--move")["moved"])
        after = self.files()
        self.assertEqual({name: after[name] for name in before}, before)
        # The copy is in the current format, and the mapping names it.
        self.assertIn(b"\nname: shop\n", after["subject/semantic_models/local/shop.yml"])
        self.assertIn(b"iri: \"../semantic_models/local/shop.yml\"", after["subject/ontology/mapping.yaml"])
        shown = self.run_it(ROOT / "bin/dosi", "show", "metric", "revenue", "--format", "json")
        self.assertEqual(json.loads(shown.stdout)["expr"], "SUM(orders.amount)", shown.stderr)
        concepts = self.run_it(ROOT / "bin/dosi", "describe", "--format", "json")
        self.assertEqual([c["name"] for c in json.loads(concepts.stdout)["concepts"]], ["Order"], concepts.stderr)
        self.upgrade("--layout", code="nothing_to_move")

    def test_a_model_of_several_data_sources_waits_for_a_choice(self):
        self.connect("local", "crm")
        self.write("dosi/models/people.yml", HISTORICAL.replace("shop", "people").replace("revenue", "budget"))
        before = self.files()
        for step in ("--layout", "--move"):
            report = self.upgrade(step, code="choose_data_source", status=4)
            # The model that every query ran on the default connection stays with it.
            self.assertEqual(report["moves"][0]["to"], "subject/semantic_models/local/shop.yml")
            self.assertEqual(report["choose_data_source_for"], ["dosi/models/people.yml"])
            self.assertEqual(report["data_sources"], ["local", "crm"])
            self.assertEqual(self.files(), before)
        self.upgrade("--move", "--to", "dosi/models/people.yml=crm")
        self.assertIn("subject/semantic_models/crm/people.yml", self.files())

    def test_no_connection_waits_for_a_name(self):
        (self.project / "dosi-connections.yaml").unlink()
        self.upgrade("--move", code="choose_data_source", status=4)
        self.upgrade("--move", "--to", "warehouse")
        self.assertIn("subject/semantic_models/warehouse/shop.yml", self.files())
        self.assertEqual(self.run_it(ROOT / "bin/dosi-upgrade", "--layout", "--to", "../x").returncode, 3)

    def test_files_on_both_sides_wait_for_a_choice(self):
        self.write("subject/semantic_models/local/other.yml", HISTORICAL.replace("shop", "other"))
        before = self.files()
        report = self.upgrade("--move", code="both_have_files", status=4)
        self.assertEqual(report["there_already"], ["subject/semantic_models/local/other.yml"])
        # What the two sides would disagree on is said before anything is written.
        self.assertIn("duplicate_metric", "\n".join(report["errors"]))
        self.assertEqual(self.files(), before)
        self.upgrade("--move", "--add")
        self.assertIn("subject/semantic_models/local/shop.yml", self.files())

    def test_no_file_is_overwritten(self):
        self.write("subject/semantic_models/local/shop.yml", HISTORICAL + "# mine\n")
        before = self.files()
        report = self.upgrade("--move", "--add", code="target_exists", status=4)
        self.assertEqual(report["conflicts"], ["subject/semantic_models/local/shop.yml"])
        self.assertEqual(self.files(), before)

    def test_only_move_writes(self):
        before = self.files()
        for args in (("--layout", "--move"), ("--layout", "--mo"), ("--layout", "--to", "local", "--mov")):
            self.assertEqual(self.run_it(ROOT / "bin/dosi-upgrade", *args).returncode, 2)
        self.assertEqual(self.files(), before)

    def test_nothing_moves_while_dosi_is_being_installed(self):
        self.env.update(DOSI_DEV_BIN_DIR=str(self.project / "none"), PATH="/usr/bin:/bin")
        for step in ("--layout", "--move"):
            self.assertIn("dosi_installing", self.upgrade(step, "--to", "local", code="dosi_installing", status=3)["code"])
        self.assertFalse((self.project / "subject").exists())

    def hub(self):
        self.model.unlink()
        pulled = self.write("dosi/models/pulled.yml", HISTORICAL)
        entry = {"modelUid": "m", "modelPath": "a/pulled", "baseCommit": "0" * 40,
                 "contentHash": "sha256:" + hashlib.sha256(pulled.read_bytes()).hexdigest()}
        return self.write(".datus/semantichub.lock", json.dumps({"version": 1, "models": {"dosi/models/pulled.yml": entry}})), entry

    def test_a_lock_that_cannot_be_saved_leaves_everything_as_it_was(self):
        lock, entry = self.hub()
        before = self.files()
        lock.parent.chmod(0o555)
        self.upgrade("--move", code="move_failed", status=3)
        lock.parent.chmod(0o755)
        self.assertEqual(self.files(), before)
        # Nor may the lock lose what it says of a file that is not there now.
        other = {**entry, "modelUid": "other"}
        locked = json.loads(lock.read_text())
        lock.write_text(json.dumps({"version": 1, "models": {**locked["models"], "subject/semantic_models/local/pulled.yml": other}}))
        before = self.files()
        self.assertIn("already names", self.upgrade("--move", code="move_failed", status=3)["message"])
        self.assertEqual(self.files(), before)
        lock.write_text(json.dumps(locked))
        self.assertTrue(self.upgrade("--move")["moved"])
        self.assertEqual(json.loads(lock.read_text())["models"], {"subject/semantic_models/local/pulled.yml": entry})

    def test_a_hub_file_keeps_its_bytes_and_the_lock_follows_it(self):
        lock, entry = self.hub()
        self.upgrade("--move")
        self.assertEqual((self.project / "subject/semantic_models/local/pulled.yml").read_text(), HISTORICAL)
        self.assertEqual(json.loads(lock.read_text())["models"], {"subject/semantic_models/local/pulled.yml": entry})
        self.upgrade("--layout", code="nothing_to_move")


if __name__ == "__main__":
    unittest.main()
