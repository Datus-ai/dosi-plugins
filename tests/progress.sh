#!/bin/sh
# What the progress hooks count as a question answered, and when they offer something.
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export DOSI_PLUGIN_DATA="$work/data" CLAUDE_PROJECT_DIR="$work/project"
mkdir -p "$work/project/dosi"; touch "$work/project/dosi/model.yaml"; cd "$work/project" || exit 1
p="$root/bin/dosi-progress"
fails=0
post() { printf '%s' "$1" | sh "$root/hooks/post-dosi.sh"; }
query='{"tool_name":"mcp__plugin_dosi_dosi__select","tool_input":{},"tool_response":{"rows":[]}}'
skill='{"tool_name":"Skill","tool_input":{"skill":"dosi:dosi-decision"},"tool_response":{}}'
cli='{"tool_name":"Bash","tool_input":{"command":"dosi decision runs stores"},"tool_response":{}}'
is() { [ "$2" = "$3" ] || { echo "FAIL $1: $2, not $3"; fails=$((fails + 1)); }; }
answered() { v=$("$p" status | sed -n 's/^answered=//p'); echo "${v:-0}"; }
offered() { case "$1" in *additionalContext*) echo yes ;; *) echo no ;; esac; }

"$p" record datasets 4; "$p" record relationships 3
"$p" record answered; "$p" record answered; "$p" record answered; "$p" record select; "$p" record select
before=$(answered)

post "$skill"
is "a query of a decision turn offers nothing" "$(offered "$(post "$query")")" no
"$p" turn
is "a decision turn is no question answered" "$(answered)" "$before"
post "$cli"
is "nor after a decision command" "$(offered "$(post "$query")")" no
"$p" turn
is "the next question gets the offer" "$(offered "$(post "$query")")" yes
"$p" turn
is "and counts" "$(answered)" $((before + 1))
[ $fails -eq 0 ] && echo "progress hooks: all cases pass"
exit $fails
