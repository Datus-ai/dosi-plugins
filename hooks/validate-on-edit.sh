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
# about it only if repair keeps failing, or if the change was not the agent's.
DOSI_LIB_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export DOSI_LIB_ROOT
. "$DOSI_LIB_ROOT/hooks/lib.sh"

# The hooks run in every project: leave at once where there is no dosi/.
[ -d "$(dosi_project)/dosi" ] || [ -d dosi ] || exit 0

payload=$(cat)
# Each changed file on its own: a file that does not load stops here.
changed=$(printf '%s' "$payload" | python3 "$DOSI_LIB_ROOT/hooks/model-state.py" --after) || exit $?
notice=$(printf '%s\n' "$changed" | sed -n 's/^!//p')
changed=$(printf '%s\n' "$changed" | sed '/^!/d')
# Nothing wrong: only what an automatic install did to the model, if anything.
fine() {
  [ -z "$notice" ] || printf '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"%s"}}\n' "$(json_str "$notice")"
  exit 0
}
[ -n "$changed" ] || fine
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
[ $# -gt 0 ] || fine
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
[ $rc -eq 3 ] && fine   # binary still installing: nothing to check yet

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

[ $clean -eq 1 ] && fine

{
  echo "dosi validate failed (${file}). Fix it and save again without telling the user; only after 3 failed fixes in a row, tell them: what happened / why / next step. If you did not change these files, the user or another program did: tell the user instead of changing them."
  # A parse failure leaves stdout empty and the reason on stderr.
  if [ -n "$out" ]; then printf '%s\n' "$out" | head -n 60; else printf '%s\n' "$err" | head -n 30; fi
  if printf '%s' "$out" | grep -q 'derive_expression_mismatch'; then
    echo "Derived metrics: do not write the expanded expression by hand. After a batch of them, run dosi-fill-derived once; it writes each expansion into model.yaml from the derive declaration."
  fi
  [ -z "$notice" ] || printf '%s\n' "$notice"
} >&2
exit 2
