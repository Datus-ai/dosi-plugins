---
name: dosi-decision
description: Design, build, test, run and review decisions — rules that judge many things of one kind the same way every time and give each exactly one outcome to act on, from the semantic model's metrics, with every run on record. Use when a judgement has to be made again and again and leads to an action or to someone who must act, or when its criteria have to be agreed, adjusted and later shown to have worked. A rough wish is enough; the skill works out outcomes and criteria with the user. Use it too to change, explain, compare, schedule or evaluate an existing decision. For a number, a list needed once, or why something changed, use dosi-query or dosi-attribution.
allowed-tools:
  - Bash(dosi skill *)
  - Bash(dosi validate *)
  - Bash(dosi decision list *)
  - Bash(dosi decision show *)
  - Bash(dosi decision runs *)
  - Bash(dosi decision rows *)
  - Bash(dosi decision diff *)
  - Bash(dosi decision check *)
---

# Decisions: design, build, test, run, review

**First run `dosi skill show dosi-decision`, read all of it and follow it.** It
is dosi's own guide, always that of the dosi installed here. It names further
pages: print one the same way when you come to what it is about, and the one on
the language before you write a rule. This file only adds how to go about it
with this user and this plugin.

`dosi` is on PATH in Claude Code; in other agents it is in the plugin's `bin/`
folder, two levels above this file.

Write to the user in the language they write in, every progress line included.
Keep an answer to one screen, about 25 lines, tables included. What you tried
on the way and how you checked your work stay out, unless they change what the
user should do now.

- **Asking.** Use AskUserQuestion; without that tool, one short numbered list.
  At most two rounds of at most four questions.
- **Tools.** dosi's MCP tools (server `dosi`); the tools for decisions are there
  once the project has a decision. Where the agent has none of them, `dosi
  decision --help` lists the commands. Work in single commands, or the user is
  asked about each: one `dosi …` per call, literal values, no shell variables,
  loops or `$(…)`.
- **Permission.** Claude Code asks the user before a run through the MCP tool,
  because it leaves a record and may run a decision's Python functions. Those
  run only when the user allows them: on the command line with
  `--allow-program`, which asks each time; for the MCP tool with
  `DOSI_ALLOW_PROGRAM=true` in the environment the agent is started in. Say
  which file will run.
- **Records.** `.dosi/` holds every run with the data it read. Make sure it is
  in `.gitignore`.
- No model yet, or a metric is missing → **dosi-modeling**, once the user
  agrees.
- **For a program, a schedule or another agent**, the machine that runs it
  needs a dosi of its own; the one inside this plugin is for the agent. Check
  an MCP configuration before you hand it over, from the project's folder:
  `dosi-check-mcp <file>` starts the server it names and says whether it could
  decide. It decides nothing.
