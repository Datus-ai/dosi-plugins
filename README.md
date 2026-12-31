# Dosi plugins for coding agents

[中文](README.zh-CN.md) · [Dosi](https://dosi.datus.ai/) · [Studio](docs/studio-mcp.md)

Use Dosi’s semantic models, metrics, ontology and decision rules in Claude Code, Codex or DeepSeek Harness. Agents use Dosi through MCP. The DeepSeek Harness sidebar uses the same local server's HTTP API.

## Installation

Tell your agent “Install Dosi by following https://dosi.datus.ai/agent-install.md” or install the plugin directly. The plugin requires macOS or Linux, Python 3.9+, curl and tar.

| Host | Install the plugin | Host name |
|---|---|---|
| Claude Code | `/plugin marketplace add Datus-ai/dosi-plugins` then `/plugin install dosi@dosi-plugins` | `claude` |
| Codex | `codex plugin marketplace add Datus-ai/dosi-plugins` then `codex plugin add dosi@dosi-plugins` | `codex` |
| DeepSeek Harness | `dsh plugin --profile web add github:Datus-ai/dosi-plugins` with pnpm installed | `dsh` |

Enable the plugin and reload the host. It reuses Dosi 0.2.5 or later with its six native skills. On a fresh machine it runs the official installer. If the terminal can only write to the project, run the install commands in your own terminal and reopen the host.

Claude Code and Codex link the shared skills into `~/.claude/skills` and `~/.agents/skills` respectively. DSH loads them directly. Existing user files are preserved. Check for `dosi-connect` and the MCP tool `list_metrics`. A missing Dosi is downloaded in the background. Until that is done the `dosi` server shows as failed, with the reason in `/mcp` (Claude Code), F2 (Codex) or the sidebar (DSH). Then run `/reload-plugins` in Claude Code or start a new Codex session. The DSH sidebar becomes ready by itself.

From the installed plugin directory, run `bin/dosi-setup <host> upgrade` to update the shared installation explicitly. A version below the minimum is replaced at launch if the official installer placed it, and otherwise reported with the command to run. Before uninstalling, use `bin/dosi-setup <host> remove` to unregister only that host's links.

## Workspace and connections

Use a project root containing `subject/semantic_models/<source>/`, `subject/ontology/` and `decisions/`. Dosi chooses the defaults. Hosts may override model, ontology, decision, connection, record and build paths independently with `DOSI_MODEL`, `DOSI_ONTOLOGY`, `DOSI_DECISIONS`, `DOSI_CONNECTIONS`, `DOSI_RECORDS` and `DOSI_BUILD_DIR`. Reconnect after changing paths or grants.

Ask the agent to use an existing connection or follow **dosi-connect**. You can also [configure a connection locally](https://dosi.datus.ai/connectors/) and run `dosi --project . connection test <name>`. DSH supports `/dosi-connect`. Keep passwords out of chat and specify only local environment variable names.

## Using the model

- Use `dosi-query` for metric definitions, records and queries, and `dosi-attribution` to explain changes. The host shows the original MCP response. Where the model lacks a table, use separately authorized database discovery or provide its schema.
- Use `dosi-modeling` and `dosi-ontology` for edits. The host manages file permissions, diffs and undo. Validation reports model and decision problems separately.
- Ask for validation after editing. MCP `validate` checks semantic models. Use `dosi --project . validate` to include decision rules.
- Open lineage in the DSH sidebar or run `dosi lineage view --model <file> --no-open` for offline HTML. The file contains the full model. Keep it private.
- Use `dosi-decision` for rules, authorized runs and review. The DSH sidebar compares two parameter choices on the same inputs without saving a run. A historical trial does not query again. A dated trial queries the selected model’s source. Every MCP `run_decision` call writes a record. Approval follows host settings. Program execution needs explicit permission. For a trusted Codex registration, `bin/dosi-check-mcp <name>` checks stdio connectivity and tool discovery only.

## Local testing

Use a built distribution. Set `DOSI_DEV_BIN_DIR` to its program directory and `DOSI_SKILLS_DIR` to its complete skill tree for development tests. Leave the development override unset for a real installation. Run `python3 -m unittest discover -s tests`, `python3 tests/project_mcp.py` and `claude plugin validate .`. DSH tests use `DSH_DIR`, Node and pnpm. Run `node tests/dsh_e2e.mjs` and `node tests/dsh_page.mjs`. The latter needs `PLAYWRIGHT_DIR`, `CHROME`, a DuckDB CLI and a Python installation that accepts the temporary test CA. Both tests install the packed plugin into a temporary home.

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
