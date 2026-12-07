"""Build the project a scenario starts from: its data, its model, a connection.

A project is what a user of the plugin has once dosi-connect and dosi-model are
done: a DuckDB file, `dosi/model.yaml` (with `dosi/ontology.yaml` and
`dosi/mapping.yaml` where the scenario has an ontology) and
`dosi-connections.yaml`. Data and models come from a datus-db-testkit checkout;
nothing of them is copied into this repository.

    python project.py --testkit ../../../datus-db-testkit store_weekly_check /tmp/stores
"""
import argparse
import shutil
from pathlib import Path

import duckdb
import yaml

SQL_TYPES = {"string": "VARCHAR", "int32": "INTEGER", "int64": "BIGINT", "float64": "DOUBLE", "date": "DATE",
             "boolean": "BOOLEAN", "timestamp": "TIMESTAMP"}


def sql_type(column):
    kind = column["type"]
    if kind == "decimal":
        return f"DECIMAL({column['precision']}, {column['scale']})"
    return SQL_TYPES[kind]


def load_data(testkit, fixture, database):
    """The fixture's tables, typed as their dataset declares them, in a DuckDB file."""
    tables = yaml.safe_load((fixture / "data.yaml").read_text())["tables"]
    con = duckdb.connect(str(database))
    for dataset, names in by_dataset(tables).items():
        folder = testkit / "datasets" / dataset
        declared = {t["name"]: t for t in yaml.safe_load((folder / "dataset.yaml").read_text())["tables"]}
        for name in names:
            columns = {c["name"]: sql_type(c) for c in declared[name]["columns"]}
            con.execute(f"CREATE TABLE {name} AS SELECT * FROM read_csv(?, header = true, nullstr = '\\N', columns = {columns})",
                        [str(folder / declared[name]["data"])])
    con.close()


def by_dataset(tables):
    out = {}
    for table in tables:
        dataset, name = table.split(".")
        out.setdefault(dataset, []).append(name)
    return out


def build(testkit, scenario, target, *, decision=False):
    """Write the project; with `decision`, the fixture's own decision is already there."""
    fixture = Path(testkit) / "fixtures" / f"decision_{scenario}"
    target = Path(target)
    (target / "dosi").mkdir(parents=True)
    load_data(Path(testkit), fixture, target / "warehouse.duckdb")
    for name in ("model.yaml", "ontology.yaml", "mapping.yaml"):
        if (fixture / name).exists():
            shutil.copy(fixture / name, target / "dosi" / name)
    (target / "dosi-connections.yaml").write_text(
        f"datasources:\n  warehouse:\n    type: duckdb\n    uri: {target.resolve()}/warehouse.duckdb\n    default: true\n")
    (target / ".gitignore").write_text(".dosi/\ndosi-connections.yaml\n*.duckdb\n")
    if decision:
        install_decision(testkit, scenario, target)
    return target


def install_decision(testkit, scenario, target):
    fixture = Path(testkit) / "fixtures" / f"decision_{scenario}"
    folder = Path(target) / "dosi" / "decisions"
    folder.mkdir(parents=True, exist_ok=True)
    for file in [*fixture.glob("*.decision"), *fixture.glob("*.py")]:
        shutil.copy(file, folder / file.name)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("scenario")
    parser.add_argument("target")
    parser.add_argument("--testkit", required=True)
    parser.add_argument("--decision", action="store_true", help="with the fixture's own decision in place")
    args = parser.parse_args()
    print(build(args.testkit, args.scenario, args.target, decision=args.decision))


if __name__ == "__main__":
    main()
