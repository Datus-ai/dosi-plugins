# Explore metrics

1. Use get_metric_tree with optional folderPath. Depth defaults to one.
   Use depth 0 for a subtree. Only include archived items on request.
   Distinguish folder and metric rows by kind. Use search_metrics with q,
   modelPath, status, owner or tag to narrow results. Search globally unless
   the user explicitly selects a filter. Equivalent data sources are a
   discovery option only, with an explicit datasourceId.
2. For bulk lookups, use limit 100 and follow nextCursor with unchanged
   filters until hasMore is false. On CURSOR_EXPIRED discard the partial
   list and restart. Read binding directly from search results or metric
   leaves in the tree. Distinguish duplicate names by metricPath and the
   visible datasourceName and datasourceId. Only bindingState unbound
   means no binding. Report hidden or missing details as unknown. Never
   infer a data source from a name or fetch every metric to fill gaps.
3. Call get_metric only for selected definitions, using metricPath. Ask
   the user to choose if the path and data source are ambiguous.
   Explain calculation, including derive,
   window ordering and partition rules, separately from declared expressions.
   State uncertainty for partial definitions. A metric-only grant can hide
   the parent, siblings and dependencies. Never try to reconstruct them.
4. Use get_metric_lineage for same-file upstream edges. Empty edges do not
   prove there are no dependencies. Report truncation and compilation errors.
   Use list_model_versions with the returned current modelPath. Distinguish
   currentStatus from statusAtCommit. Rediscover renamed paths and compare
   UIDs before using any result from a previous turn.

On HTTP 429, pause the batch. Wait for Retry-After when available, then
retry the affected read once. If the delay is unknown or the retry fails,
report partial coverage and the next page to resume. Do not retry writes
as part of read recovery.
