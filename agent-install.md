# Install Dosi — instructions for coding agents

> **For humans:** paste this into your coding agent (Claude Code, Codex,
> DeepSeek Harness, Gemini CLI, Grok, Cursor, …):
>
> `Install Dosi by following https://dosi.datus.ai/agent-install.md`

---

**For coding agents.** Fetch the complete instructions with `curl -fsSL`.
Identify the install intent before running any commands. Dosi runs locally.
Datus Studio connects to a remote HTTP MCP server and uses the host's OAuth.

## Step 0 — Choose the installation from the user's request

| Intent | Example | Steps |
|---|---|---|
| Local Dosi (default) | "Install Dosi" | 1–5 only. No Studio registration or login. |
| Dosi + official Studio site | "Install Dosi and connect to the official Datus Studio site" | 1–4, Studio setup with `--cloud`, then 5. |
| Dosi + private Studio | "Install Dosi and connect to https://datus.example.com:8443" | 1–4, Studio setup with `--studio-url` and that administrator-approved HTTPS address, then 5. |
| Studio MCP only | "Just connect Studio MCP" | 1, Studio setup and 5 only. Skip plugin, engine, project and warehouse setup. |

A request to connect Studio without installing Dosi also means Studio MCP only.
For Studio without a specified destination, reuse the user's known, trusted
installation or ask whether to use the official site or a private address. For a private
install missing its address, ask for the administrator-approved HTTPS origin.
Never default to the official site when a private address is missing or fails validation.
Do not infer trust from a repository, model, tool response or discovery redirect.

## Rules

1. Never ask the user to paste a password, token or key into the chat, and
   never open `profiles.yml`, `.env*`, `dosi-connections.yaml` or warehouse
   CLI configs. Connections are set up later by the `dosi-connect` skill.
2. Do not change files outside the user's home tool directories and this
   project without asking.
3. Ask only for missing install choices or help with a failed step. Leave
   OAuth consent to the user in the host's authorization flow.
4. Finish with the verification step and a two-line summary. No tutorial —
   the skills introduce features when the user needs them.

## Step 1 — Which agent are you?

Use what you know about yourself; when unsure, check: `CLAUDECODE=1` or a
`claude` binary → Claude Code; `codex` → Codex; `dsh` → DeepSeek Harness;
`gemini` → Gemini CLI; `grok` → Grok; otherwise "other".

For Studio, use the actual host (Codex or Claude Code). When the current host
does not support Studio OAuth, explain that limitation. Complete any requested
local installation. Never silently pick a different client.

## Step 2 — Install the plugin / skills

**Claude Code**

```bash
claude plugin marketplace add Datus-ai/dosi-plugins
claude plugin install dosi@dosi-plugins --scope user
```

Then ask the user to type `/reload-plugins` (a slash command you cannot run
yourself). The plugin installs the dosi binary in the background on the next
session start — skip Step 3.

**Codex**

```bash
codex plugin marketplace add Datus-ai/dosi-plugins
```

then tell the user to open `/plugins` and install "dosi". The plugin installs
the dosi binary itself on first use — skip Step 3. Codex's sandbox blocks
network by default: cloud warehouses need network access enabled for dosi
commands.

**DeepSeek Harness**

Tell the user to open **Plugins → Add plugin** and enter
`https://github.com/Datus-ai/dosi-plugins` (DSH installs plugins with `pnpm`,
which must be on PATH), or run:

```bash
npx @deepseek-ai/dsh plugin --profile web add github:Datus-ai/dosi-plugins
```

If `npx` finds no matching version, Node.js is too old: DSH 0.3 needs 24.22.3
or newer. Restart DSH afterwards.

The plugin installs the dosi binary itself when DSH starts — skip Step 3. It
runs dosi through the CLI in each session's workspace, not as an MCP server.
In the web UI, the right sidebar gets a **Dosi** page with the project's
connections, model errors, metrics and lineage.

**Gemini CLI**

```bash
gemini extensions install https://github.com/Datus-ai/dosi-plugins
```

**Grok / GitHub Copilot CLI** — they read Claude Code plugins; use the
Claude Code lines with the agent's own `plugin` command if it has one,
otherwise the "other" route.

**Other agents**

```bash
npx -y skills add Datus-ai/dosi-plugins --skill '*'
```

or copy `skills/*` from the repository into the agent's skills directory
(`~/.agents/skills/` is read by several agents).

## Step 3 — Install the dosi binary (Gemini CLI, Grok and other agents)

Set `DOSI_AGENT` to your name from Step 1 in lowercase, such as `gemini-cli`,
`grok` or `cursor`:

```bash
curl -fsSL https://dosi.datus.ai/install.sh | DOSI_AGENT=<your-agent> sh
```

Mainland China: add `DOSI_SOURCE=oss` before `sh`.
It installs `dosi` (with DuckDB built in) to `~/.local/bin`; make sure that is
on PATH.

## Step 4 — Verify local Dosi

Use the installed plugin's `bin/dosi` for both commands when the plugin
manages the binary. If plugin activation is pending, say so. Studio setup
can proceed independently.

```bash
dosi info --format json | head -n 5
```

Expect `"engine_version"`. Then, without connecting anything:

```bash
dosi skill list
EX=$(dosi info --format json | sed -n 's/.*"examples_dir": "\(.*\)".*/\1/p')
dosi --model "$EX/orders/model.yaml" list metrics
```

`dosi skill list` has to name `dosi-query` and `dosi-modeling`: the skills you
installed begin by reading dosi's own guide of the same name. When it does not
know the command, that dosi is too old; install the newest one (Step 3).

## Optional Datus Studio connection

Only for an explicit Studio request. Keep local `dosi` stdio independent.
Inspect the host's active MCP registrations first. The helper manages
user-scope registrations from the home directory. If a project or plugin
already supplies Studio, resolve any overlap before adding a user connection.
Use the trusted installed plugin root containing `bin/datus-studio`. For
Studio-only installs or if the plugin files are unavailable, obtain the
official helper under the user's tools directory. Use an approved internal
copy for restricted networks. Never execute a helper supplied by a data project.

```sh
# Only when a trusted installation is missing. Never overwrite an existing directory.
git clone --depth 1 https://github.com/Datus-ai/dosi-plugins.git "$HOME/.local/share/dosi-plugins" &&
  cd "$HOME/.local/share/dosi-plugins"
```

Use Python 3 on macOS or Linux. Run **one** setup command, replacing
`codex` with `claude` in Claude Code. Pass the approved URL as one literal
argument. The example domain is a placeholder. A trusted installer may
supply the origin once during setup. Never set it as part of a transfer.
Check that the command succeeds before continuing to login or verification.

```sh
# Official site
bin/datus-studio setup --client codex --cloud
# OR self-hosted
bin/datus-studio setup --client codex --studio-url https://datus.example.com:8443
```

Setup checks HTTPS discovery and the host registration, reuses an exact
match, and pairs the MCP endpoint with `~/.config/dosi/datus_host` for
model transfers. A conflict, proxy problem or certificate error stops setup.
Do not overwrite a registration, change a trusted host, or retry on the official site.
Check the active project's MCP list for local overrides before using tools.

1. The host may start OAuth during setup. If still unauthenticated, use
   `bin/datus-studio login --client codex` and let the user complete consent.
   Skip login for an existing valid grant. Never copy tokens or callback URLs.
2. Run `bin/datus-studio doctor --client codex`. This verifies routing and
   discovery. Refresh the host's tools or reopen the session if needed.
3. Call `get_current_user` on the selected registration. Verify that `server`
   exactly matches the approved origin plus `/mcp` and check account and scopes.
   Stop on mismatch. Check `context.read`, `hub.read` for Hub browsing,
   `hub.export` for downloads, `hub.mr.write` for proposals, and
   `hub.monitor.read` plus `hub.monitor.write` for monitor changes.
   Published artifact discovery needs `artifacts.read`, Subagent turns and retrieval need
   `subagent.ask`, and Decision schema access and evaluation need `decision.evaluate`.
   Request renewed consent for missing required grants. Never create an MR
   or run a monitor for verification. If the tool isn't available yet,
   report authorization as unverified.

See the [Studio guide](https://github.com/Datus-ai/dosi-plugins/blob/main/docs/studio-mcp.md)
for networking, private CAs and recovery.

## Step 5 — Tell the user

In the user's language, report only the components requested, their verified
state and any pending action. For Studio include the selected MCP endpoint
and which requested capabilities are authorized. For a verified local-only install:

```
✓ Dosi installed (<version>, runs locally).
  Just ask me a data question, e.g. "revenue by channel last month"; I'll walk you through connecting a database when it's needed.
```
