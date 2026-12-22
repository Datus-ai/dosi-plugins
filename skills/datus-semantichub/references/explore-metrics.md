# Explore models and metrics

## Models

Use list_semantic_models for a model inventory, including models with zero
visible metrics. Start with no filters unless the user specifies a scope.
Use q for a name, path, description or tag. Filter by owner, tag, exact
datasourceId, bindingState (bound, unbound or unavailable), or a status
array. Archived models require explicit status. For a full inventory use
limit 100 and follow nextCursor with the same filters and page size until
hasMore is false. Restart from page one on CURSOR_EXPIRED.

Report modelPath, status, visible binding and metricCount from each row.
The count covers only visible metrics. A missing project or data source
name may reflect permissions. Use search_metrics with the exact modelPath
for the visible metrics of one model. Check canPull before pulling HEAD.
For a specific history request, use list_semantic_model_versions.

## Find metrics for reuse

Use the authorized remote `search_metrics` tool. Choose one search per intent.
Keep the user's explicit filters. Start with five candidates for discovery.
For inventories or literal substrings use the existing lookup below.

For a business question, supply concise terms from the request. Include a
known abbreviation when useful. Use relevance for Chinese or English folder
names too. It searches visible metric names, descriptions and business
directories. Full metric names rank first, then a whole directory name,
then partial matches. For example, "毛利" prioritizes the 毛利 folder over
毛利率, and "pace" prioritizes pace over threshold_pace. "threshold hr"
can find the threshold_hr folder.

```json
{"mode":"relevance","q":"支付 GMV","limit":5}
```

Before adding a Hub metric, check a proposed name and optional short business
description. If known and supported by the tool schema, include subjectPath
as an array of business directory names from the draft's subject_path.
Exclude the metric leaf, and never substitute the model path or file path.
Send only text intended for this Hub. Omit an empty description.
Keep local-only work local. Never send model contents, SQL or credentials as
search terms.

```json
{"similarTo":{"name":"paid_amount","description":"按支付成功时间统计订单实付金额","subjectPath":["销售分析","销售明细","收入"]},"limit":5}
```

For alternatives to a known Hub metric, supply its exact path. The source
metric is excluded from results. Filters such as modelPath apply to candidates.

```json
{"similarTo":{"metricPath":"sales/orders/paid_gmv"},"limit":5}
```

Omit both q and mode with similarTo. On servers whose advertised schema
lacks these options, use a short literal q and explain the limited coverage.
Honor permission errors. An empty result only means no visible text match
under the chosen filters.

Use match.matchedFields and match.matchedTerms to explain suggestions.
A subjectPath hit identifies a matching business directory. Folder overlap
alone is weak evidence, even for the exact same folder. Only similarTo
returns match.textSimilarity (0–1). Even 1 can reflect a
name alone. Use get_metric for the strongest candidates and compare calculation,
population, filters, time basis, grain, units and visible data source. Flag
partial definitions. Recommend reuse when supported, or explain the differences.
Never infer identity from a score, copy a UID, automatically pull a model or
block submission because of a text match.

## Metrics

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
   Use list_semantic_model_versions with the returned current modelPath. Distinguish
   currentStatus from statusAtCommit. Rediscover renamed paths and compare
   UIDs before using any result from a previous turn.

On HTTP 429, pause the batch. Wait for Retry-After when available, then
retry the affected read once. If the delay is unknown or the retry fails,
report partial coverage and the next page to resume. Do not retry writes
as part of read recovery.
