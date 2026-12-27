---
name: dosi-ontology
description: Build, change or use an Apache Ossie ontology — business concepts such as Customer, Order and Product, how they relate and in which role — and ask questions by concept. Use only when the user asks about an ontology, business concepts or entity relationships, or has just accepted the plugin's offer to build one.
allowed-tools:
  - Bash(dosi *)
---

# Ontology: questions by business concept

**First run `dosi skill show dosi-ontology`, read all of it and follow it.** It
is dosi's own guide, always that of the dosi installed here. It names further
pages, a complete example among them: print one the same way when you come to
what it is about. This file only adds how to go about it with this user and
this plugin.

`dosi` is on PATH in Claude Code; in other agents it is in the plugin's `bin/`
folder, two levels above this file.

Write to the user in the language they write in, every progress line included.
Use business terms with the user; how a concept is written in a query is for
tool calls.

- Work in this conversation, one line before each step. The dosi-ontologist
  subagent (Claude Code) runs the same steps in the background; use it only
  when the user asks for that.
- No model yet → **dosi-modeling** first. When a concept needs a key or a field
  the model lacks, say so before changing the model.
- Ask with the host's question tool if it has one, the reading you recommend
  first.
- In Claude Code, Codex and DeepSeek Harness every save is validated and the
  errors come back to you; elsewhere validate yourself.
- At the end, one line to the user: the ontology is ready, with its concepts
  and the number of links. To show the graph → **dosi-view**.
