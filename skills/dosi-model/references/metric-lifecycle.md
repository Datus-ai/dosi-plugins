# Maintaining metrics in an existing model

## Establish the scope

Identify the model file and metric the user means. Record the current
definition and any local edits before running tools that may rewrite the
file. Validate the starting model so you can distinguish existing problems
from regressions. Use a working copy for trials or automatic migrations
that would otherwise change unrelated content.

Before a change that could affect consumers, use
`dosi --model <file> lineage dump` to trace direct and indirect dependents.
Check named references in derived and window metrics, level of detail
expressions, mappings and decisions. Review relevant local reports or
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

Regenerate affected derived expressions using the selected file. If other
expressions were already out of date, isolate the requested changes before
applying a file-wide rewrite. Validate again and inspect the diff against
the starting state. Keep unrelated edits intact and flag separate repairs.

Compare affected outputs using the same connection, period, filters and
grouping. Renames and directory moves should preserve values. For a changed
definition, explain the expected difference and check a representative
case. For deletion, check that remaining consumers still resolve. Report
any checks you could not run.
