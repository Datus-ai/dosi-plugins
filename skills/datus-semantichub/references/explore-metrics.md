# Explore metrics

1. Use get_metric_tree with optional folderPath. Depth defaults to one.
   Use depth 0 for a subtree. Only include archived items on request.
   Distinguish folder and metric rows by kind. Use search_metrics with q,
   modelPath, status, owner or tag to narrow results. Search globally unless
   the user explicitly selects a filter. Equivalent data sources are a
   discovery option only, with an explicit datasourceId.
2. For all results follow nextCursor with unchanged filters until hasMore
   is false. On CURSOR_EXPIRED discard the partial list and restart.
   Never assume the first 30 or 200 are the entire Hub. Ask the user to
   choose between similar metrics by business path and visible definition.
3. Call get_metric with metricPath. Explain calculation, including derive,
   window ordering and partition rules, separately from declared expressions.
   State uncertainty for partial definitions. A metric-only grant can hide
   the parent, siblings and dependencies. Never try to reconstruct them.
4. Use get_metric_lineage for same-file upstream edges. Empty edges do not
   prove there are no dependencies. Report truncation and compilation errors.
   Use list_model_versions with the returned current modelPath. Distinguish
   currentStatus from statusAtCommit. Rediscover renamed paths and compare
   UIDs before using any result from a previous turn.
