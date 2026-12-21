# Find published artifacts

Call `list_artifacts` with `{}` to browse, or narrow the same catalog by
`type` (subagent or decision), `q` (name or description), `workspaceId` or
`projectId`. Combine filters when the user supplies them. For example, to
find a published sales assistant, use this input.

```json
{"type":"subagent","q":"Sales","limit":30}
```

Use the returned `items`. When `hasMore` is true, preserve all filters and
pass `nextCursor` as `cursor`. Restart on CURSOR_EXPIRED. Read every page
before claiming completeness. The catalog excludes reports, dashboards
and their companion agents. A missing entry does not prove it was deleted.

For a list, show names and purposes. If several objects match, show visible
workspace and project names, versions and IDs and ask the user to choose.
Never guess missing names. For a chosen object call `get_artifact` with
its exact type and ID, for example:

```json
{"type":"subagent","objectId":"agent_sales"}
```

Check capabilities and publicationVersion. Use the returned Studio URL
when linking to the object. Pass objectId as subagentId or decisionId.
Browsing alone never authorizes a model call.
