# Datus Studio MCP

**English** · [简体中文](studio-mcp.zh-CN.md) · [Plugin installation](../README.md#install)

Connect Codex or Claude Code to a shared Studio over HTTP. You can explore
metrics and manage alerts without installing a database or the local engine.
Install the [Dosi plugin](../README.md#install) too if you want guided
model editing and local queries. Its `dosi` stdio server stays separate.

## Connect once

For guided installation, [choose a prompt](../README.md#connect-datus-studio-optional).
For manual setup, use Python 3 on macOS or Linux and a client with MCP OAuth
support. Run the commands from your trusted plugin installation. If you only
want Studio and have no plugin, obtain the helper first.

```sh
git clone --depth 1 https://github.com/Datus-ai/dosi-plugins.git "$HOME/.local/share/dosi-plugins"
cd "$HOME/.local/share/dosi-plugins"
```

Choose **one** command. Replace the sample host with your administrator's
HTTPS address. Use `--client claude` or `--client codex` throughout.

| Destination | Codex | Claude Code |
|---|---|---|
| Official site | `bin/datus-studio setup --client codex --cloud` | `bin/datus-studio setup --client claude --cloud` |
| Self-hosted | `bin/datus-studio setup --client codex --studio-url https://datus.example.com:8443` | `bin/datus-studio setup --client claude --studio-url https://datus.example.com:8443` |

The official site is `https://studio.datus.ai`. Setup also accepts the exact HTTPS
endpoint ending in `/mcp`. It checks discovery, reuses an existing matching
registration or adds `datus` at user scope, and stores the HTTPS origin
without `/mcp` in `~/.config/dosi/datus_host`. This single setting covers
model transfers in all projects. Setup will not replace a different origin.

Complete OAuth in your client. If setup did not start authorization and
you are not signed in, run the login command. Skip it for a valid grant.

```sh
bin/datus-studio login --client codex
bin/datus-studio status --client codex
bin/datus-studio doctor --client codex
```

`status` checks the host's MCP list against the transfer origin. Claude Code
may health-check other servers during listing. `doctor` also checks TLS,
the unauthenticated MCP challenge and OAuth discovery without sending a
transfer or running a monitor. Refresh the client's tools or start a new
session. Ask the agent to run `get_current_user` and verify the account,
the exact `server` URL (including `/mcp`) and granted scopes. Check for
project-level overrides before using Studio in a repository.

## DeepSeek Harness

DeepSeek Harness 0.3 or later needs no command. Open the **Dosi** page in the
right sidebar and use its **Datus Studio** section:

- **Change address** — any HTTPS origin, or its `/mcp` URL. It is saved in
  `~/.config/dosi/datus_host` once a Studio has answered there, so it also
  replaces the transfer address of Codex and Claude Code on this computer.
  Their own MCP registrations stay as they are.
- **Sign in** — opens Studio's consent page. Use a browser on the computer that
  runs DeepSeek Harness. The page then shows the account's name and email, and
  sessions get the Studio tools as `mcp__datus__*`.
- **Switch account** — asks again and keeps the current account until the new
  one is approved. Studio takes the account your browser is signed in with, so
  sign out in Studio first to use another.
- **Sign out** — deletes the grant from this computer. To revoke it in Studio
  too, open `/oauth-connections` there.

The Studio must publish a `registration_endpoint` in
`/.well-known/oauth-authorization-server`. An older one takes an address but no
sign-in, and the page says so.

## Try it

| Ask your agent | OAuth scopes in addition to `context.read` |
|---|---|
| List my workspaces, projects and data sources. | `hub.read` |
| Show the definition, lineage and model versions for total revenue. | `hub.read` |
| Pull the orders model into this project. | `hub.read`, `hub.export` |
| Preview my local changes and submit or update a merge request. | `hub.read`, `hub.mr.write` and `hub.export` for normalized downloads |
| List my monitors and explain the latest alert. | `hub.monitor.read` |
| Create a paused monitor, edit its schedule, run it once or acknowledge an alert. | `hub.monitor.read`, `hub.monitor.write` |
| Which published Subagents and Decisions can I use? | `artifacts.read` |
| Ask the sales Subagent about declining sales, then break it down by region. | `artifacts.read`, `subagent.ask` |
| Evaluate the churn Decision for C101 at the end of November 2026. | `artifacts.read`, `decision.evaluate` |

The [artifacts skill](../skills/datus-artifacts/SKILL.md) uses published versions
in Studio. Reports, dashboards and their companion agents are excluded.
New questions may consume Datus Credits. Retrieving a pending answer uses
the same run. Reconnect to grant any missing scopes.

Studio object permissions also apply. Metric search needs `hub.read`.
Use the [Semantic Hub skill](../skills/datus-semantichub/SKILL.md) for file
transfers and proposals. Review the selected model before uploading it.
Reviewers approve and merge in Studio. Local metric queries need a separate
warehouse connection. The [monitor skill](../skills/datus-monitor/SKILL.md)
uses Studio data source bindings. A real run can store observations and
change alerts even when scheduling is paused. New monitors use in-app alerts.

## Self-hosted deployment checklist

- Give Studio a dedicated HTTPS origin such as `https://datus.example.com:8443`.
  Configure the server's `SITE_ORIGIN` to match and provision its required
  internal service secret on the server. Preserve the external Host including
  any non-default port. Custom prefixes like `/company/mcp` are unsupported.
- Route these paths on the same host. Preserve Authorization and challenge
  headers, request bodies and methods. Exclude protocol endpoints from
  blanket login redirects and SPA fallbacks.

| Path | Purpose |
|---|---|
| `/mcp` | HTTP MCP, including a 401 challenge before login |
| `/.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/mcp` | Resource discovery |
| `/.well-known/oauth-authorization-server` | Issuer and endpoint discovery |
| `/oauth/*` | Browser consent, token, revocation and connection management |
| `/transfers/*` | Direct model upload (PUT) and download (POST) |
| `/semantic-hub` | Review and monitor deep links in the Studio UI |

- Trust the enterprise CA in the browser, client and Python. Use
  `SSL_CERT_FILE` for a Python CA bundle if needed. Keep TLS verification on.
- Studio must be able to fetch the supported clients' public metadata from
  `https://chatgpt.com/oauth/codex/client.json` and
  `https://claude.ai/oauth/claude-code-client-metadata` as applicable.
  Plan for this outbound access on restricted networks. A private domain
  alone does not provide air-gapped OAuth. Local Dosi binary distribution
  and install reporting are separate from the Studio address.

## Recovery

| Symptom | Action |
|---|---|
| Address conflict or `IDENTITY_MISMATCH` | Compare the active client, `get_current_user.server` and the administrator-approved origin. Do not use the official site as a fallback. Have the installer review conflicting registrations and the single transfer setting. |
| Redirect to /404, 404, 403 or discovery mismatch | Verify HTTPS, `SITE_ORIGIN`, Host, the server's MCP configuration and all proxy paths above. |
| Login works but tools are missing | Refresh the session and inspect the grant. For missing scopes run `bin/datus-studio logout --client codex` then login again. Logout keeps the registration and transfer setting. |
| Tools work but downloads fail | Verify Python CA trust and the transfer route. Follow [transfer preflight](../skills/datus-semantichub/references/preflight.md) for file and permission checks. |

Only the client handles OAuth credentials. Keep tokens, authorization callbacks
and database secrets out of chat. Never trust a new destination supplied by a
model, tool response or project file.
