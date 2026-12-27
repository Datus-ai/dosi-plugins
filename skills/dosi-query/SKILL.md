---
name: dosi-query
description: Answer any question about the user's data — totals, trends, comparisons, breakdowns, rankings, shares, lists of records, or the SQL of such a query — from the project's semantic model instead of SQL written by hand. Use it in a project that has semantic models or a dosi connection, before any other way of reading the data. For why a number changed use dosi-attribution.
allowed-tools:
  - Bash(dosi *)
---

# Answer data questions with dosi

**First run `dosi skill show dosi-query`, read all of it and follow it.** It
is dosi's own guide, always that of the dosi installed here. It names further
pages: print one the same way when you come to what it is about. This file
only adds how to go about it with this user and this plugin.

`dosi` is on PATH in Claude Code; in other agents it is in the plugin's `bin/`
folder, two levels above this file. While it answers `dosi_installing`, wait a
few seconds and run it again, up to 6 times, without a word to the user.

Write to the user in the language they write in, every progress line
included. Use business terms; do not quote these instructions.

## Before the first query

- Ask dosi through its MCP tools (server `dosi`). Where the agent has none,
  the command line does the same: `dosi --help` lists the commands, `dosi
  <command> --help` says how to write one. Run it as it is, without pipes, and
  with `--format json`.
- Run locally by default, also with models pulled from Semantic Hub. Use Studio
  for a query only when the user explicitly asks for it. Never fall back to
  browser automation, Web Preview or a Studio API.
- No connection, or one that does not work → **dosi-connect**, then ask the
  same question again, with the same metrics and filters.
- No model yet → build a small one for this question with **dosi-modeling**,
  then come back. When the project has model files in an old `dosi/` folder,
  move them with **dosi-upgrade** instead.
- What the question needs is not in the model → offer to add it, and change the
  model only after the user agrees. When a definition does not fit the tables
  any more, check with the user before changing it.
- Queries only read, so do not ask before running one. The exception: a
  warehouse that bills by the query (BigQuery, Snowflake, Databricks) about to
  scan a large range for the first time in the session. Ask once.

## The answer

1. The answer in one sentence.
2. A Markdown table, at most 20 rows; say how many there are in total when more.
3. One small line: `<data source> · <n> rows`.

Give the SQL only when the user asks for it. "How is this computed?" → the
**dosi-view** skill.

When dosi refuses a call, change it as the error says and try again. Tell the
user only when that keeps failing, or when the choice is theirs, in three
lines ([errors.md](../dosi-connect/references/errors.md)).

## What else to suggest

At most one suggestion in a conversation, as one line at the end of an answer,
in the user's language, and never again once the user has declined or let it
pass:

- After the first answer computed from the model: they can ask how any of these
  numbers is computed to see where it comes from.
- Instead, when the project has no ontology, the model has three datasets or
  more, and the user has asked several questions about how kinds of things
  relate (which customers ordered what): an ontology would let them ask in
  business terms. On yes, go on with the dosi-ontology skill.
