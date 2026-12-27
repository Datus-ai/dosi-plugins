---
name: dosi-view
description: Show how a metric is computed and where its data comes from — metric lineage (tables → datasets → metrics → derived metrics), and the ontology's concept graph when one exists. Use when the user asks "how is X calculated", "where does this number come from", "what depends on this table", or asks to see the lineage, the model or the ontology graph.
---

# Show lineage and graphs

Write to the user in the language they write in, every progress line
included.

`dosi` is on PATH in Claude Code; in other agents it is in the plugin's
`bin/` folder, two levels above this file. Use business terms.

## "How is <metric> computed?"

1. Look the metric up with dosi's tools (`get_metric`; without them `dosi show
   metric <name>`): the answer says how it is computed.
2. Walk upstream: look up each metric it reads, down to the base metrics, then
   the datasets of those (`get_dataset`, `dosi show dataset <name>`), which
   name their tables. Never fetch the whole graph for one metric.
3. Answer with a small tree, the metric on top, each line with its rule in
   business terms, then one sentence on what it means:

   ```
   avg_order_value (revenue / completed orders)
   ├─ revenue (amount of completed orders)
   │  └─ orders (dataset) ← shop.orders (table)
   └─ order_count (number of completed orders)
      └─ orders (dataset) ← shop.orders (table)
   ```

When a dataset's source is a view and the user asks which tables a number
comes from, name the tables the view reads, using the user's database
client ([warehouse-clients.md](../dosi-modeling/references/warehouse-clients.md)).

## "Show me the lineage / the graph"

In Claude Code, point the user to `/dosi lineage <metric>` first: it opens
the graph in a pane, with no browser. When the user wants a page or a file,
or in other agents:

```bash
dosi lineage view
```

It writes a self-contained HTML page, opens it in the browser and prints
the path. Without a display (SSH, container) use `dosi lineage view
--no-open --out .dosi/build/lineage.html` and give the path. `--out` needs its
folder to be there: `mkdir -p .dosi/build` creates it. When an ontology
exists, the same page shows the concept layer. Add `--redact-sql`
when the page will be shared. The graph is of one model: in a project with
several, name its data source with `--datasource`, or its file with `--model`
when that has several. `--model` rewrites a file in an older format: name a
copy of such a file in `.dosi/build/`.

"What depends on table X?": `dosi lineage dump --out .dosi/build/lineage.json`,
then follow the edges forward from `table:<schema.table>`.

## Ontology questions

Which concepts there are, and the ways from one to another: `describe_concept`
and `find_concept_paths` (without the tools, `dosi describe` and `dosi paths`).
