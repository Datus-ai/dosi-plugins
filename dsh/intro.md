[Dosi](https://dosi.datus.ai/) runs a semantic model locally. Query metrics, compare periods, inspect relationships and test decisions from a DeepSeek Harness session.

## Quickstart

Install the plugin, then use **dosi-setup** for DSH. Use `register` for an existing compatible Dosi distribution or `install` with approval. Restart the host to load the released guides and MCP tools.

Open the project directory. By default, models go under `subject/semantic_models/<source>/`, shared concepts under `subject/ontology/` and decisions under `decisions/`. Dosi follows edits during the session.

Use **dosi-connect** for local configuration. The `/dosi-connect list` command lists known profiles, and `/dosi-connect discover` shows local database files and importable profiles. Test a named connection with `/dosi-connect test {"name":"<source>"}`. Keep credentials outside the conversation. Use only non-sensitive options and environment variable names. Saving requires confirmation and a successful test.

## Dosi sidebar

Select a model to see its metrics and validation results. Open **Lineage** to inspect the selected model in a standalone HTML viewer. The file contains the entire graph. Save it only where authorized.

![Dosi project sidebar](intro.webp)

For a decision, choose a saved run or authorize a fresh query for a date. Adjust the parameters and compare branch counts. A trial never changes defaults or creates a production record. A replay with missing inputs stops and reports the problem.

Studio is optional. Signing in connects DeepSeek Harness to your selected site. Local queries continue to use local connections. [Studio setup](https://github.com/Datus-ai/dosi-plugins/blob/main/docs/studio-mcp.md)
