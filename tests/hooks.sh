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
mkdir -p "$HOME" "$plain" "$shop/dosi/decisions"
fails=0
has() { case "$2" in *"$3"*) ;; *) echo "FAIL $1: no [$3] in: $2"; fails=$((fails + 1)) ;; esac; }
is() { [ "$2" = "$3" ] || { echo "FAIL $1: [$2], not [$3]"; fails=$((fails + 1)); }; }
start() { (cd "$1" && CLAUDE_PROJECT_DIR=$1 sh "$root/hooks/session-start.sh" </dev/null | jq -r .hookSpecificOutput.additionalContext); }
after() {
  (cd "$1" && printf '{"tool_name":"Bash","tool_input":{"command":"ls"},"cwd":"%s"}' "$1" \
    | CLAUDE_PROJECT_DIR=$1 sh "$root/hooks/validate-on-edit.sh" 2>&1); echo "exit $?"
}
model() {
  cat > "$shop/dosi/model.yaml" <<EOF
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
has "the model" "$out" "model dosi/model.yaml"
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

# What an automatic install did to the files is told after the next call, once.
key=$(python3 -c 'import hashlib,os,sys; print(hashlib.sha256(os.path.realpath(sys.argv[1]).encode()).hexdigest())' "$shop")
printf '{"rewritten": true}' > "$work/state/$key.upgrade.json"
out=$(after "$shop" | head -n 1 | jq -r .hookSpecificOutput.additionalContext)
has "the report of an automatic install" "$out" '{"rewritten": true}'
is "is given once" "$(after "$shop")" "exit 0"
[ $fails -eq 0 ] && echo "session-start and validate-on-edit: all cases pass"
exit $fails
