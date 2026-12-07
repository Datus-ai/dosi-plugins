---
name: dosi-decision
description: Design, build, test, run and review decisions — rules that judge many things of one kind the same way every time and give each exactly one outcome to act on, from the semantic model's metrics, with every run on record. Use when a judgement has to be made again and again and leads to an action or to someone who must act, or when its criteria have to be agreed, adjusted and later shown to have worked. A rough wish is enough; the skill works out outcomes and criteria with the user. Use it too to change, explain, compare, schedule or evaluate an existing decision. For a number, a list needed once, or why something changed, use dosi-query.
allowed-tools:
  - Bash(dosi validate *)
  - Bash(dosi decision list *)
  - Bash(dosi decision show *)
  - Bash(dosi decision runs *)
  - Bash(dosi decision rows *)
  - Bash(dosi decision diff *)
  - Bash(dosi decision check *)
  - mcp__plugin_dosi_dosi__list_metrics
  - mcp__plugin_dosi_dosi__list_dimensions
  - mcp__plugin_dosi_dosi__describe_metric
  - mcp__plugin_dosi_dosi__describe_dataset
  - mcp__plugin_dosi_dosi__describe
  - mcp__plugin_dosi_dosi__list_connections
  - mcp__plugin_dosi_dosi__run_query
  - mcp__plugin_dosi_dosi__select
  - mcp__plugin_dosi_dosi__list_decisions
  - mcp__plugin_dosi_dosi__describe_decision
  - mcp__plugin_dosi_dosi__list_decision_runs
  - mcp__plugin_dosi_dosi__list_decision_rows
  - mcp__plugin_dosi_dosi__diff_decision_runs
  - mcp__plugin_dosi_dosi__check_decision_runs
---

# Decisions: design, build, test, run, review

A decision is an `if / elif / else` tree over one kind of subject. Each
subject gets exactly one outcome as of a day. Its conditions read the model's
metrics, asked in periods relative to that day, and the subject's own
properties. dosi runs it, records every run, and compares runs.

Decide with a decision, not with a script of your own: what dosi does not run,
it cannot record, replay or judge later. Never write SQL for a number the
model has a metric for.

## Talking with the user

Write in the language they write in, every progress line included.

To them a decision is one thing with a name. It has a purpose, outcomes,
versions, runs and a goal. Speak of those: "the decision now has a fourth
outcome", "version v2", "Monday's run". Say what you found and what it
decides. Do not say which file you write, open or change, and show no path, no
file name and no line of the language, unless they ask for it or it is a
program or configuration they asked you for. Progress lines too: "checking how
many 90% would flag", not "editing store_check.decision".

Use plain words for its parts: threshold, not `param`; goal, not check line.

Keep an answer to one screen, about 25 lines, tables included: the answer
first, then what they need to judge it, then what comes next. What you tried
on the way, other findings in the data and how you checked your work stay out,
unless one changes what they should do now: then one line. They can ask.

## What is where

This is for you, not for the conversation.

| In the project | Is |
|---|---|
| `dosi/decisions/<name>.decision` | the rule |
| `dosi/decisions/<functions>.py` | Python functions it calls, when it needs any |
| `dosi/decisions/<name>.check` | its goal, how it is judged later: one line of statistics each, `#` for comments |
| `.dosi/run`, `.dosi/mcp`, `.dosi/python` | logs of trials and backtests |
| `.dosi/production/<name>` | logs of the runs whose outcomes were used |

`.dosi/` holds data: keep it in `.gitignore`.

| Need | CLI (add `--format json` to read it) | MCP tool |
|---|---|---|
| what exists | `dosi decision list` | `list_decisions` |
| the rule, its inputs, the query of each read | `dosi decision show <name>` (`--tree`) | `describe_decision` |
| check that it loads and reads what the model has | `dosi validate` | — |
| decide | `dosi decision run <name> --connection <c> --as-of <day>` | `run_decision` |
| decide again from a log, without the warehouse | `… run <name> --replay <log> --param floor=0.8` | `run_decision` with `replay` |
| every version and its runs | `dosi decision runs <name>` | `list_decision_runs` |
| the rows of a run, with the values behind an outcome | `dosi decision rows <log> --outcome <NAME> --show <let or read>` | `list_decision_rows` |
| what moved between runs, and what changed in the rule | `dosi decision diff <log> <log>` | `diff_decision_runs` |
| how the decided rows turned out | `dosi decision check <log> … --expect-file <name>.check --connection <c>` | `check_decision_runs` |

The default connection's name is in `dosi connection list` or
`list_connections`; without `--connection` the CLI `run` only prints SQL.

A line of statistics (`expect`, `--expect`, a `.check` file) reads
`OUTCOME.count` and `OUTCOME.share`, without parentheses, or
`OUTCOME.rate(<condition>)`, `.avg(<value>)`, `.sum`, `.min`, `.max`; `all.…`
is every row. `--expect` may be repeated.

Work in single commands, or the user is asked about each: one `dosi …` per
call, literal values, no shell variables, loops or `$(…)`. Write files with
Write, not `cat >`, and open the references below with Read. Give a run a
`--name`, so that its log is at a path you know
(`.dosi/run/<decision>/<name>`). Never write a script to read a log: `rows`,
`diff` and `check` show what it holds.

Five jobs. Do the one that was asked; say which step comes next, and stop there.

## 1. Design

When the user said which outcomes there are and when each applies, the design
is there: go to 2 and ask nothing. Otherwise work it out with them before you
build. They know their business and not what a decision is made of; you can
see the data and they cannot.

**Look first**, for a few queries and no longer: the metrics, the subject and
its properties, the latest day with data, and how the likely signals are
spread (`run_query`). Then you can ask about their case instead of about
decisions in general. When the model has no metric for what they want, say so
now, and what could stand in for it.

A decision knows what is in the data, and nothing else. What only the user
keeps track of (what they own now, whom they called last week) is not there,
and a decision that has to be told it each time cannot run by itself. Do not
offer such a design, nor pass such a list in as thresholds: judge each subject
by what the data says about it, and tell them which record would allow more.

**What has to be settled**, and who knows it:

| | |
|---|---|
| What will be done, and by whom | They do. It gives the outcomes: one for each thing that is done differently, one for "nothing to do". Two outcomes with the same action are one |
| How many they can handle each time, and which mistake is worse, missing one or raising one for nothing | They do. It sets the thresholds and the limits of a run |
| How they would see in a few weeks that it works | They do. It becomes the goal: a metric after the day, per outcome |
| How often it runs | They do, and often said it. It gives the period to look at |
| Which signals, and where the line is | You propose, from what each choice would have flagged |
| Who is left out; new ones; missing data | You propose, and tell them |

**Ask with AskUserQuestion** (without that tool, in one short numbered list),
in at most two rounds of at most four questions.

- First round, before you draft anything: what only they know, the first three
  rows of the table. Leave out what they have said.
- Second round, only when a choice would change who gets which outcome: draft
  the decision, try the choices on the latest day, and let each option say what
  it means there: "below 90% of target: 4 stores last week", "below 95%: 11".
- Give options they can pick, the one you recommend first, with the reason in
  a few words. Use their words: no field names, no parameters, no syntax.
- Never ask what the data can tell, what has an obvious answer, or whether to
  go on. "You decide" is an answer: take what you recommended, and say so.

Then build it right away. They judge a decision best by what it decides, not
by a plan of it.

## 2. Build

1. No `dosi/model.yaml` → the dosi-model skill first. A metric the rule needs
   and the model lacks → say so, and add it with dosi-model once the user
   agrees.
2. Look before writing: the metrics (`describe_metric`), the subject's
   properties (`describe_dataset`; with an ontology, `describe`), and the
   values a condition compares with (`select` a few rows: fields as
   `dataset.field`, ordered by the bare column; `run_query` a distribution).
   With an ontology, write the decision over its concepts, and use its derived
   subtypes instead of repeating their rule.
3. Read [references/decision-language.md](references/decision-language.md)
   once, then write it. Translate the rule as it was given:
   - Keep the order of the conditions: the first that holds wins.
   - Every threshold the user may want to move is a `param`, with the value
     they gave. Name the outcomes as they named them.
   - Give each outcome the arguments whoever acts on it needs (who, how much,
     why).
   - Missing data gets its own branch, unless the user said what it means.
   - Turn each stated limit on a run ("at most 15% critical") into `expect`.
     A limit over a stretch of days that a run of one day cannot judge is a
     line of `<name>.check`.
   - What only later data can tell ("did they come back within 30 days") is
     not in the decision. It is the goal: write it into `<name>.check`. A
     target over `all` rows is the same whatever the rule says: write it, and
     tell the user it cannot judge the rule without one per outcome.
4. The save is validated at once; fix what it reports. Then run it on a day
   with data and read the result: every branch reached for a reason, no
   subject lost, one subject by hand with `--key <field>=<value>`, which
   prints the values behind its outcome. Compare a value or two with
   `run_query`.
5. Show the decision so that it can be taken in at a glance:
   - what it decides, for whom, when, and what it says on the day you ran it;
   - a table of the outcomes: when it applies (in words), what is done and by
     whom, how many that day;
   - one subject as an example, with the values that decided it;
   - the goal it will be judged by, and from when that can be told;
   - what you settled that they did not say, a few words each, those first that
     they may want otherwise. Ask only what would change outcomes.
   Then offer to try other thresholds or to put it into production. Neither a
   program nor a schedule nor a production run belongs to building it.

**Python functions.** Use one only for what the language has no operator for
(a regression, a scorecard, a given formula with a loop). When the project
already has the function file, call it and leave it as it is. Running code is
the user's choice: `dosi decision run … --allow-program` asks them, and over
MCP it needs `DOSI_ALLOW_PROGRAM=true` in their environment. Say which file
will run.

## 3. Test

There is no separate backtest: run over past days, then compare.

1. Run the current version over the period: `--as-of <first>..<last> --every
   1w --name <short-name> --label <version>`. The range is as-of days; what a
   run reads before the first day must exist.
2. Try a candidate on the same values with `--replay <log>` and either
   `--param` or an edited copy (`--decisions`), under its own `--name` and
   `--label` (and `--allow-program` when it calls Python functions). A replay
   refused with `decision_replay_missing` asks for something the log was not
   read for: run that candidate on the warehouse instead.
3. `diff` the logs: which subjects moved, from what to what, at which branch.
   `show <name> --tree --log <log>` shows the counts on the tree and marks
   leaves nothing reached.
4. When the outcome of those days is already known, judge each version with
   the same lines: `check <log> <log> --expect-file …`.
5. `dosi decision runs <name>` is the record: every version (a digest of the
   rule and its functions), its labels, parameters, counts and expects. When
   asked to compare versions, start from it instead of running again.

Report one row per version: label, what changed, outcome counts, rows moved
from the base, each limit and goal with its value. Then the choice you
recommend and what it costs. Change the decision only when the user picks a
version.

## 4. Run

A run whose outcomes are used is a **production run**: one day, `--production`
(`production: true` over MCP and in Python), a `--label`. It is logged under
`.dosi/production/<name>` whoever makes it, and only those runs count in a
review. Never mark a trial as production, nor a backtest: a range is refused.

- **From a program or a schedule**: the templates in
  [references/running.md](references/running.md) — Python with the
  `dosi-engine` package, or any language through the CLI. The program takes
  the day as an argument, acts on the rows' outcomes and arguments, and fails
  when the run does.
- **Through MCP**: this plugin's server already offers the project's
  decisions. For another agent or a server of its own, write the
  configuration from the same reference.

Then prove it: run it once for the day the user names, and show the run that
`dosi decision runs <name> --production` lists for it. Run a production day
only when the user asked for one.

## 5. Review

Did production meet its goal, and what should change? Use production runs
only.

1. `dosi decision runs <name> --production`: which versions ran, for which
   days. None → say so; a backtest cannot stand in for them.
2. `dosi decision check .dosi/production/<name> --expect-file
   dosi/decisions/<name>.check --connection <c>` (`--today <day>` to judge as
   of another day, `--as-of <first>..<last>` for some of the days). The
   directory stands for all production runs, one line per version. No goal
   yet → take the user's, write it as lines, and say what it measures.
3. Read the counts with the value: `observed` rows out of those due,
   `pending` (too early to tell), `no value` (due, but nothing to measure).
   Say when few rows carry a verdict. Due goes by the calendar, not by the
   data: when the warehouse ends before `--today`, pass the day it reaches.
4. Find where a miss comes from: the same line for each outcome, then the
   rows behind it, `rows .dosi/production/<name> --outcome <NAME> --show
   <let> --show "<what the line reads, next N days included>" --connection
   <c>`.
5. Try each change before you suggest it: `run <name> --replay
   .dosi/production/<name> --param …` (or an edited copy with `--decisions`),
   then `check` production and the candidates together on the same lines, and
   `diff` them.
6. Report: the verdict per goal (value, target, rows behind it); why; then
   the suggested changes, each with the numbers its replay gave (the goal's
   value, or how many rows get each outcome where a replay cannot tell the
   value), what it costs and how sure you are. "Keep it" is a fine answer; a
   change you did not replay is an idea, not a suggestion: say so.

A replay shows how rows would have been sorted, not what acting otherwise
would have done: a loan that was refused has no repayment record, a customer
who got no offer was not influenced by one. Say it whenever a suggestion
depends on it, and propose a trial for what only acting can tell. Change the
decision only after the user agrees; then label the new version and test it as
in 3.

## When dosi refuses

The error names the line, the read and `candidates`; fix it from those and
rerun. `decision_program_unavailable`: the functions need the user's yes (see
above). `ontology_required`: do not pass `--model` by hand, or pass
`--mapping dosi/mapping.yaml`. `decision_grain`, `unknown_metric`,
`unknown_field`: use a candidate. `dosi_installing`: wait a few seconds and
rerun. Anything else after three tries: what happened / why / next step.
