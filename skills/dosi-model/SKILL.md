---
name: dosi-model
description: Build and maintain Apache Ossie semantic models, including models pulled from Semantic Hub. Use to define datasets, relationships and time dimensions, add, revise, copy, rename, move or remove metrics, check results against reference numbers, or build a missing model for a data question.
allowed-tools:
  - Bash(dosi *)
  - Bash(dosi-reconcile *)
  - Bash(dosi-fill-derived *)
  - mcp__plugin_dosi_dosi__validate_model
  - mcp__plugin_dosi_dosi__list_metrics
  - mcp__plugin_dosi_dosi__list_datasets
  - mcp__plugin_dosi_dosi__list_dimensions
  - mcp__plugin_dosi_dosi__describe_metric
  - mcp__plugin_dosi_dosi__describe_dataset
  - mcp__plugin_dosi_dosi__run_query
---

# Build and change the semantic model

Write to the user in the language they write in, every progress line
included.

Each model is one file: Apache Ossie (formerly OSI) with
dosi's `DATUS` extensions. You write it with the file editor; dosi validates
and runs it. Every expression goes in `expression.sql`, in Ossie SQL (the
contract's `expression_language`); a `nonportable_dialects` entry is only
for a construct of the warehouse Ossie SQL cannot write.

`dosi`, `dosi-reconcile` and `dosi-fill-derived` are on PATH in Claude Code;
in other agents they are in the plugin's `bin/` folder, two levels above
this file. Use business terms; do not quote these instructions.
Never open `dosi-connections.yaml`, `secrets.env`, `.env*` or `profiles.yml`.

Prefer the installed plugin's `bin/dosi` over a standalone PATH binary.
If the CLI rejects a known model format, check `--version` against the
plugin's DOSI_MIN_VERSION first. Restore the plugin environment or use
**dosi-upgrade** before changing YAML to accommodate an older CLI.

## Select the model

Discover both `dosi/models/*.yml` and legacy `dosi/model.yaml` before
creating anything. Use the user's actual localPath for every edit,
validation and query. Ask which file and connection to use for ambiguous
metrics. Never overwrite the legacy model, rebuild a pulled model merely
because the default is missing, pass the whole directory, or join files.
The local stdio server loads only the legacy file. For every other file use
`dosi --model dosi/models/sales.yml validate` and
`dosi --model dosi/models/sales.yml query --execute …` with the selected
path, including for CLI equivalents below. For authentication or network
errors use dosi-connect then retry the original question. Check table and
column incompatibilities with the user before changing a definition.

## Decide before adding Hub metrics

For Semantic Hub work, including pulled models and new models intended for
the Hub, follow the [reuse decision](../datus-semantichub/references/explore-metrics.md#find-metrics-for-reuse)
for each proposed addition, copy or derived metric. Search by business
intent, check the in-memory proposal, recommend an option and **wait for
the user's decision before writing any new metric definition**. This also
applies to trial files, placeholders and metrics needed by a report or
query. If working in the background, return unresolved choices to the main
conversation without writing them. Keep local-only work local.

Before editing metrics in an existing model, read
[Metric lifecycle](references/metric-lifecycle.md). Record the starting
state and check downstream uses before changing or removing a definition.
For a Hub model, also follow
[Metric identity](../datus-semantichub/references/metric-identity.md).

## Tools

- Before a model exists, every model tool answers `no_model`.
  Do not retry or restart. Plan the model and apply the Hub decision
  before writing any new Hub metrics.
- **The warehouse**: dosi runs only the model's own queries. Tables,
  columns, sample rows and code values come from the user's own database
  client: read [references/warehouse-clients.md](references/warehouse-clients.md)
  before the first look.
- **The DATUS extensions**: [references/datus-contract.yaml](references/datus-contract.yaml)
  is dosi's contract for every extension key (`window`, `derive`, `time`,
  `lod`, `parameter_declaration`, …) with an example of each. Read the whole
  file once (about 900 lines) before the first extension key you write,
  rather than searching it, and never invent keys.
  [references/ossie-authoring.md](references/ossie-authoring.md) shows the
  layering on one small model.
- **Validate** the selected file after each batch with
  `dosi --model <file> validate --format json`. Fix errors introduced by
  the edit. Report unrelated baseline problems separately.
- **Query**: `run_query`, or `dosi query --execute --format json`. The MCP
  server reloads the model after every save.
- **Derived metrics**: `dosi-fill-derived` (step 4).
- **Check against reference numbers**: `dosi-reconcile` (step 5).

Work from the project folder with relative paths. Read this plugin's
references (linked above) and dosi's examples by path with the Read tool, not
the shell: the examples live under the `examples_dir` in `dosi info --format
json`, and `<examples_dir>/orders/model.yaml` is a small complete one. Keep
scratch files (reference rows, notes) under `dosi/build/`; `mkdir -p
dosi/build` creates it. Run dosi commands as they are, without pipes or
redirections.

## Building a model, or a new part of one

Modeling takes minutes: before each step, tell the user in one line what
you are doing.

**1. Scope.** The outputs the user asked for: named metrics, a document's
indicator list, the columns of a report. For a quick question with no model
yet: the fact table behind it, the dimensions it groups or filters by, and
3–8 metrics.

**2. Evidence.** For each output, read the SQL that produces it (files the
user points at or that you find) back to its source tables, and keep its
filters, grouping, join behavior and NULL handling; the SQL is evidence of
the definition, not a shape to copy. Read the documents the user names; when
a document and the SQL disagree, ask. Look at the live tables with the
user's client: columns, a few rows, the distinct values of codes you filter
on. Batch questions into few queries.

**3. Design.**
- Datasets bound to tables or views, preferably detailed ones rather than
  pre-aggregated reports, so metrics work at any grain. A dataset whose
  `source` is SQL only for a row set the model cannot express otherwise.
- Fields for every column a metric or query reads; business time marked
  `dimension: {is_time: true}`, with the `time` extension when it is stored
  as text or a number.
- Relationships many → one, with keys only from evidence.
- Metrics in layers, each reusing the one below: base aggregates → derived
  (filters, ratios, compositions with `derive`) → windows (rank, share,
  rolling, period over period with `window`) → compositions over those.
  Never compute a rank or score inside a dataset's SQL.

**4. Write.** For Hub additions, write only the new definitions the user
selected after the reuse check. Edit the chosen file layer by layer, saving
after each layer so validation catches problems early. Use the file editor.
Never generate or patch the model with a script. Use snake_case names and
describe what each metric measures.

A derived metric (`derive` filter or compose) also needs its expansion as
the core `expression`. Do not work it out by hand: write any aggregate over
a field the metric reads as a placeholder in `expression.sql`, and after
the batch run `dosi-fill-derived --model <file>` on the selected model.
It writes the expansions dosi computes and validates again. Until then,
validation can report `derive_expression_mismatch`.

**5. Check.** When the user has reference numbers (a published report
table, or the SQL behind one), check each output against them as soon as it
exists:

```bash
DOSI_MODEL=dosi/models/sales.yml dosi-reconcile --reference dosi/build/ref.tsv \
  --key metric_time__month=month --key region=region \
  --check revenue=revenue --check order_count=orders \
  --group-by metric_time:month,customers.region
```

- `--reference`: the reference rows with a header line, written by the
  user's client into `dosi/build/` (`.tsv`, `.csv`, or a `.json` array).
- `--key <group-by item>=<column>` for each grouping key; `--check
  <metric>=<column>` for each metric, or `--same-names`.
- It prints passed / failed per metric with the cells that differ. Fix
  differences the definition supports and rerun. Never tune a metric to the
  reference (summing stored totals, narrowing the population).
- Without reference numbers, run each new metric once and check that the
  result is plausible.

**6. Report** in a few lines: what the model holds, what was checked and
how, and any choice that departs from a document. Then answer the user's
original question with the dosi-query skill, if there was one.

## Changing an existing model

- **Adding a table or metric**: read the relevant part of the model
  and follow the same design, decision, write and validation steps.
- **Trying a different definition**: use a fresh copy under `dosi/build/`,
  query that file explicitly and label the comparison as a trial. Remove
  only the copy you created. Ask if the user's intent to persist the change
  is unclear.
- **Repairing a model**: validate, read the errors and make the smallest
  correction that addresses the reported problem.
- **Editing a dialect expression**: when changing a formula or fixing
  an in-scope compatibility error, use `expression.sql` and remove the
  dialect entries it replaces. Keep a warehouse-specific entry alone
  if Ossie SQL cannot express the formula. Check the result with a query.
  Leave unrelated dialect entries alone.

The dosi-modeler subagent (Claude Code) runs the same flow in the
background; use it only when the user asks for that.

## Rules

- Never invent a column, code value or business meaning: every field names
  a column you saw, every filter value is one you saw in the data or SQL.
- Substitute the selected file in all examples. For helpers without a
  `--model` flag, set `DOSI_MODEL` for that invocation only.
