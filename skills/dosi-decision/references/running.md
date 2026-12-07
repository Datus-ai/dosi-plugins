# Running a decision from a program, a schedule or MCP

All of these record the run the same way: a directory under
`.dosi/production/<name>` with the rule, the values it read and every
outcome. `dosi decision runs <name> --production` lists them, and the review
reads them. Keep one `.dosi` directory for a decision, on a disk that lasts.

## Python

The package is `dosi-engine` (Python 3.12 or later), the module
`dosi_engine`.

```python
"""Run the weekly store check for one day and hand out the follow-ups.

    python jobs/store_check.py 2026-11-30
"""
import datetime as dt
import sys
from pathlib import Path

import yaml
from dosi_engine import Engine

ROOT = Path(__file__).resolve().parents[1]


def decide(day):
    connections = yaml.safe_load((ROOT / "dosi-connections.yaml").read_text())["datasources"]
    engine = Engine(model_path=str(ROOT / "dosi/model.yaml"), connections=connections)
    # With an ontology: Engine(mapping_path=str(ROOT / "dosi/mapping.yaml"), connections=…)
    return engine.decide({
        "decisions": str(ROOT / "dosi/decisions"),
        "name": "store_check",
        "as_of": day,
        "production": True,            # these outcomes are used
        "label": "v1",
        "log": str(ROOT / ".dosi"),    # where the run is recorded
        # "allow_program": True,       # the decision calls Python functions
    })


def main():
    day = sys.argv[1] if len(sys.argv) > 1 else dt.date.today().isoformat()
    run = decide(day)
    for row in run["subjects"]:
        if row.get("outcome") == "CRITICAL":
            print(row["key"]["store_id"], row["args"]["owner"], row["args"]["attain"])
    print({c["outcome"]: c["count"] for c in run["counts"]}, "log:", run["log"])
    if run["status"] != "ok":
        sys.exit(f"{run['errors']} rows could not be decided; see {run['log']}")


if __name__ == "__main__":
    main()
```

`run["subjects"]` has every row: `key`, `as_of`, `outcome`, `args`, `lets`,
or `error`. A refusal raises `dosi_engine.errors.DecisionError` with a `code`.

## Any language, through the CLI

```sh
dosi decision run store_check --mapping dosi/mapping.yaml --decisions dosi/decisions \
  --connection warehouse --as-of "$DAY" --production --label v1 --format json
```

(`--model dosi/model.yaml` when the project has no ontology, and
`--allow-program` when the decision calls Python functions.) stdout is one
JSON object like the Python dict, with `log`, but its `subjects` are only the
first 20 rows. Act on `<log>/subjects.jsonl`, which has every row, one JSON
object per line. A refused run exits non-zero with the error. Run it from the
project directory: logs go to `.dosi` in the current one. `--strict` also
exits non-zero when an `expect` fails.

Always pass the day. Left out, it is today in UTC, which at seven in the
morning in Shanghai is yesterday.

Where the program runs, dosi must be installed
(`curl -fsSL https://dosi.datus.ai/install.sh | sh`); the copy inside the
plugin is for the agent. For a schedule, one line of cron:

```text
0 7 * * 1  cd /srv/stores && python jobs/store_check.py
```

cron's PATH is short. Name python or dosi by its full path there, and check
that this very one can do it (`<path>/dosi decision list`, or `<path>/python -c
"import dosi_engine"`): a machine may have several, one of them too old.

## Through MCP

In Claude Code with this plugin, `run_decision` is there as soon as
`dosi/decisions` has a file. Any other agent needs a server entry, here
`.mcp.json` in the project directory:

```json
{
  "mcpServers": {
    "decisions": {
      "command": "dosi-server",
      "args": ["--mcp-stdio", "--model", "dosi/model.yaml", "--decisions", "dosi/decisions"]
    }
  }
}
```

- With an ontology, put `"--mapping", "dosi/mapping.yaml", "--ontology",
  "dosi/ontology.yaml"` beside `--model`.
- A decision that calls Python functions also needs `"--allow-program"`. It
  lets every user of that server run the code in `dosi/decisions`: tell the
  user, and leave it out otherwise.
- The server runs in the project directory, so that `dosi-connections.yaml`
  is found and logs go to its `.dosi`.

Check the file before you hand it over, from the project directory:
`dosi-check-mcp .mcp.json` starts the server it names, as the agent would, and
says what it could decide or what is missing. It decides nothing.

A production run is then `run_decision` with `{"name": "store_check", "as_of":
"2026-11-30", "production": true, "label": "v1"}`. Its answer has the counts,
the first rows and `log`. Say in the agent's instructions which decision to
run, when, and that `production` belongs only on runs that are acted on.

## Checking that it was recorded

```sh
dosi decision runs store_check --production
```

One line per run: the version, the label, the day and the outcome counts. A
second run of the same day is kept beside the first, and the later one counts.
