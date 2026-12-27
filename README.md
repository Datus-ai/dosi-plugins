# Dosi plugins for coding agents

**English** | [简体中文](README.zh-CN.md)

[Dosi](https://dosi.datus.ai) is a local data semantic layer built on Apache
Ossie (formerly OSI). This repository holds its plugins for coding agents.
Claude Code, Codex and DeepSeek Harness each have a plugin of their own; other
agents use the same skills. From inside the agent you can:

- connect to your warehouse or a local file
- build a semantic model with reusable metrics
- ask questions, answered from those metrics (with the SQL when you ask)
- see how a metric is computed and where its data comes from
- turn a recurring judgement into a decision: a rule over your metrics
- build an ontology, once your questions need one

| | Claude Code | Codex | DeepSeek Harness | Other agents |
|---|---|---|---|---|
| Install | [plugin](#claude-code) | [plugin](#codex) | [plugin](#deepseek-harness) | [one sentence](#other-agents) |
| Skills | yes | yes | yes | yes |
| How the agent runs dosi | MCP tools | MCP tools | command line | command line, or [MCP](https://dosi.datus.ai/agents/mcp-server/) if you set it up |
| dosi installed for you | yes | yes | yes | by the agent, as it follows the guide |
| Model checked after every edit | yes | yes | yes | by the skills' own rules |
| Beside the conversation | [status line, `/dosi`, lineage pane](#claude-code-status-pane-and-result-tables) | no | [Dosi page](#deepseek-harness-the-dosi-page) | no |

Local analysis runs on your machine. You can also connect to Datus Studio
for shared metric definitions, model reviews and scheduled alerts.

## Install

The three plugins download the newest dosi release in the background the first
time they start (about 10 seconds), so there is nothing else to install. Later,
say "upgrade dosi" in the conversation to move to a newer release; the plugin
also mentions one when it is out.

### Claude Code

Type at the Claude Code prompt:

```
/plugin marketplace add Datus-ai/dosi-plugins
/plugin install dosi@dosi-plugins
```

Then run `/reload-plugins`, or start a new session.

On Claude Code 2.1.275 or later, one line does both steps:
`/plugin install dosi --marketplace Datus-ai/dosi-plugins`. From a shell, run
`claude plugin install dosi --marketplace Datus-ai/dosi-plugins`.

### Codex

```bash
codex plugin marketplace add Datus-ai/dosi-plugins
codex plugin add dosi@dosi-plugins
```

Or, after the first command, open `/plugins` in Codex and install **dosi**.
Codex's sandbox blocks the network by default: allow it for the session before
you connect a cloud warehouse. Local files need nothing.
[More about Codex](https://dosi.datus.ai/agents/codex/)

### DeepSeek Harness

In the web UI, open **Plugins → Add plugin** and enter
`https://github.com/Datus-ai/dosi-plugins`. Or from a shell:

```bash
npx @deepseek-ai/dsh plugin --profile web add github:Datus-ai/dosi-plugins
```

Both need `pnpm` on your `PATH`. Restart DeepSeek Harness to load the plugin.
[More about DeepSeek Harness](https://dosi.datus.ai/agents/deepseek-harness/)

### Other agents

Say this to Gemini CLI, Cursor, OpenCode, Grok, or any other agent:

> Install Dosi by following https://dosi.datus.ai/agent-install.md

The agent installs dosi and the skills in the way that agent supports.

## Connect Datus Studio (optional)

Local Dosi works without a Studio account. In DeepSeek Harness, sign in on the
[Dosi page](#deepseek-harness-the-dosi-page). Codex and Claude Code can also
connect to a remote Studio HTTP MCP server. Choose one prompt.

**Official site** (requires a Studio site with MCP enabled)

> Follow https://dosi.datus.ai/agent-install.md to install Dosi and connect to the official Datus Studio site.

**Self-hosted** — replace the example with your administrator's HTTPS address.

> Follow https://dosi.datus.ai/agent-install.md to install Dosi and connect to our Studio at https://datus.example.com:8443.

**Studio only** — skip the local engine and database setup.

> Follow https://dosi.datus.ai/agent-install.md to connect only the Studio MCP server at https://datus.example.com:8443.

Complete OAuth in your client. Ask “Which Studio account and server am I
connected to?” Then try these requests.

| Task | Example |
|---|---|
| Discover resources | Which workspaces, projects and data sources can I access? |
| Understand metrics | How is total revenue defined? Show its upstream dependencies. |
| Collaborate on models | Download the orders model, add orders per customer and preview a merge request. |
| Manage monitoring | Show active alerts and explain what triggered each one. |

The plugin keeps the local `dosi` MCP server separate. Downloads and proposals
use the selected Studio for file transfers. Querying a downloaded model
locally still needs a local data connection.

[Studio MCP setup, permissions, proxy routes and troubleshooting](docs/studio-mcp.md)

## Tutorial: from zero to ontology in 10 minutes

The steps are the same in every agent. Put the sample dataset (200k orders, with
customers and products) in an empty folder:

```bash
mkdir dosi-try && cd dosi-try
curl -fsSLO https://dosi.datus.ai/orders-200k.duckdb
```

Start your agent in that folder, or open a session on it in DeepSeek Harness,
and type each prompt below in order. The times were measured in Claude Code;
other agents and models differ.

### 1. Connect, about 10 s

> Connect to my data

The plugin finds `orders-200k.duckdb` and connects with no questions.
Expected: a one-line confirmation that the `local` connection
(duckdb, `orders-200k.duckdb`) is up.

With your own data, this is where it detects your dbt project or Cube
`.env` and asks which connection to use (see [Your own data](#your-own-data)).

### 2. Build a semantic model, about 2 min

> Build a semantic model for this data

The agent reads the schema, writes the model in `subject/semantic_models/local/`
(Apache Ossie) and validates it. Expected: 3 datasets, 2 relationships and about 9 metrics.
You then get **at most three questions** about business meaning, for
example "should revenue include cancelled orders?". Each comes with a
recommended answer; pick one or say "use the recommendations".

### 3. Ask with metrics, about 15 s

> What is revenue by region and month?

Expected: a one-sentence answer, a table, and a one-line footer with the
source and row count. Ask follow-ups freely: "only north", "by week",
"month over month?", or "show me the SQL".

### 4. See how a number is computed, about 15 s

> How is revenue calculated?

Expected: a lineage tree in the chat (table → dataset → metric). Ask for a
lineage page to get the full graph as a self-contained HTML file. In Claude Code,
`/dosi lineage revenue` opens it in a pane; in DeepSeek Harness, open the metric
on the Dosi page.

### 5. Ask for records, about 20 s

> List the 10 largest orders with customer region and product category

Expected: row-level results, with joins chosen for
you. Then try another entity question:

> Which customers order the most?

### 6. Build an ontology, about 1.5 min

An ontology names the business entities behind the data and how they relate,
so that you can ask by business concept. Say:

> Build an ontology over this model.

The assistant writes two files in `subject/ontology/`, in the
conversation, with the concepts Customer, Order and Product and their links,
validates them, and asks only if something is genuinely ambiguous. After a few
questions across entities it may also suggest one itself.

### 7. Ask by business concept, about 20 s

> In each product category, which region's customers buy the most?

Expected: the answer is computed through concept paths such as
`Order.placed_by.region` and `Order.purchases.category`, which you can
reuse in later questions.

## Decisions: rules over your metrics

Some questions come back every week and end in an action, not in a number:
which of these needs someone, and what should they do? A **decision** answers
them the same way every time. It gives each store, customer or item exactly
one outcome as of a day, from the metrics and its own properties, and keeps
every run, so that you can see later whether it worked and change it. Say each
of these in your own words:

| You say | What happens |
|---|---|
| "Some stores are slipping. I want someone to look at the right ones every week" | Looks at your data, then asks a few questions with answers to pick from: who acts on it, how many they can handle, how you would see that it works. Each choice says what it would have flagged last week. Then it builds the decision |
| "Every Monday, give each store a verdict: below 90% of target three weeks in a row is critical, …" | Builds it as you said, runs it on a day, and shows the outcomes, an example and what will show later whether it works |
| "Compare 85% and 95% over the last seven Mondays" | Runs the versions over those days and shows, side by side, the outcomes, the ones that moved and what changed in the rule. The decision stays as it is until you pick one |
| "Put it into production: a script for the scheduler, and an MCP config for our other agent" | Writes both and makes the first production run. Every production run is on record, whichever way it was made |
| "It has been live for six weeks. Did it reach its target, and what should change?" | Judges what production decided by what happened afterwards, tries each change on those same days before suggesting it, and says what past data cannot tell |

A rule may call your own Python functions, such as a scorecard. They run only
after you say yes: each time on the command line, or once for the session with
`DOSI_ALLOW_PROGRAM=true` in your environment, which the MCP server needs too.

The language and the commands are documented in
[Decisions](https://dosi.datus.ai/reference/decisions/).

## What each agent adds

Every step above works the same without these.

### Claude Code: status, pane and result tables

The plugin draws its own interface. None of it changes what Claude reads.

- **Status line**: the live state of the project, for example
  `dosi: duckdb:local · 3 datasets · 8 metrics · ontology 3`. It updates after
  every dosi command and every edit of a model or an ontology, and stays empty in a
  project with no connection and no model.
- **`/dosi`**: the connection, the models and whether they validate,
  counts of datasets and metrics, the ontology, and the next
  step. `/dosi metrics` lists every metric with its description, as a tree
  when the metrics are filed in business directories.
- **`/dosi lineage [metric]`**: opens a lineage pane. In the terminal it
  draws a tree, either what a metric is computed from or what depends on a
  table. In Claude Code Desktop it also draws the full graph with the
  selected path highlighted. Press `h` to write the HTML page as well.
- **A band above the prompt**, only when there is something to act on:
  the model has validation issues, or there is data in the folder but no
  connection yet.
- **Result rows**: a `dosi … --format json` result shows as a table, with
  the source and row count underneath and the SQL one click away. A failed
  command shows as the error, its cause and what to try next.

### DeepSeek Harness: the Dosi page

In the web UI, open the right sidebar and choose **Dosi**. It shows the current
project's connections, its models, errors in them, and every metric and dataset with its
definition and where it comes from. With decisions, it draws each one as a tree
and lets you try other parameter values; with an ontology, it lists the business
concepts and their links. It updates when the model changes. Its **Datus Studio**
section sets the [Studio address](docs/studio-mcp.md#deepseek-harness), shows who is
signed in, and signs in, out or with another account.

![The Dosi page in DeepSeek Harness: connections, the model, and the definition and lineage of a metric](dsh/intro.webp)

### Codex: read-only tools

dosi's MCP tools are marked read-only, so Codex can call them without asking, in
`codex exec` too. The exception is the one that runs a decision, which records
each run. `/mcp` lists them. Codex gets the complete list from the start; a tool
that needs an ontology or a decision says so while the project has none.

## Your own data

Start your agent in your project folder and just ask a data question. The
plugin behaves the same way as in the tutorial, with one difference in
step 1:

| What the folder has | What step 1 does |
|---|---|
| a dbt project (`dbt_project.yml`, `~/.dbt/profiles.yml`) | Converts your profiles with `dosi migrate conf` and asks which target to use. The project's current target is recommended |
| a Cube `.env` | Converts the `CUBEJS_DB_*` settings the same way |
| `.duckdb` / `.sqlite` files | Connects directly, as in the tutorial |
| nothing | Asks where your data lives (only what you have not said already), then writes the connection |

The agent never asks for your passwords. For a password it writes a `${NAME}`
placeholder and asks you to fill it in yourself: replace it in
`dosi-connections.yaml` (git-ignored; a plain password there is fine), or put
`NAME=...` in `~/.config/dosi/secrets.env`. The next call picks it up, no
restart. Browser-SSO logins (`authenticator: externalbrowser`) are not
supported yet; use key-pair auth or a password instead.

The skills tell the agent never to open the files that hold connections and
passwords: dosi reads them. That is an instruction, not a lock. To have Claude
Code refuse to read them, add rules to `~/.claude/settings.json`:

```json
{"permissions": {"deny": ["Read(**/dosi-connections.yaml)", "Read(~/.config/dosi/secrets.env)", "Read(**/.env)"]}}
```

## What's inside

| Part | What it does |
|---|---|
| [`skills/datus-semantichub`](skills/datus-semantichub/SKILL.md) | Explore Studio metrics and lineage, download models and submit changes for review |
| [`skills/datus-monitor`](skills/datus-monitor/SKILL.md) | Manage Studio monitors, inspect observations and acknowledge alerts |
| [`skills/datus-artifacts`](skills/datus-artifacts/SKILL.md) | Discover published Subagents and Decisions, ask follow-ups and evaluate decisions |
| `bin/datus-studio` | Set up and verify the optional Studio connection and manage host OAuth |
| `skills/dosi-connect` | Connects to a warehouse or local file. Converts dbt / Cube settings with `dosi migrate conf`. You fill in passwords yourself, outside the chat |
| `skills/dosi-modeling` | Builds and changes the semantic models (Apache Ossie), and checks them against your SQL and reference numbers |
| `skills/dosi-query` | Answers with metrics and records, or gives the SQL |
| `skills/dosi-attribution` | Explains why a metric changed: over its formula, and over regions, products or customers |
| `skills/dosi-view` | Shows metric lineage and the ontology graph, in the chat and as a local HTML page |
| `skills/dosi-ontology` | Builds an ontology and answers questions by business concept |
| `skills/dosi-decision` | Writes decisions over the metrics, compares their versions, puts them into production and reviews how they turned out |
| `skills/dosi-upgrade` | Says which dosi runs and installs a newer release when you ask. If the release changes the model file format, it checks your files first, backs them up and shows what changed. Also moves the files of a project out of the old `dosi/` folder |
| `agents/dosi-modeler`, `agents/dosi-ontologist` | Run modeling or ontology building in the background, when you ask for that |
| `hooks/` | Installs the newest dosi release, tells the agent where the project stands, validates every model edit, and lets those of dosi's commands through without a prompt that only read (Claude Code). They do nothing in projects without dosi. `register.tsx` is the Claude Code interface: status line, `/dosi`, the band, the lineage pane and result tables |
| `bin/dosi` | Runs the dosi release the plugin installed: the newest one on first use, never one older than `DOSI_MIN_VERSION`. Say "upgrade dosi" (`bin/dosi-upgrade`) to install a newer one |
| `bin/dosi-check-mcp` | Starts the dosi-server an MCP configuration names and says whether it could decide, or what is missing |
| `.claude-plugin/`, `.codex-plugin/`, `dsh/` | What each agent loads: the Claude Code and Codex manifests, and the DeepSeek Harness plugin with its **Dosi** page. All three share the skills and the checks above |

How a query, a model, an ontology or a decision is written is not in these
skills: they send the agent to the guides that dosi ships (`dosi skill list`),
and dosi's tools describe themselves. So a newer dosi is enough for the agent to
learn what is new in it.

### Files it creates in your project

```
subject/
├─ semantic_models/
│  └─ <data source>/       # named like its connection
│     └─ <model>.yml       # Apache Ossie semantic model: commit it
└─ ontology/               # only once you build an ontology: commit it
decisions/
└─ <name>/                 # only once you write a decision: the rule, its functions, its goal: commit it
.dosi/                     # a record of every decision run, with the data it read: added to .gitignore, keep it for reviews
dosi-connections.yaml      # generated connections; may hold secrets, so it is added to .gitignore
```

[Datus](https://docs.datus.ai/) keeps models, ontologies and decisions in the same
folders, so one project can be opened with either.

**A project from an earlier version of this plugin** has them in `dosi/`, where
nothing reads them any more. Open it and ask a data question, or say "move my
dosi files": the agent shows which file goes where and copies them once you
agree. The originals stay until you remove them.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Claude Code: `Plugin "dosi" not found in any marketplace` | Your Claude Code is older than 2.1.275. Use the two-line install above |
| `dosi_installing` | The first binary download is still running. Wait a few seconds; the agent retries on its own |
| Codex: `network_blocked` | Network access is off for the session. Allow it, then ask again |
| Codex: no `dosi` server in `/mcp` | The first download had not finished when the session started. Start a new session |
| DeepSeek Harness: **Add plugin** fails | `pnpm` is not on the `PATH` it runs with. Install it, then try again |
| DeepSeek Harness: no **Dosi** in the right sidebar | The plugin is older than the page. Run the `add` command again, then restart |
| `install_failed` behind a restricted network | Set `DOSI_SOURCE=oss` (Aliyun mirror), or `DOSI_SOURCE=cloudflare`, then start a new session |

### Update and uninstall

| Agent | Update the plugin | Uninstall |
|---|---|---|
| Claude Code | `claude plugin marketplace update dosi-plugins`, then `claude plugin update dosi@dosi-plugins` | `/plugin uninstall dosi@dosi-plugins`, which also removes the downloaded binary |
| Codex | `codex plugin marketplace upgrade dosi-plugins`, then `codex plugin add dosi@dosi-plugins` | `codex plugin remove dosi@dosi-plugins` |
| DeepSeek Harness | Run the `add` command again, then restart | `npx @deepseek-ai/dsh plugin --profile web remove dsh-plugin-dosi` |

## Privacy

Local Dosi connects to the data sources you choose. Local analysis does
not require sending models or results to Studio. With Studio enabled,
remote tool requests go to your chosen server, model submissions upload the
selected definition, and monitor queries run in Studio. The host manages
OAuth. Your coding agent's own data policies still apply.

The installer can report installation metadata. Set `DOSI_NO_TELEMETRY=1`
to disable that report.

## License

Copyright (c) 2025-present DatusAI, Inc.

The plugin code in this repository is licensed under [Apache-2.0](LICENSE). The
plugin downloads and runs the dosi engine, which is licensed separately under
the [Elastic License 2.0](https://github.com/Datus-ai/dosi-dist/blob/main/LICENSE).
