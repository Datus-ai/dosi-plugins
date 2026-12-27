# Maintaining metrics in an existing model

## Establish the scope

Identify the model file and metric the user means. Record the current
definition and any local edits before running tools that may rewrite the
file. Validate the starting model with `dosi validate --no-migrate`, which
rewrites nothing, so you can distinguish existing problems from
regressions. Use a working copy for trials or automatic migrations that
would otherwise change unrelated content.

Before a change that could affect consumers, use
`dosi lineage dump --datasource <data source>` to trace direct and indirect
dependents. It reads one model. When the data source has several, or the
models are not in folders of data sources, name the file with `--model`
instead; that rewrites a file in an older format, so name a copy of such a
file in `.dosi/build/`.
Check named references in other metrics, stored tables, the mappings of an
ontology and decisions. Review relevant local reports or
queries when available. An upstream view alone cannot show who uses the
metric. State what you could check and what remains unknown.

## Choose the operation

For Hub additions, follow the [reuse decision](../../datus-semantichub/references/explore-metrics.md#find-metrics-for-reuse)
before editing. This includes copies, derived metrics and a second definition
kept alongside the original. A correction, rename or move of the same
metric follows the existing identity and downstream checks. Never change
an existing metric to satisfy a new request without authorization.

| Intent | How to edit |
| --- | --- |
| Add or copy | Give the new metric a distinct name and business definition. Reuse existing measures where appropriate. A copy has its own identity. |
| Revise | Explain what changes in the population, grain, units or calculation. Keep the name for a correction to the same measure. If the old and new definitions must coexist, add a separate metric. |
| Rename | Preserve the calculation. Update references that resolve to this metric, including dependent formulas. Check the business path for an obsolete name. |
| Move | Check the destination for collisions. A directory move changes the business path while preserving the owning model and calculation. |
| Remove | Delete only the requested definition. If dependents would break, agree on a replacement or removal plan first. Never silently cascade a deletion or substitute a different measure. |

For example, renaming `order_count` to `orders_placed` also changes the
reference in `order_count / distinct_customers`. Deleting it instead leaves
that ratio without a numerator. Ask how to handle the ratio if the request
does not cover it.

## Verify the result

Validate again, renew what dosi says the change made out of date, and nothing
that was out of date before. Inspect the diff against
the starting state. Keep unrelated edits intact and flag separate repairs.

Compare affected outputs using the same connection, period, filters and
grouping. Renames and directory moves should preserve values. For a changed
definition, explain the expected difference and check a representative
case. For deletion, check that remaining consumers still resolve. Report
any checks you could not run.
