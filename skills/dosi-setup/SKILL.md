---
name: dosi-setup
description: Install, register, upgrade or repair Dosi for the current coding host. Reconnect when Dosi or its tools are missing.
---

# Set up Dosi

Use the installed plugin's `bin/dosi-setup` with the host name (`claude`, `codex` or `dsh`) and one action. Use the path provided by the host for this plugin. If command execution is unavailable, give the operator the command to run locally.

- `register` checks an existing installation and refreshes this host’s native skill directories.
- With permission, `install` uses the official Dosi installer. `upgrade` uses the same installer to replace an older release. Keep the previous installation if verification fails.
- `remove` unregisters only this host’s managed links. Run it before disabling a plugin whose host has no uninstall callback. It leaves the shared installation intact.

Explain that message actions and edit feedback depend on the host trusting the installed hooks. If trust is pending, ask the operator to review the commands in the host. Avoid blanket approval for actions that write records.

Report any user-owned paths left in place. Reload the plugin or restart the host, reconnect its Dosi MCP server and check that its tools and the installed guides are visible. No project conversion is needed. Use the local connection guide for database setup.
