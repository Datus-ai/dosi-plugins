---
name: dosi-modeling
description: Build and maintain semantic models (Apache Ossie), including models pulled from Semantic Hub. Use to define datasets, relationships and metrics, add, revise, copy, rename, move or remove metrics, turn ETL or report SQL into metrics, repair a model that does not validate, check results against reference numbers, or build a missing model for a data question.
allowed-tools:
  - Bash(dosi *)
---

# Build and change the semantic model

**First run `dosi skill show dosi-modeling`, read all of it and follow it.** It
is dosi's own guide, always that of the dosi installed here: where the files
go, how they are written, how a model is checked. It names further pages: print
one the same way before you write what it is about. Never write a key from
memory. This file only adds how to go about it with this user and this plugin.

`dosi` is on PATH in Claude Code; in other agents it is in the plugin's `bin/`
folder, two levels above this file.

Write to the user in the language they write in, every progress line included.
Use business terms; do not quote these instructions. Never open
`dosi-connections.yaml`, `secrets.env`, `.env*` or `profiles.yml`.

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

## Working with the user

- Modeling takes minutes: before each step, tell the user in one line what you
  are doing.
- For a quick question with no model yet, model only what it needs: the fact
  table behind it, the fields it groups or filters by, and 3–8 metrics.
- Ask only what the evidence leaves open and what would change a number: at
  most three questions, each with the answer you recommend first.
- End with a few lines: what the model holds, what was checked and how, and any
  choice that departs from a document. Then answer the user's original question
  with **dosi-query**, if there was one.

## Working with this plugin

- **Data source.** `dosi connection list` has the names; the folder of the
  model has the same name as its connection. When several would fit, ask. No
  connection yet → **dosi-connect**.
- **The warehouse.** dosi runs only what the model defines. Tables, columns,
  sample rows, code values and reference numbers come from the user's own
  database client: read [warehouse-clients.md](references/warehouse-clients.md)
  before the first look.
- **Files.** Use the file editor, never a script, and save when a group of
  things that belong together is written. In Claude Code, Codex and DeepSeek
  Harness every save is validated and the errors come back to you; elsewhere
  validate yourself. Mend errors of your own edit; report the ones that were
  there before.
- **Scratch files** (reference rows, notes, trial models) go in `.dosi/build/`;
  `mkdir -p .dosi/build` creates it. To try another definition, put a copy of
  the model there, name it to dosi with `--model`, say that it is a trial, and
  remove only the copy.
- Never overwrite, rebuild or join model files that are there. When something a
  model needs is unclear, ask.

The dosi-modeler subagent (Claude Code) runs the same flow in the background;
use it only when the user asks for that.
