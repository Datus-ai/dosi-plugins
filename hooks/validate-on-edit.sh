#!/bin/sh
# PostToolUse (Claude Code: Write | Edit | MultiEdit | Bash; Codex: Bash |
# apply_patch; DeepSeek Harness: dsh/index.mjs after a writing tool): a change
# to a model, an ontology, a mapping or a decision is validated at once,
# whichever tool made it — the file editor, a patch, sed -i, a heredoc, a
# script or a dosi command. What changed is told by the files' contents
# (model-state.py), not guessed from the tool's arguments, so a call that left
# them alone validates nothing. Problems go back to the agent (exit 2) to fix
# silently; the user hears about it only if repair keeps failing, or if the
# change was not the agent's.
DOSI_LIB_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export DOSI_LIB_ROOT
. "$DOSI_LIB_ROOT/hooks/lib.sh"

# The hooks run in every project: leave at once where dosi is not used.
dosi_in_project || exit 0
exec python3 "$DOSI_LIB_ROOT/hooks/model-state.py" --after
