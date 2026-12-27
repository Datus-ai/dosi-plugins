#!/bin/sh
# SessionStart: make dosi usable with zero setup, and tell the agent in a few
# lines where this project stands and the ONE next step; in a project without
# dosi, in one line.
#
#   * starts the dosi install in the background when none is usable (never
#     waits on it), and checks for a newer release at most once a day
#   * exports DOSI_BIN / DOSI_PLUGIN_DATA / DOSI_EXAMPLES for every later
#     Bash call through $CLAUDE_ENV_FILE
#   * detects config sources by EXISTENCE ONLY — it never opens profiles.yml,
#     .env or dosi-connections.yaml (RFC D5)
#   * validates the project once, so that validate-on-edit.sh can tell later
#     what a call changed
DOSI_LIB_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export DOSI_LIB_ROOT
. "$DOSI_LIB_ROOT/hooks/lib.sh"

proj=$(dosi_project)
data=$(dosi_data)
bindir=$(dosi_bin_dir)

# 1. Binary: detached, so a first-run download never blocks the session.
dosi_bin_ready || dosi_install_in_background
# A newer release: checked in the background at most once a day; what the
# last check found is mentioned below, and installed only when the user asks.
latest_file="$data/bin/.latest"
if [ -z "${DOSI_DEV_BIN_DIR:-}" ] \
   && { [ ! -f "$latest_file" ] || [ -n "$(find "$latest_file" -mtime +0 2>/dev/null)" ]; }; then
  nohup sh "$DOSI_LIB_ROOT/bin/dosi-upgrade" --check >/dev/null 2>&1 < /dev/null &
fi

# 2. What exists here (existence only).
model=0
dosi_has_model && model=1
found=""
add() { found="${found:+${found}, }$1"; }
[ -f "$proj/$dosi_connections" ] && add "$dosi_connections"
{ [ -f "$proj/dbt_project.yml" ] || [ -f "$proj/profiles.yml" ] || [ -f "$HOME/.dbt/profiles.yml" ] \
  || [ -n "${DBT_PROFILES_DIR:-}" ]; } && add "dbt profiles"
[ -f "$proj/.env" ] && add ".env (maybe Cube)"
local_files=$(find "$proj" -maxdepth 1 -type f \( -name '*.duckdb' -o -name '*.parquet' -o -name '*.csv' -o -name '*.sqlite' -o -name '*.db' \) 2>/dev/null \
  | head -n 3 | sed "s|^$proj/||" | tr '\n' ' ' | sed 's/ $//')
[ -n "$local_files" ] && add "local data files $local_files"

# 3. Environment for later Bash calls (and a pointer for the mod, which
#    gets neither CLAUDE_PLUGIN_DATA nor the env file).
mkdir -p "$HOME/.cache/dosi-plugins" && printf '%s\n' "$data" > "$HOME/.cache/dosi-plugins/data-dir"
if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  {
    printf "export DOSI_PLUGIN_DATA='%s'\n" "$data"
    printf "export DOSI_BIN='%s'\n" "$bindir/dosi"
    # The shim first: another dosi on the user's PATH (e.g. ~/.local/bin)
    # must not shadow the release this plugin installed.
    printf "export PATH='%s':\"\$PATH\"\n" "$DOSI_LIB_ROOT/bin"
    # The bundled example models (install.sh puts them under the data dir).
    [ -d "$data/share/dosi/examples" ] && printf "export DOSI_EXAMPLES='%s'\n" "$data/share/dosi/examples"
  } >> "$CLAUDE_ENV_FILE"
fi

say() { printf '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s"}}\n' "$(json_str "$1")"; }

# 4. A project without dosi.
if ! dosi_in_project; then
  say "[dosi] The dosi plugin answers questions about the user's data. This project has no connection and no semantic model yet: on the first such question use the dosi-connect skill (found here: ${found:-no connection config or local data files}). Never open the files that hold connections or passwords."
  exit 0
fi
export CLAUDE_PROJECT_DIR="$proj"
state=$(printf '{"cwd":"%s"}' "$(json_str "$proj")" | python3 "$DOSI_LIB_ROOT/hooks/model-state.py" 2>/dev/null)

# 5. A few lines of context, one next step.
if [ $model -eq 1 ]; then
  where="semantic models in $dosi_models"
  next="Data questions go through the dosi-query skill, why a number changed through dosi-attribution."
elif [ -f "$proj/$dosi_connections" ]; then
  where="no semantic model yet"
  next="Connected, no model yet: on a data question, use the dosi-modeling skill to build a small model for that question first."
else
  where="no semantic model yet"
  next="On the first data question, connect with the dosi-connect skill, then build a model with dosi-modeling."
fi

ctx="[dosi] $where · found: ${found:-no connection config or local data files}
[dosi] Next: $next
[dosi] Files: a model is $dosi_models/<data source>/<model>.yml, the folder named like its connection; ontologies and mappings are in $dosi_ontology, a decision in $dosi_decisions/<name>, scratch files in $dosi_scratch.
[dosi] Rules: answer data questions with dosi's tools (the MCP server dosi; without it the dosi command), never with hand-written SQL over tables the model covers. Look at the warehouse only with the user's own client, never with a password on the command line. Never open profiles.yml, .env, dosi-connections.yaml or secrets.env, nor offer to: \`dosi connection list\` names the connections, and for a change tell the user which line to edit. Report errors as what happened / why / next step.
[dosi] Write every line the user sees, short progress lines included, in the language the user writes in."
# Decisions, only in a project that has some.
decisions=$(find "$proj/$dosi_decisions" -maxdepth 2 -name '*.decision' 2>/dev/null | head -n 5 \
  | sed 's|/definition\.decision$||; s|.*/||; s|\.decision$||' | tr '\n' ' ' | sed 's/ $//')
if [ -n "$decisions" ]; then
  recorded="no production runs on record yet"
  [ -d "$proj/.dosi/production" ] && recorded="production runs are on record in .dosi/production"
  ctx="$ctx
[dosi] Decisions in $dosi_decisions: $decisions ($recorded). To change, test, run or review one, use the dosi-decision skill."
fi
current=$(dosi_current_version)
latest=$(cat "$latest_file" 2>/dev/null)
if [ -z "${DOSI_DEV_BIN_DIR:-}" ] && [ -n "$current" ] && [ -n "$latest" ] \
   && ! dosi_version_ge "$current" "$latest"; then
  ctx="$ctx
[dosi] dosi $latest is out (this machine runs $current). Once in this session, at the end of an answer, tell the user in one line that saying \"upgrade dosi\" installs it. Never upgrade unless asked."
fi
[ -n "$state" ] && ctx="$ctx
[dosi] $state"

say "$ctx"
