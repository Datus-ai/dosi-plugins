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

Use the authorized remote `search_metrics` tool. For a lookup, choose the
search that fits the question. For a proposed Hub addition, run both
searches below before writing any definition. Keep the proposal in memory.
Search across visible models unless the user specified filters. Send only
business text intended for this Hub. Never send YAML, SQL, credentials or
local-only material as search terms.

### Search before proposing a new metric

1. **Search the business intent.** Use concise terms from the request and
   a known abbreviation when useful. Include relevant folder names. Full
   metric names rank first, then whole folder names. For example, "毛利"
   prioritizes the 毛利 folder over 毛利率, and "threshold hr" can find
   threshold_hr. Start with five candidates.

```json
{"mode":"relevance","q":"支付金额 GMV","limit":5}
```

2. **Check the proposed definition.** Make a separate call with a tentative
   name, an optional short description and, when known and supported,
   `subjectPath` from the draft's `subject_path`. Use business directory
   segments only. Exclude the metric leaf, model path and file path.
   Omit empty descriptions. Leave unconfirmed business rules open.

```json
{"similarTo":{"name":"paid_amount","description":"按支付成功时间统计订单实付金额","subjectPath":["销售分析","销售明细","收入"]},"limit":5}
```

For a separate lookup of alternatives to an existing metric, use its
exact path. This excludes the reference itself. Filters such as modelPath
apply to candidates.

```json
{"similarTo":{"metricPath":"sales/orders/paid_gmv"},"limit":5}
```

Omit both q and mode with similarTo. If the server lacks a search mode,
use a short literal q for that lookup and disclose limited coverage.
An empty result means only that no visible text matched the filters.
If search is unavailable, denied or incomplete, explain the gap and offer
to retry or proceed with limited information in the same decision below.
Never bypass permissions or report a failed search as a clean check.

### Compare definitions and recommend a choice

Combine both result sets by exact `metricPath`. Check pending additions
in the same file or batch for overlap too. Use `get_metric` for the strongest
visible candidates and `get_metric_lineage` when dependencies matter.
Compare population, calculation, filters, time basis, grain, units and
visible data source. Flag partial definitions. Ask about missing facts
that would change the recommendation, such as how to handle refunds.

Show the closest paths, what each measures, key differences and one
recommendation in the user's language. Use `match.matchedFields` and
`match.matchedTerms` as clues. Folder overlap is weak evidence. Only
`similarTo` returns `match.textSimilarity` (0–1), and even 1 can reflect
a name alone. Never infer identity, copy a UID, pull automatically or
reject a proposal solely on a text score.

Prefer the first option that meets the need.

| Choice | When it fits | Action after the user chooses |
| --- | --- | --- |
| Reuse | An existing definition already matches | Use the existing metric without adding a definition. |
| Filter or group | The difference is a supported dimension, filter or time grain | Apply it at query time. For example, filter sales by region for East China sales. |
| Derive | A recurring calculation can build on available metrics in the selected model | Add only the agreed derivation. Verify dependencies first. |
| Create independently | A distinct business definition is needed or no suitable candidate is visible | Confirm the intended meaning. Document how it differs from any close alternative. |

### Wait before writing

Offer the applicable choices and cancellation. Even with no matches, show
the proposed scope and ask whether to create it. Wait for the user's explicit
choice after the recommendation. The initial request to create, a tool
permission or silence does not settle this decision. If no answer is possible,
return the recommendation and stop before writing or staging.

If the user still chooses a separate definition, respect that choice and
capture the reason for coexistence when known. For example, a team may
need both order-date sales and settlement-date sales.

For a batch, group the recommendations by action, identify each metric
and ask once for the plan. Write only approved additions. Leave unresolved
items untouched. Respect decisions already made for the same proposal.
Revisit only additions whose meaning, scope or relevant evidence changed.
A decision to add a metric does not authorize an upload or MR submission.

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
   Explain the calculation, including the metrics it reads and what a ranking
   or running value is ordered and restarted by, separately from declared
   expressions.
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
