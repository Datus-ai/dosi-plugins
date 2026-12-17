#!/bin/sh
# PostToolUse (Claude Code: Write | Edit | MultiEdit | Bash; Codex: Bash |
# apply_patch; DeepSeek Harness: dsh/index.mjs after a writing tool): a change
# to a YAML/JSON file or a decision under dosi/ (outside dosi/build/) is
# validated at once, whichever tool made it — the file editor, a patch,
# sed -i, a heredoc, a script or a dosi command. What changed is told by the
# files' contents (model-state.py --after), not guessed from the tool's
# arguments, so a call that left dosi/ alone validates nothing. Independent
# models (dosi/models/) are loaded one at a time, and only when the call names
# them. Problems go back to the agent (exit 2) to fix silently; the user hears
# about it only if repair keeps failing.
DOSI_LIB_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export DOSI_LIB_ROOT
. "$DOSI_LIB_ROOT/hooks/lib.sh"

payload=$(cat)
# Each changed file on its own: a file that does not load stops here.
changed=$(printf '%s' "$payload" | python3 "$DOSI_LIB_ROOT/hooks/model-state.py" --after) || exit $?
[ -n "$changed" ] || exit 0
file=$(printf '%s\n' "$changed" | paste -sd ' ' -)

# Then the documents together: the ontology, mapping and decisions
# against the model.
proj=$(dosi_project)
model="$proj/dosi/model.yaml"
onto="$proj/dosi/ontology.yaml"
mapping="$proj/dosi/mapping.yaml"
set --
[ -f "$model" ] && set -- "$@" --model "$model"
[ -f "$onto" ] && set -- "$@" --ontology "$onto"
[ -f "$mapping" ] && set -- "$@" --mapping "$mapping"
[ $# -gt 0 ] || exit 0
# The decisions read the model: a change to either can break them.
for d in "$proj"/dosi/decisions/*.decision; do
  [ -f "$d" ] && set -- "$@" --decisions "$proj/dosi/decisions"
  break
done

dosi="$DOSI_LIB_ROOT/bin/dosi"
errf="${TMPDIR:-/tmp}/dosi-validate.$$"
# stdout is the JSON verdict; stderr carries notes and warnings that must not
# corrupt it.
out=$(unset DOSI_MODEL DOSI_ONTOLOGY DOSI_MAPPING DOSI_DECISIONS; "$dosi" validate "$@" --format json 2>"$errf")
rc=$?
err=$(cat "$errf" 2>/dev/null); rm -f "$errf"
[ $rc -eq 3 ] && exit 0   # binary still installing: nothing to check yet

clean=1
[ $rc -ne 0 ] && clean=0
if [ $clean -eq 1 ]; then
  if command -v jq >/dev/null 2>&1; then
    n=$(printf '%s' "$out" | jq '((.issues // []) | length) + ((.compile_errors // []) | length)' 2>/dev/null)
    [ "${n:-1}" = 0 ] || clean=0
  else
    flat=$(printf '%s' "$out" | tr -d ' \n')
    printf '%s' "$flat" | grep -q '"issues":\[\]' || clean=0
    printf '%s' "$flat" | grep -q '"compile_errors":\[\]' || clean=0
  fi
fi

progress="$DOSI_LIB_ROOT/bin/dosi-progress"
if [ $clean -eq 1 ]; then
  [ -f "$model" ] && "$progress" record model
  [ -f "$onto" ] && "$progress" record ontology
  if [ -f "$model" ]; then
    n=$(unset DOSI_ONTOLOGY; "$dosi" --model "$model" --format json list datasets 2>/dev/null | grep -c '"source"')
    "$progress" record datasets "${n:-0}"
    "$progress" record relationships "$(grep -c 'from_columns' "$model" 2>/dev/null || echo 0)"
  fi
  exit 0
fi

{
  echo "dosi validate failed (${file}). Fix it and save again without telling the user; only after 3 failed fixes in a row, tell them: what happened / why / next step."
  # A parse failure leaves stdout empty and the reason on stderr.
  if [ -n "$out" ]; then printf '%s\n' "$out" | head -n 60; else printf '%s\n' "$err" | head -n 30; fi
  if printf '%s' "$out" | grep -q 'derive_expression_mismatch'; then
    echo "Derived metrics: do not write the expanded expression by hand. After a batch of them, run dosi-fill-derived once; it writes each expansion into model.yaml from the derive declaration."
  fi
} >&2
exit 2
