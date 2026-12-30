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
| Local Dosi (default) | "Install Dosi" | Steps 1 and 2. No Studio registration or login. |
| Dosi + official Studio site | "Install Dosi and connect to the official Datus Studio site" | Steps 1 and 2, Studio setup with `--cloud`, then verification. |
| Dosi + private Studio | "Install Dosi and connect to https://datus.example.com:8443" | Steps 1 and 2, Studio setup with `--studio-url` and that administrator-approved HTTPS address, then verification. |
| Studio MCP only | "Just connect Studio MCP" | Step 1, Studio setup and verification. Skip plugin, engine, project and warehouse setup. |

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
4. Summarize the verified installation and any steps that remain.

## Step 1 — Which agent are you?

Identify the current host from the active session. If uncertain, ask which
host to configure. Install only for the requested host.

For Studio, use the actual host (Codex or Claude Code). When the current host
does not support Studio OAuth, explain that limitation. Complete any requested
local installation. Never silently pick a different client.

## Step 2 — Install the plugin and Dosi

Use the host's plugin manager. Reuse an existing trusted registration.
The plugin needs Python 3.9+, curl and tar on macOS or Linux. It uses the
shared Dosi installation. For the mainland China mirror, set `DOSI_SOURCE=oss`
in the host environment before launch.

The marketplace and plugin manager write outside the project. If needed,
request one-time permission for the install commands. If the host cannot
grant it, provide the remaining commands for the user's own terminal and
ask them to reopen the host. Leave sandbox settings unchanged.

**Claude Code** (host name `claude`)

```sh
claude plugin marketplace add Datus-ai/dosi-plugins
claude plugin install dosi@dosi-plugins --scope user
```

**Codex** (host name `codex`)

```sh
codex plugin marketplace add Datus-ai/dosi-plugins
codex plugin add dosi@dosi-plugins
```

If the second command is unavailable, have the user install **dosi** in
`/plugins`. Adding the marketplace alone does not activate it.

**DeepSeek Harness** (host name `dsh`)

With pnpm available, install into the active profile (web by default).

```sh
dsh plugin --profile web add github:Datus-ai/dosi-plugins
```

Alternatively use **Plugins → Add plugin** with
`https://github.com/Datus-ai/dosi-plugins`.

**Other hosts** can use the [standalone Dosi MCP server](https://dosi.datus.ai/mcp/).
Follow the host's own registration and authorization flow.

### Activate and verify

Enabling the plugin starts Dosi. If it is missing, the plugin runs the
official installer. A compatible installation is reused offline. If an
existing version is too old, ask before upgrading the shared installation.
Use `bin/dosi-setup <host> upgrade` only from the trusted installed plugin.

While startup is pending, keep the session open until the download finishes.
If the skills are missing, run `/reload-plugins` in Claude Code, reopen Codex
or restart DeepSeek Harness.
Check that the host lists `dosi-connect`, `dosi-modeling`, `dosi-query`,
`dosi-attribution`, `dosi-ontology` and `dosi-decision`. Check the Dosi MCP
tools and call `list_models`. An empty workspace may return `no_model`.
Report incomplete activation or missing skills. Leave connections, model
files and decision records untouched during installation.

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

## Completion

For a local install, check `dosi --version` using the installed binary
(default `~/.local/bin/dosi`). Report the version, host registration, any
required reload and which connections were actually verified.
