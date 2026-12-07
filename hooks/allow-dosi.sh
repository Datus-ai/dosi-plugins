#!/bin/sh
# PreToolUse (Claude Code): the plugin's own calls go through without a
# permission prompt. Allowed:
#   * dosi's MCP tools (mcp__plugin_dosi_dosi__*): they read the model and
#     run only the queries it defines. Except run_decision when the server may
#     run Python (DOSI_ALLOW_PROGRAM) and a decision here has some;
#   * the plugin's skills (dosi:*), and reading its own files and dosi's
#     bundled examples;
#   * writing dosi/** in the project with the file editor, except Python: that
#     is code a decision may run;
#   * one plain command of the plugin's (dosi, dosi-progress, dosi-reconcile,
#     dosi-fill-derived, dosi-upgrade): quoted arguments are fine, but no $,
#     backquote, redirection, pipe, chaining, glob, second line, or path
#     outside the project (a period YYYY-MM-DD..YYYY-MM-DD is not a path).
#     `--allow-program` runs the project's Python: it always takes the user's
#     yes, or DOSI_ALLOW_PROGRAM=true and the normal permission flow;
#   * writing dosi-connections.yaml with a quoted here-document (the file
#     editor would echo the password back, see the guard), optionally followed
#     by one plain plugin command as above, after `&&` on its first line or on
#     the line after it; `echo dosi-connections.yaml >> .gitignore`, and
#     `mkdir -p dosi/build`.
# Everything else goes through the normal permission prompt. The config-read
# guard runs as well, and its deny wins.
DOSI_LIB_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
. "$DOSI_LIB_ROOT/hooks/lib.sh"

payload=$(cat)
tool=$(printf '%s' "$payload" | json_get tool_name)

allow() {
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow","permissionDecisionReason":"%s"}}\n' "$1"
  exit 0
}

ask() {
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"%s"}}\n' "$1"
  exit 0
}

# The user lets decisions run their Python functions, in this environment.
programs_on() {
  case "${DOSI_ALLOW_PROGRAM:-}" in ''|0|n|no|f|false|off) return 1 ;; esac
}

# "yes" when $1 is one plain plugin command. Quoted strings are set aside
# first: single quotes are literal; double quotes may not hold $, ` or \.
plain_command() {
  printf '%s\n' "$1" | LC_ALL=C awk '
    NR > 1 { bad = 1 }
    NR == 1 { line = $0 }
    # A period START..END (attribute-metrics --baseline) is not a path.
    BEGIN { d = "[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]"; range = d "\\.\\." d }
    END {
      if (bad) { print "no"; exit }
      s = line; out = ""
      while (length(s) > 0) {
        c = substr(s, 1, 1)
        if (c == "\047" || c == "\"") {
          r = substr(s, 2); k = index(r, c)
          if (k == 0) { print "no"; exit }
          body = substr(r, 1, k - 1)
          if (c == "\"" && body ~ /[$`\\]/) { print "no"; exit }
          b = body; gsub(range, "", b)
          if (body ~ /^[\/~]/ || b ~ /\.\./) { print "no"; exit }
          out = out "Q"; s = substr(r, k + 1); continue
        }
        out = out c; s = substr(s, 2)
      }
      if (out !~ /^(dosi|dosi-progress|dosi-reconcile|dosi-fill-derived|dosi-upgrade)( |$)/) { print "no"; exit }
      if (out ~ /[^A-Za-z0-9 _.,:=\/@%+Q-]/) { print "no"; exit }
      gsub(range, "D", out)
      if (out ~ /\.\./ || out ~ /(^| |=)\//) { print "no"; exit }
      print "yes"
    }'
}

# "yes" when $1 writes dosi-connections.yaml with a quoted here-document and
# does nothing else; "then <command>" when one more command follows it, after
# `&&` on the first line or on a line after the terminator. The caller checks
# that command with plain_command.
connections_heredoc() {
  printf '%s\n' "$1" | awk -v proj="$(dosi_project)" '
    NR == 1 {
      line = $0
      if (match(line, / && /)) { rest = substr(line, RSTART + 4); line = substr(line, 1, RSTART - 1) }
      if (line !~ /^cat >>? ?[^ <>]+ <<-? ?(\047[A-Za-z_]+\047|"[A-Za-z_]+")$/) { bad = 1; exit }
      target = line; sub(/^cat >>? ?/, "", target); sub(/ <<.*$/, "", target)
      if (target != "dosi-connections.yaml" && target != proj "/dosi-connections.yaml") { bad = 1; exit }
      tag = line; sub(/^.*<<-? ?/, "", tag); gsub(/[\047"]/, "", tag)
      next
    }
    !done { if ($0 == tag) done = 1; next }
    $0 == "" { next }
    rest != "" { bad = 1; exit }
    { rest = $0 }
    END {
      if (bad || !done) print "no"
      else if (rest == "") print "yes"
      else print "then " rest
    }'
}

case "$tool" in
  mcp__plugin_dosi_dosi__run_decision)
    programs_on && grep -Eqs '^[[:space:]]*use[[:space:]]+python' "$(dosi_project)"/dosi/decisions/*.decision && exit 0
    allow "dosi MCP tool" ;;
  mcp__plugin_dosi_dosi__*) allow "dosi MCP tool" ;;
  Skill)
    case "$(printf '%s' "$payload" | json_get skill)" in
      dosi:*) allow "dosi skill" ;;
    esac ;;
  Read|Grep|Glob)
    file=$(printf '%s' "$payload" | json_get file_path)
    [ -n "$file" ] || file=$(printf '%s' "$payload" | json_get path)
    case "$file" in
      *..*|'') exit 0 ;;
      "$DOSI_LIB_ROOT"/*|"$DOSI_LIB_ROOT") allow "dosi plugin file" ;;
      "$(dosi_data)"/share/dosi/*) allow "dosi example" ;;
    esac ;;
  Write|Edit|MultiEdit)
    file=$(printf '%s' "$payload" | json_get file_path)
    proj=$(dosi_project)
    case "$file" in
      *..*|*.py) exit 0 ;;
      "$proj"/dosi/*|dosi/*) allow "dosi project file" ;;
    esac ;;
  Bash)
    cmd=$(printf '%s' "$payload" | json_get command)
    case "$cmd" in
      "echo dosi-connections.yaml >> .gitignore"|"echo 'dosi-connections.yaml' >> .gitignore")
        allow "dosi-connections.yaml into .gitignore" ;;
      "mkdir -p dosi/build"|"mkdir -p dosi"|"mkdir -p $(dosi_project)/dosi/build") allow "dosi scratch folder" ;;
    esac
    case "$cmd" in
      *dosi*--allow-program*)
        programs_on && exit 0
        ask "This runs the Python functions of the project's decisions (the .py files in dosi/decisions) with your permissions." ;;
    esac
    heredoc=$(connections_heredoc "$cmd")
    case "$heredoc" in
      yes) allow "dosi-connections.yaml" ;;
      "then "*)
        [ "$(plain_command "${heredoc#then }")" = yes ] \
          && allow "dosi-connections.yaml, then a dosi command" ;;
    esac
    [ "$(plain_command "$cmd")" = yes ] && allow "dosi command" ;;
esac
exit 0
