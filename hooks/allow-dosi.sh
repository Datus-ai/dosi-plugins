#!/bin/sh
# PreToolUse (Claude Code): the plugin's own calls go through without a
# permission prompt. Allowed:
#   * dosi's MCP tools (mcp__plugin_dosi_dosi__*): they read the model and
#     run only the queries it defines. Except run_decision when the server may
#     run Python (DOSI_ALLOW_PROGRAM) and a decision here mentions any;
#   * the plugin's skills (dosi:*), and reading its own files and dosi's
#     bundled examples;
#   * writing dosi/** in the project with the file editor, except Python: that
#     is code a decision may run;
#   * one plain command of the plugin's (dosi, dosi-progress, dosi-reconcile,
#     dosi-fill-derived, dosi-upgrade): quoted arguments are fine, but no $,
#     backquote, redirection, pipe, chaining, glob, second line, or path
#     outside the project (a period YYYY-MM-DD..YYYY-MM-DD is not a path), and
#     no file the config-read guard keeps closed: an error can quote a line.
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

# "yes" when $1 is one plain plugin command. Each word is judged as the shell
# hands it over, quotes removed: `--"allow-program"` is --allow-program and
# ""/tmp/x a path. Single quotes are literal; double quotes may not hold $, `
# or \; outside quotes only plain characters may stand.
plain_command() {
  printf '%s\n' "$1" | LC_ALL=C dosi_guarded="$dosi_guarded" awk '
    function refuse() { verdict = "no"; exit }
    function word(    t) {
      if (!open) return
      n++
      if (n == 1 && (quoted || w !~ /^(dosi|dosi-progress|dosi-reconcile|dosi-fill-derived|dosi-upgrade)$/)) refuse()
      t = w; gsub(range, "D", t)
      if (t ~ /\.\./ || t ~ /^[\/~]/ || t ~ /^-[^ =]*=[\/~]/) refuse()
      if (w ~ /^--allow-program/) refuse()
      if (" " w " " ~ guarded) refuse()
      w = ""; open = 0; quoted = 0
    }
    # A period START..END (attribute-metrics --baseline) is not a path.
    BEGIN { d = "[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]"; range = d "\\.\\." d; verdict = "yes"; guarded = ENVIRON["dosi_guarded"] }
    NR > 1 { refuse() }
    {
      s = $0
      while (length(s) > 0) {
        c = substr(s, 1, 1); s = substr(s, 2)
        if (c == "\047" || c == "\"") {
          k = index(s, c); if (k == 0) refuse()
          body = substr(s, 1, k - 1); s = substr(s, k + 1)
          if (c == "\"" && body ~ /[$`\\]/) refuse()
          w = w body; open = 1; quoted = 1
        } else if (c == " ") word()
        else if (c ~ /[A-Za-z0-9_.,:=\/@%+-]/) { w = w c; open = 1 }
        else refuse()
      }
      word()
    }
    END { print (n > 0 ? verdict : "no") }'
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
    # The word anywhere, not `use python` on a line: a comment or a line break
    # may stand between the two.
    programs_on && grep -qs python "$(dosi_project)"/dosi/decisions/*.decision && exit 0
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
    case "$(printf '%s' "$cmd" | tr -d "\"'\\\\")" in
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
