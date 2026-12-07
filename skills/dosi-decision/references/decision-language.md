# The decision language

```text
file      := [ 'ontology' NAME ] { 'use' 'python' "file.py" } { decision }
decision  := 'decision' NAME 'for' SUBJECT [ 'where' filter ]
               { 'param' NAME '=' literal [ 'range' lo '..' hi ] }
               { 'let' NAME '=' expr }
               'if' cond 'then' result { 'elif' cond 'then' result } 'else' result
               { 'expect' statistics }
result    := OUTCOME [ '(' name: expr, … ')' ]   or a further if-chain, indented
```

Order matters: params, lets, the tree, expects. `#` starts a comment; the
comment right above `decision` is its description. Run one on a project whose
model has `stores` in `markets`, and `sales` and `targets` of stores:

```decision
# Weekly store check: run on Monday, about the week just ended.
decision store_check for stores where stores.status = 'OPEN'
  param floor   = 0.90 range 0.5..1
  param lag_max = 0.05

  let sales   = net_sales(time_range: last week)
  let target  = sales_target(time_range: last week)
  let attain  = sales / target
  let yoy     = sales / net_sales(time_range: last week, offset: 52 weeks) - 1
  let mkt_yoy = net_sales(time_range: last week, group_by: stores.markets)
                / net_sales(time_range: last week, offset: 52 weeks, group_by: stores.markets) - 1
  let weeks   = net_sales(time_range: last 8 weeks, offset: 1 week, group_by: [stores, metric_time:week])
  let moved   = net_sales(time_range: last week, group_by: [stores, sales.daypart])
                - net_sales(time_range: last week, offset: 1 week, group_by: [stores, sales.daypart])
  let missing = which(sales: sales is null, target: target is null)

  if count(missing) > 0             then INSUFFICIENT_DATA(missing: missing)
  elif attain < floor and sales < avg(weeks) - 2 * stddev(weeks)
                                    then CRITICAL(owner: stores.area_manager, attain: attain, driver: argmin(moved))
  elif attain < floor or yoy - mkt_yoy < -lag_max
                                    then WARNING(owner: stores.manager, attain: attain)
  else HEALTHY

  expect CRITICAL.share <= 0.15
```

## Subject

`for <dataset>` (it needs a primary key) or, with an ontology, `for <Concept>`
or a derived subtype of one. Subject properties are `stores.city_tier`, or
`Store.city_tier`; along many-to-one links `Invoice.vendor.country`, or the
parent dataset's own field `markets.market_name`. `where` is a SQL filter over
them; `:as_of` in it is the as-of day and `:name` a param.

Who is decided changes by the day when rows *are* events (an application, a
stock on a trading day): `for applications where applications.applied_date =
:as_of`.

With an ontology, the file starts with `ontology <its name>`, the subject is a
concept, and a derived subtype is tested with `Customer is ReachableCustomer`,
both in a condition and inside `where: "…"`. Datasets that have no concept
keep their names (`group_by: [Store, sales.daypart]`).

## Reading a metric

`metric(time_range: …, offset: …, group_by: …, where: "…", <metric param>: …)`.
Every argument is named and optional. A metric the model does not have cannot
be read, and a decision never writes an aggregate over rows.

`D` is the as-of day. Nothing later than `D` is read.

| `time_range` | Covers | `D` = Monday 2026-11-30 |
|---|---|---|
| `last N days` | the N days ending on `D`, `D` included | `last 7 days` = 24 … 30 Nov |
| `last week`, `last N weeks` (`months`, `quarters`, `years`) | complete calendar periods before the one `D` is in; weeks start on Monday | `last week` = 23 … 29 Nov |
| `this week` (`month`, …) | the period `D` is in, up to `D` | 30 Nov |
| left out | everything up to `D` | |

`offset: 7 days` is the same period that much earlier. "The last 4 weeks" in
the sense of 28 days is `last 28 days`; "the 28 days before today" is `last 28
days, offset: 1 day`; "yesterday" is `last 1 days, offset: 1 day`.

| `group_by` | The value is |
|---|---|
| left out, or the subject | one number per subject |
| what the subject belongs to: `stores.markets` (a dataset it links to), `stores.market_id` (its own field), `Store.market` (a link, with an ontology) | one number: the subject's whole group, not only the rows of this run |
| `[stores, metric_time:week]` | a series, oldest first, one bucket per period, null where there is no row |
| `[stores, sales.daypart]` | a map, one value per daypart |
| `[]` | one number, the same for all |

`[item_sites.items, item_sites.suppliers]` groups by two parents at once. A
read expands at most once, by time or by one dimension.

## Expressions

| | |
|---|---|
| compare, combine | `= != < <= > >=` `between a and b` `in (…)` `is null` `is not null` `and or not` |
| compute | `+ - * /` (real division; by zero is null) `if c then a else b` `abs round floor ceil coalesce` `min(a, b)` `max(a, b)` |
| over a series, map or list | `sum avg min max count stddev all any`; `argmax(map)` `argmin(map)` `map['lunch']` |
| several conditions | `which(label: cond, …)` is the list of labels that hold; `count_true(c1, c2, …)` |
| days | `as_of`; day minus day is a number of days: `as_of - stores.open_date < 91` |

Strings take single or double quotes. There is no `case`, `==`, `&&`, `%` or
`.method()`.

**Nulls** follow SQL: a condition that reads a null is not true, and the next
branch is tried. `sum avg min max count stddev` skip nulls; `all` and `any` do
not: `all(weeks < floor)` with one empty week is unknown, unless another week
already makes it false. A sum over no rows is null, a count is 0: write
`coalesce(net_sales(…), 0)` where no rows means zero, and give truly missing
data a branch.

**Errors.** Every condition is computed for every row, also behind the branch
that decided it. A function that raises, or a string compared with a number,
costs the row its outcome wherever it stands: guard it with
`score(if net > 0 then net else null)`.

**Windows** look at all rows of the run, on one day, and go in a `let`:

```text
let rk    = rank() over (partition by stores.market_id order by sales desc)
let pct   = percent_rank() over (order by score)
let spent = sum(if eligible then cost else 0) over (order by gain desc)
```

`spent <= budget` then takes the best first until the money is gone. Filter
inside the window with `if`; the `where` of the decision would drop the rows.
Rows that tie in the order count together, as in SQL.

## Statistics: `expect` and `.check`

`OUTCOME.count` and `.share` (no parentheses), `.rate(cond)`, `.avg(x)`, `.sum(x)`, `.min(x)`,
`.max(x)`, and `all.…` over every row, in arithmetic and comparisons. `x` is
any expression over lets, params and properties; `outcome` is the row's
outcome: `all.rate(outcome in ('A', 'B')) <= 0.5`.

An `expect` in the decision judges the run itself and sees nothing later than
its day. A line of a `.check` file is written the same way and judges logged
runs afterwards, so it may look ahead with `time_range: next N days`, the N
days after the as-of day. A rule that runs in the morning on last week's data
leaves out the day itself that way; `next 7 days, offset: 1 day` starts with
it. Tell the user which one you wrote:

```check
# A warned store should sell at least as much in the week after.
WARNING.avg(net_sales(time_range: next 7 days) / sales) >= 1
# Without a comparison a line only reports.
WARNING.count
# An effect that exists only where something was done: null leaves the row out.
WARNING.rate(if stores.status = 'OPEN' then net_sales(time_range: next 7 days) > target else null)
```

A read with a `next` period may be grouped like any other. Lines compare
outcomes with each other too: `OFFER.rate(order_count(time_range: next 30 days)
> 0) - HOLDOUT.rate(order_count(time_range: next 30 days) > 0) >= 0.02`.

## Python functions

`use python "trend.py"` at the top of the file names a file beside the
decision. A call with positional arguments is a call to one of its functions.

```python
from dosi_decision import function      # comes with dosi, nothing to install


@function(returns={"slope": "number", "weeks": "number"})
def trend(series):                      # once per row
    points = [(i, v) for i, v in enumerate(series) if v is not None]
    n = len(points)
    if n < 2:
        return {"slope": None, "weeks": n}
    mx, my = sum(i for i, _ in points) / n, sum(v for _, v in points) / n
    sxx = sum((i - mx) ** 2 for i, _ in points)
    return {"slope": sum((i - mx) * (v - my) for i, v in points) / sxx, "weeks": n}


@function(over=True, nulls="pass")
def share_of_group(x):                  # once per partition: lists in, a list out
    total = sum(v for v in x if v is not None)
    return [None if v is None or not total else v / total for v in x]
```

```decision
use python "trend.py"

decision store_trend for stores
  let sales = net_sales(time_range: last week)
  let t     = trend(net_sales(time_range: last 4 weeks, group_by: [stores, metric_time:week]))
  let share = share_of_group(sales) over (partition by stores.market_id)
  if t.slope < -10 then FALLING(slope: t.slope, share: share)
  else STEADY(slope: t.slope, share: share)
```

- `returns` is `"number"` (the default), `"string"`, `"bool"`, `"date"`,
  `"list[number]"`, `"list[string]"`, or a dict of fields read as `t.slope`.
- A null argument makes the result null without a call, unless
  `nulls="pass"`. A series arrives as a list, a map as a dict, a day as text.
- `over=True` functions are called with `over (…)`; `over ()` is all rows.
- Functions are pure: the arguments are all they get. No clock, no random
  numbers, no files, no queries; `run --replay <log> --verify` catches it.
