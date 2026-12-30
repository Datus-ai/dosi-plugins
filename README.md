# Dosi plugins for coding agents

[中文](README.zh-CN.md) · [Dosi](https://dosi.datus.ai/) · [Studio](docs/studio-mcp.md)

Use Dosi’s semantic models, metrics, ontology and decision rules in Claude Code, Codex or DeepSeek Harness. Each session owns a local `dosi-server`. The host exposes its MCP tools to the agent and uses the same process’s private HTTP API for status, validation and views.

## Installation

This branch needs a Dosi distribution with native skills and `--local-http`. The plugin requires Python 3.9 or later on macOS or Linux. Choose one host.

| Host | Install the plugin | Setup host name |
|---|---|---|
| Claude Code | `/plugin marketplace add Datus-ai/dosi-plugins` then `/plugin install dosi@dosi-plugins` | `claude` |
| Codex | `codex plugin marketplace add Datus-ai/dosi-plugins` then `codex plugin add dosi@dosi-plugins` | `codex` |
| DeepSeek Harness | `dsh plugin --profile web add github:Datus-ai/dosi-plugins` with pnpm installed | `dsh` |

Use the plugin’s **dosi-setup** guide. From the trusted plugin installation, run `bin/dosi-setup <host> install` to use the official installer, or `register` to connect an existing distribution. Reload the host and reconnect Dosi. If the available distribution lacks the local API, install a matching build before continuing. The plugin performs no project migration.

The shared guides live in the Dosi data directory. Registration links them under `~/.claude/skills` or `~/.agents/skills`. DSH registers them directly. Use `upgrade` to update and `remove` before disabling or uninstalling to clear this host’s links. Conflicting user files are left in place. The shared installation and other hosts remain available.

If the host asks to trust plugin hooks, review the installed commands before enabling them. A new Codex installation may list the MCP tools and guides while hooks are still untrusted. Message actions and edit feedback need active hooks. When a host cannot confirm a write, leave it disabled. Do not grant automatic approval to `run_decision`.

Codex uses its own MCP approval dialog for decision runs. Choose the single-use option for a single recording. Claude Code requests confirmation in its pre-tool hook.

## Workspace and connections

After an edit, the host can report `project_validation`. The rules in `validated_decisions` passed a static check. The MCP tool `validate` checks semantic models alone. If the host provides no project feedback, decision validation remains unconfirmed. A trial or run is needed to observe branch outcomes.

Use a project root containing `subject/semantic_models/<source>/`, `subject/ontology/` and `decisions/`. Dosi chooses the defaults. Hosts may override model, ontology, decision, connection, record and build paths independently with `DOSI_MODEL`, `DOSI_ONTOLOGY`, `DOSI_DECISIONS`, `DOSI_CONNECTIONS`, `DOSI_RECORDS` and `DOSI_BUILD_DIR`. Reconnect after changing paths or grants.

Use an existing connection or follow **dosi-connect** in chat. A trusted host action can discover local files or dbt and Cube profiles, probe a candidate, and save it with confirmation. In Claude Code and Codex, type `dosi connect list`, `dosi connect discover` or `dosi connect test {"name":"<source>"}` as a message. In DSH use `/dosi-connect` with the same actions. Pass only non-sensitive settings and variable names. Never paste a password. A save requires `"confirm":true` and a successful probe. If the host cannot identify the session, configure the connection locally and reconnect.

## Using the model

- Use `dosi-query` for metric definitions, records and queries, and `dosi-attribution` to explain changes. The host shows the original MCP response. Where the model lacks a table, use separately authorized database discovery or provide its schema.
- Use `dosi-modeling` and `dosi-ontology` for edits. The host manages file permissions, diffs and undo. Validation reports model and decision problems separately.
- Claude Code provides `/dosi metrics` and `/dosi lineage [metric]`. Codex accepts `dosi metrics` and `dosi lineage [metric]` through its prompt hook. With several models, add `model=<id>` from `dosi status`. DSH offers the model selector and lineage in the right sidebar. The HTML embeds the full selected model and can be saved offline. Treat it as private.
- Use `dosi-decision` for rules, authorized runs and review. The DSH sidebar compares two parameter choices on the same inputs without saving a run. A historical trial does not query again. A dated trial queries the selected model’s source. Every MCP `run_decision` call writes a record. Program execution needs explicit permission. For a trusted Codex registration, `bin/dosi-check-mcp <name>` checks stdio connectivity and tool discovery only.

## Local testing

Use a built distribution. Set `DOSI_DEV_BIN_DIR` to its program directory and `DOSI_SKILLS_DIR` to its complete skill tree for development tests. Leave the development override unset for a real installation. Run `sh tests/hooks.sh`, `python3 -m unittest discover -s tests` and `claude plugin test .`. DSH tests use `DSH_DIR`, Node and pnpm. Run `node tests/dsh_e2e.mjs` and `node tests/dsh_page.mjs`. The latter needs `PLAYWRIGHT_DIR`, `CHROME`, a DuckDB CLI and a Python installation that accepts the temporary test CA. Both tests install the packed plugin into a temporary home.

## Connect Datus Studio (optional)

Local Dosi works without a Studio account. In DeepSeek Harness, sign in on the
Dosi sidebar. Codex and Claude Code can also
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
