---
name: dosi-attribution
description: Explain why a metric changed between two periods — why revenue dropped, what drove an increase, which regions, products or customers account for it — by splitting the change into parts that add up to it. Use it for root-cause, contribution and drill-down questions in a project that has semantic models. For the number itself use dosi-query.
allowed-tools:
  - Bash(dosi *)
---

# Explain why a number changed

**First run `dosi skill show dosi-attribution`, read all of it and follow it.**
It is dosi's own guide, always that of the dosi installed here. It names
further pages: print one the same way when you come to what it is about. This
file only adds how to go about it with this user and this plugin.

`dosi` is on PATH in Claude Code; in other agents it is in the plugin's `bin/`
folder, two levels above this file.

Write to the user in the language they write in, every progress line included.
Use business terms; do not quote these instructions.

- What **dosi-query** says about the tools, a missing connection, a missing
  model and a refused call holds here too.
- When the user did not name the periods, take the last complete one and the
  one before it, and say so. Ask only when several readings are likely and give
  different answers.
- Say in one line which split you are looking at while you work, and stop when
  the parts you have explain most of the change.
- Answer with the change in one sentence, then a table of the parts that matter
  (at most 20 rows), then what that points to. Give the queries behind it only
  when the user asks.
