#!/bin/sh
# What the session-start and validate-on-edit hooks say, in a project with dosi
# and in one without: sh tests/hooks.sh. Needs jq, and DOSI_DEV_BIN_DIR set to a
# folder with the dosi binary to run.
: "${DOSI_DEV_BIN_DIR:?set it to a folder with the dosi binary}"
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export HOME="$work/home" DOSI_PLUGIN_DATA="$work/data" DOSI_MODEL_STATE_DIR="$work/state" DOSI_SECRETS_FILE="$work/none"
unset DOSI_MODEL DOSI_ONTOLOGY DOSI_MAPPING CLAUDE_ENV_FILE
plain="$work/plain" shop="$work/shop"
models="$shop/subject/semantic_models/local"
mkdir -p "$HOME" "$plain" "$models"
fails=0
has() { case "$2" in *"$3"*) ;; *) echo "FAIL $1: no [$3] in: $2"; fails=$((fails + 1)) ;; esac; }
is() { [ "$2" = "$3" ] || { echo "FAIL $1: [$2], not [$3]"; fails=$((fails + 1)); }; }
start() { (cd "$1" && CLAUDE_PROJECT_DIR=$1 sh "$root/hooks/session-start.sh" </dev/null | jq -r .hookSpecificOutput.additionalContext); }
after() {
  (cd "$1" && printf '{"tool_name":"Bash","tool_input":{"command":"ls"},"cwd":"%s"}' "$1" \
    | CLAUDE_PROJECT_DIR=$1 sh "$root/hooks/validate-on-edit.sh" 2>&1); echo "exit $?"
}
model() {
  cat > "$models/shop.yml" <<EOF
version: 0.3.0.dev0
name: shop
datasets:
  - name: orders
    source: orders
    fields:
      - name: amount
        expression: {dialects: [{dialect: ANSI_SQL, expression: amount}]}
metrics:
  - name: revenue
    expression: {dialects: [{dialect: ANSI_SQL, expression: 'SUM(orders.$1)'}]}
EOF
}

out=$(start "$plain")
is "one line without dosi" "$(printf '%s\n' "$out" | wc -l | tr -d ' ')" 1
has "which skill to begin with" "$out" "dosi-connect"
is "nothing to check without dosi" "$(after "$plain")" "exit 0"
[ -e "$work/state" ] && { echo "FAIL a project without dosi leaves state behind"; fails=$((fails + 1)); }

model amount
out=$(start "$shop")
has "the models" "$out" "semantic models in subject/semantic_models"
has "the rules" "$out" "Never open profiles.yml"
is "nothing changed, nothing said" "$(after "$shop")" "exit 0"
model missing
out=$(after "$shop")
has "a broken change is reported" "$out" "missing"
has "and whose change it may be" "$out" "tell the user instead"
has "with the status that hands it to the agent" "$out" "exit 2"
is "once" "$(after "$shop")" "exit 0"
has "the next session knows" "$(start "$shop")" "missing"
model amount
is "a repair is accepted quietly" "$(after "$shop")" "exit 0"

# An error stays with the file it is of: a call that changed another one is not
# told it, unless its change is what broke it.
sed 's/name: shop/name: other/; s/revenue/turnover/; s/orders.amount/orders.gone/' "$models/shop.yml" > "$models/other.yml"
has "a second model's error" "$(after "$shop")" "gone"
sed -i.tmp 's/revenue/income/' "$models/shop.yml"; rm -f "$models/shop.yml.tmp"
is "an old error elsewhere is not told again" "$(after "$shop")" "exit 0"
sed -i.tmp 's/income/turnover/; s/orders.gone/orders.amount/' "$models"/*.yml; rm -f "$models"/*.tmp
has "a name two models share" "$(after "$shop")" "duplicate_metric"
rm "$models/other.yml"
is "gone with the file" "$(after "$shop")" "exit 0"

# Decisions are read with the models, in both places dosi looks.
mkdir -p "$shop/decisions/big"
rule() { printf 'decision big for orders\n  if %s(time_range: last month) > 10 then BIG\n  else SMALL\n' "$1" > "$shop/decisions/big/definition.decision"; }
rule nothing
has "a decision that reads what there is not" "$(after "$shop")" "nothing"
rm -r "$shop/decisions/big"
is "a decision that is gone" "$(after "$shop")" "exit 0"

# What an earlier version of the plugin wrote is in another folder.
old="$work/old"; mkdir -p "$old/dosi"; cp "$models/shop.yml" "$old/dosi/model.yaml"
has "models in the old folder" "$(start "$old")" "Before a data question or a change of them, move them"
mkdir -p "$old/subject/semantic_models/local"; cp "$models/shop.yml" "$old/subject/semantic_models/local/"
has "both folders" "$(start "$old")" "nothing reads them"

# What an automatic install did to the files is told after the next call, once.
key=$(python3 -c 'import hashlib,os,sys; print(hashlib.sha256(os.path.realpath(sys.argv[1]).encode()).hexdigest())' "$shop")
printf '{"rewritten": true}' > "$work/state/$key.upgrade.json"
out=$(after "$shop" | head -n 1 | jq -r .hookSpecificOutput.additionalContext)
has "the report of an automatic install" "$out" '{"rewritten": true}'
is "is given once" "$(after "$shop")" "exit 0"
[ $fails -eq 0 ] && echo "session-start and validate-on-edit: all cases pass"
exit $fails
