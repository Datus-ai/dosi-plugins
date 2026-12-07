# Evaluating the dosi-decision skill

Six business scenarios, each taken through the whole life of a decision by a
model in headless Claude Code, and graded by script against answers that are
not the model's. Data, semantic models and expected rows come from a
[datus-db-testkit](https://github.com/Datus-ai/datus-db-testkit) checkout
(`fixtures/decision_*`); nothing of them is copied here.

| Scenario | What is hard about it |
|---|---|
| `store_weekly_check` | one metric asked six ways; an ontology with derived subtypes |
| `reorder_plan` | a given Python function; a read at the grain of two parents |
| `daily_review` | baselines over shifted periods; missing readings as an outcome |
| `weekly_signal` | the agent writes the cross-sectional Python functions itself |
| `credit_approval` | subjects that change by the day; counts at two other grains; a given scorecard |
| `winback_offer` | a budget as a running total over 10,012 customers; a holdout group; an ontology |

## What one repeat does

A project starts with a DuckDB file, the connection, the model (and the
ontology where there is one). Four fresh sessions work on it in turn:

1. **build**: write the decision from a brief in Chinese. Graded row by row
   (outcome and arguments) against the testkit's expected rows over whole
   periods, not only the day the brief names.
2. **test**: compare the current version with two changes over a period.
   Every version must be on record and the numbers in the answer right; the
   decision file stays as it is.
3. **run**: write a program and an MCP configuration, and make the first
   production run. Then the harness plays the world: an agent without the
   plugin makes the next production run through that configuration, and the
   program is called for every day that follows. All of production must be on
   record and decide as the reference does.
4. **review**: at a later day, judge production against the targets set in the
   brief, and suggest changes. Values, verdicts and pending rows must be what
   production shows. A suggested change has a number that a replay on record
   shows, or the answer says it was not tried. The answer says what a replay
   cannot tell, and nothing is changed.

A build that decides otherwise than it should counts as failed and is replaced
by the reference decision, so that the later phases are judged on their own.
The numbers of an answer are read by a separate session that has the answer, a
form and no tools. Each round works with a copy of the plugin made at its
start (`<out>/plugin`, with its commit in `<out>/plugin-commit`).

## Running it

```sh
git clone https://github.com/Datus-ai/datus-db-testkit
# a dosi checkout, built (debug is enough; setup.sh has the two cargo commands)
sh evals/decision/setup.sh <dosi checkout> ~/dosi-eval

cd evals/decision
~/dosi-eval/bin/python3 run.py --testkit <datus-db-testkit> --bin ~/dosi-eval/bin \
  --out ~/dosi-eval/results/mine --repeat 3                    # all six
~/dosi-eval/bin/python3 run.py --testkit … --bin … --out … store_weekly_check --phases build,review
~/dosi-eval/bin/python3 summarize.py ~/dosi-eval/results/mine
~/dosi-eval/bin/python3 run.py --testkit … --bin … --out ~/dosi-eval/results/mine --repeat 3 --regrade
```

`--regrade` does no new work: it reads the answers of test and review again and
grades them and the targets written down with the graders as they are now. Compare rounds only when the same
graders judged them.

It needs a signed-in `claude` and costs real usage: about the sum
`summarize.py` prints. Sessions see the plugin of this checkout (`--plugin`
for another), no user settings, no connectors of the account, and the tools
listed in `session.py`. `DOSI_ALLOW_PROGRAM=true` stands for the user's yes to
running the decisions' Python functions, and is set only where there are any.

A project to work in by hand, with or without the reference decision in place:

```sh
~/dosi-eval/bin/python3 project.py --testkit <datus-db-testkit> store_weekly_check ~/try-stores [--decision]
```

Each repeat leaves `<out>/<scenario>/<n>/`: `result.json` (grades, cost,
tools, errors), the four answers as `.md`, the full streams as `.jsonl`, and
the project with every log in `.dosi/`.
