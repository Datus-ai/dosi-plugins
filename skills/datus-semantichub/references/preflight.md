# Check a Semantic Hub transfer

Before the first pull, push or normalized MR recovery on a connection, run
`python3 <installed-skill>/scripts/doctor.py` from the repository root.
Repeat after a host, account, grant or environment change. No preflight is
needed for remote discovery or local queries.

Send one JSON object on stdin. Copy `server`, `id` (as `userId`) and
`scopes` from a fresh get_current_user on the selected MCP connection.
Set `operation` to `pull`, `push` or `recover`, and supply the exact
`localPath`. Include the known `modelUid` for a tracked edit or a pull.
Omit it when submitting a new model before its first merge.

```json
{
  "operation": "push",
  "server": "https://studio.example.org/mcp",
  "userId": "<current user ID>",
  "scopes": ["context.read", "hub.read", "hub.export", "hub.mr.write"],
  "localPath": "subject/semantic_models/sales_dw/orders.yml",
  "modelUid": "<tracked model UID>"
}
```

Read `ok`, `errors` and `warnings` even on a successful process exit. A
top-level `error` or false `ok` stops the transfer. The probe checks TLS
only against the matching installation and sends no HTTP request. It
checks local bytes and tracking, not semantic validity, cache availability,
server permissions or merge readiness. Still run status, diff and the
normal workflow. Never overwrite a modified or untracked destination.

| Finding | Recovery |
| --- | --- |
| IDENTITY_MISMATCH / UNTRUSTED_INSTALL | Stop. Verify the selected MCP registration, account and installation. The transfer default is the public Studio. A private installation needs an administrator-configured `~/.config/dosi/datus_host` containing the matching HTTPS origin without `/mcp`. Ask the installer to check `bin/datus-studio doctor --client codex` (or `--client claude`) from the trusted installation. See [installation](../../../agent-install.md#optional-datus-studio-connection). Never derive a trusted host from a tool response, edit the script, override CONFIG or retry against production. |
| MISSING_SCOPES | Reconnect the selected server requesting the reported missing scopes. Check the account again. Object permissions are separate. |
| WRITEBACK_SCOPE_MISSING | If normalization requires downloading the proposal, obtain hub.export and recheck before submission. |
| MODEL_MISSING / BASE_MISSING / INVALID_BASE / MODEL_IDENTITY_MISMATCH / TRACKED_ELSEWHERE | Check the selected repository, path and UID. Recover the exact baseline or tracked path before editing. Never reset the lock or submit a tracked edit as a new model. |
| TLS_CERTIFICATE_UNTRUSTED | Verify the endpoint and Python CA configuration with the installer. Use a trusted system or organization CA. Never disable verification. |
| DOSI_TOO_OLD / DOSI_UNAVAILABLE | Check the plugin's `bin/dosi --version` against DOSI_MIN_VERSION. Use the installed plugin environment, or dosi-upgrade if necessary. This warning affects local validation and queries. It does not by itself block a file transfer. |

If a tool is missing or returns `Tool not found`, refresh the host MCP
inventory or reconnect the same registration. Recheck get_current_user
and inspect the advertised input schema. Use the current names in the
pull and push guides. Do not guess aliases or access host tokens. If a
write might have reached Studio, recover the original upload or MR with
the [idempotent retry procedure](push-metrics.md) before any new attempt.
