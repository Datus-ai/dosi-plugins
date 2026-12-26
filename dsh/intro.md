[Dosi](https://dosi.datus.ai) is a local data semantic layer built on
[Apache Ossie](https://dosi.datus.ai/concepts/what-is-osi/). Use it to build reusable
metrics, semantic models, ontologies and data decisions. What "revenue" means is defined
once, in a model file in your project, and every answer is computed from that definition.
The agent builds the model with you; you type no YAML and no SQL.

- **Connect** a warehouse (Snowflake, BigQuery, Databricks, Postgres, MySQL,
  ClickHouse, StarRocks and [more](https://dosi.datus.ai/connectors/)) or a local
  DuckDB or SQLite file
- **Build** a semantic model: datasets, relationships and metrics
- **Describe** the business: an ontology of concepts and how they relate, once you need one
- **Ask** for totals, trends, rankings and individual records
- **Explain** how a number is computed and why it changed
- **Decide** by rule: give each store, customer or order one outcome to act on

## Quickstart

Restart DeepSeek Harness after installing. The plugin then downloads dosi in the
background. To try it without your own data, put the
[sample database](https://dosi.datus.ai/orders-200k.duckdb) in an empty folder: about
190,000 orders with their customers and products. Open a session in that folder and say
these in order.

**1. Connect**

> Connect to my data

The plugin finds the file, sets up the connection and tests it.

**2. Build a semantic model**

> Build a semantic model for this data

The agent looks at the tables, writes `dosi/model.yaml` and checks the metrics
against numbers computed straight from the tables. This is the longest step, a few
minutes. If it asks what a term means in your business, each question comes with a
recommended answer.

**3. Ask a question**

> What is revenue by region and month?

You get a one-sentence answer and a table. Follow up freely: "only north", "by week",
"show me the SQL".

**4. See how a number is computed**

> How is revenue calculated?

The answer traces the metric back to its table and says which orders count.

**5. Explain a change**

> Why was revenue lower in Q2 than in Q1?

The drop is split into parts that add up to the total. In the sample data there are two
causes: a drop in the west region, and a lower average order value
in electronics.

**6. List records**

> List the 10 largest orders with customer region and product category

## The Dosi page

In the web UI, open the right sidebar and choose **Dosi**. It shows the current
project's connections, errors in the model, and every metric and dataset with its
definition and where it comes from. It updates when the model changes.

If the project has decisions, it draws each one as a tree with the outcomes of the
latest run, and lets you try other parameter values. If it has an ontology, it lists the
business concepts and how they are linked.

To work with your team's Datus Studio, set its address in the **Datus Studio** section
and sign in there. This is optional, and needs DeepSeek Harness 0.3 or later.

![The Dosi page in the right sidebar: connections, the model, and the definition and lineage of a metric](intro.webp)

## Your own data

Open a session in your project folder and say "Connect to my data".

| The folder has | What happens |
|---|---|
| A dbt project or a Cube `.env` | Its connection settings are converted |
| A DuckDB or SQLite file | It is connected directly |
| Neither | The agent asks where your data is |

You never need to type a password in the conversation: the agent leaves a placeholder
and you fill it in yourself, in a local file or an environment variable.

## Decisions

When the same question comes back every week and ends in an action, turn it into a
rule:

> Every Monday, give each store a verdict: below 90% of target three weeks in a row is critical

Each run is recorded, so you can see later whether the rule worked and adjust it. See
[Decisions](https://dosi.datus.ai/reference/decisions/).

## Good to know

- Dosi runs on your computer and queries your database directly. The results the agent
  reads go to the model you use, like the rest of the conversation.
- If the download fails on a restricted network, set `DOSI_SOURCE=oss` before starting
  DeepSeek Harness, to use the mirror in China.
- The installer reports installation metadata. Set `DOSI_NO_TELEMETRY=1` to turn that
  off.
- To move to a newer dosi, say "upgrade dosi".

[Guide for DeepSeek Harness](https://dosi.datus.ai/agents/deepseek-harness/) ·
[Quickstart with sample answers](https://dosi.datus.ai/agents/quickstart/) ·
[Report a problem](https://github.com/Datus-ai/dosi-plugins/issues)
