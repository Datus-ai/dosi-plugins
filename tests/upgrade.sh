#!/bin/sh
# Installing the newest dosi, checking for and installing a newer one, and the
# minimum version — without the network: a fake installer "installs" the
# release named in $T/latest, and the manifest dosi-upgrade reads says the same.
set -u
src=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
T=$(mktemp -d)
trap 'sleep 1; rm -rf "$T"' EXIT
mkdir -p "$T/plugin" "$T/home" "$T/proj"
cp -R "$src/bin" "$src/hooks" "$T/plugin/"
P=$T/plugin
fails=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fails=$((fails + 1)); }
expect() { case "$2" in *"$3"*) ok "$1" ;; *) bad "$1: wanted [$3] in [$2]" ;; esac; }

cat > "$T/fake-install.sh" <<'EOF'
v=$(cat "$FAKE_LATEST")
[ "$v" = fail ] && { echo "network down"; exit 1; }
mkdir -p "$DOSI_INSTALL_DIR"
printf '%s %s\n' "$DOSI_AGENT" "$DOSI_VIA" > "$HOME/report"
{ printf '#!/bin/sh\nv=%s\n' "$v"; cat "$FAKE_DOSI"; } > "$DOSI_INSTALL_DIR/dosi"
printf '#!/bin/sh\necho "dosi-server %s"\n' "$v" > "$DOSI_INSTALL_DIR/dosi-server"
chmod +x "$DOSI_INSTALL_DIR/dosi" "$DOSI_INSTALL_DIR/dosi-server"
EOF
# The installed dosi: from 0.3.0 on, a load of one file rewrites a "version:
# old" one, valid or not; a folder is read as it is. "broken" is an error.
cat > "$T/fake-dosi" <<'EOF'
[ "$1" = --version ] && { echo "dosi $v"; exit 0; }
while [ $# -gt 0 ] && [ "$1" != --model ]; do shift; done
f=$2
if [ -d "$f" ]; then
  bad=$(grep -rl broken "$f") || exit 0
  printf '{"datasources":[{"findings":[{"severity":"error","code":"bad","files":["%s"],"location":"x","message":"broken metric"}]}]}\n' "$bad"
  exit 1
fi
case "$v" in 0.3.*) sed -i.tmp 's/^version: old/version: new/' "$f"; rm -f "$f.tmp" ;; esac
! grep -q broken "$f"
EOF
release() {
  printf '%s\n' "$1" > "$T/latest"
  printf '{"name": "dosi", "version": "%s", "artifacts": [{"version": "x"}]}\n' "$1" > "$T/manifest.json"
}
min() { printf '%s\n' "$1" > "$P/DOSI_MIN_VERSION"; }

export HOME="$T/home" DOSI_PLUGIN_DATA="$T/data" FAKE_LATEST="$T/latest" \
  FAKE_DOSI="$T/fake-dosi" DOSI_MODEL_STATE_DIR="$T/state" \
  DOSI_INSTALLER="$T/fake-install.sh" DOSI_MANIFEST_URL="file://$T/manifest.json" \
  CLAUDE_PROJECT_DIR="$T/proj"
unset DOSI_AGENT CODEX_HOME CLAUDE_CONFIG_DIR DOSI_DEV_BIN_DIR CLAUDE_PLUGIN_ROOT CLAUDE_PLUGIN_DATA DOSI_SOURCE 2>/dev/null
# No other dosi of this machine: the shim would ask it, and an older shim
# answers by starting an install in the data dir under test.
clean=
old_ifs=$IFS; IFS=:
for dir in $PATH; do [ -e "$dir/dosi" ] || clean=${clean:+$clean:}$dir; done
IFS=$old_ifs
PATH=$clean; export PATH
current() { readlink "$T/data/bin/current"; }

# Version order.
DOSI_LIB_ROOT=$P sh -c '. "$DOSI_LIB_ROOT/hooks/lib.sh"
  dosi_version_ge 0.1.16 0.1.15 && dosi_version_ge 0.1.15 0.1.15 && dosi_version_ge 0.1.10 0.1.9 \
  && ! dosi_version_ge 0.1.14 0.1.15 && ! dosi_version_ge 0.1.15-dev.1 0.1.15 \
  && dosi_version_ge 0.1.15 0.1.15-dev.1 && ! dosi_version_ge "" 0.1.15' \
  && ok "version order" || bad "version order"

# First install: the newest release, whatever the minimum.
min 0.1.15; release 0.1.16
out=$(sh "$P/hooks/ensure-binary.sh")
expect "first install prints the release" "$out" "0.1.16"
[ "$(current)" = 0.1.16 ] && ok "current points at the newest" || bad "current is $(current)"
expect "the installer learns the channel" "$(cat "$HOME/report")" "unknown plugin"
agent_at() { env -u DOSI_AGENT DOSI_LIB_ROOT="$1" sh -c '. "$0/hooks/lib.sh"; dosi_agent' "$P"; }
expect "codex by its plugin directory" "$(agent_at "$HOME/.codex/plugins/cache/x/dosi/1")" codex
expect "claude code by its plugin directory" "$(agent_at "$HOME/.claude/plugins/cache/x/dosi/1")" claude-code
expect "dsh by its package" "$(agent_at "/w/node_modules/dsh-plugin-dosi")" dsh
expect "the shim runs it" "$("$P/bin/dosi" --version)" "dosi 0.1.16"

# Checking and upgrading.
expect "check: up to date" "$("$P/bin/dosi-upgrade" --check)" '"current":"0.1.16","latest":"0.1.16","newer":false'
release 0.1.17
expect "check: newer out" "$("$P/bin/dosi-upgrade" --check)" '"latest":"0.1.17","newer":true'
expect "check remembers the newest" "$(cat "$T/data/bin/.latest")" "0.1.17"
expect "upgrade installs it" "$("$P/bin/dosi-upgrade")" '"from":"0.1.16","to":"0.1.17","changed":true'
expect "an upgrade is reported as one" "$(cat "$HOME/report")" "unknown plugin-upgrade"
[ "$(current)" = 0.1.17 ] && [ -f "$T/data/bin/0.1.16/.ok" ] \
  && ok "current moved, the old release kept" || bad "after upgrade: current $(current)"
expect "upgrade again: nothing to do" "$("$P/bin/dosi-upgrade")" '"changed":false'

# Session start mentions a newer release, once it is known.
release 0.1.18
"$P/bin/dosi-upgrade" --check >/dev/null
mkdir -p "$T/proj/subject/semantic_models/wh" # it is mentioned only where dosi is in use
expect "session context names the newer release" "$(sh "$P/hooks/session-start.sh" </dev/null)" "dosi 0.1.18 is out (this machine runs 0.1.17)"

# The minimum: a current release below it is not used, and a newest release
# below it is refused with the reason.
min 0.1.20
DOSI_LIB_ROOT=$P sh -c '. "$DOSI_LIB_ROOT/hooks/lib.sh"; ! dosi_bin_ready' \
  && ok "below the minimum is not ready" || bad "below the minimum counted as ready"
sh "$P/hooks/ensure-binary.sh" >/dev/null 2>&1
[ $? -eq 3 ] && ok "newest below the minimum: install refused" || bad "install not refused"
expect "the reason names both versions" "$(cat "$T/data/bin/.failed")" "needs dosi 0.1.20 or newer, and the newest release is 0.1.18"
expect "the shim reports it" "$("$P/bin/dosi" --version)" '"code":"install_failed"'

# Two copies of the plugin on PATH (two agents'), neither with a dosi yet: each
# shim looks for a dosi on PATH and finds the other. They must not call each
# other forever. A fuse keeps a regression from flooding the machine: every
# shim run starts with dirname, and the 40th one removes both copies.
two=$T/two
mkdir -p "$two/tools" "$two/found"
cat > "$two/tools/dirname" <<EOF
#!/bin/sh
echo x >> "$two/runs"
[ "\$(wc -l < "$two/runs")" -lt 40 ] || rm -rf "$two/a" "$two/b"
PATH=/usr/bin:/bin exec dirname "\$@"
EOF
chmod +x "$two/tools/dirname"
for first in a b; do
  rm -rf "$two/a" "$two/b" "$two/runs"
  cp -R "$P" "$two/a"; cp -R "$P" "$two/b"
  out=$(PATH="$two/tools:$two/a/bin:$two/b/bin:/usr/bin:/bin" DOSI_PLUGIN_DATA="$two/data" \
    DOSI_INSTALLER=/bin/false timeout 5 "$two/$first/bin/dosi" --version)
  expect "two shims on PATH, neither installed ($first first)" "$out" '"code":"'
  [ -d "$two/a" ] && ok "and they do not call each other again" || bad "the shims called each other until the fuse blew"
done
# Asked by another shim: no answer, no search and no install.
rm -rf "$two/asked"
out=$(PATH="$two/b/bin:/usr/bin:/bin" DOSI_SHIM_ASKED=1 DOSI_PLUGIN_DATA="$two/asked" \
  DOSI_INSTALLER="$T/fake-install.sh" timeout 5 "$two/a/bin/dosi" --version); rc=$?
sleep 1
[ "$rc:$out" = 1: ] && [ ! -e "$two/asked/bin" ] && ok "an asked shim installs nothing" || bad "an asked shim: rc $rc, [$out]"
# What another command must print to be taken for a dosi.
found() { # <what it prints> <its exit code>
  printf '#!/bin/sh\necho "%s"\nexit %s\n' "$1" "$2" > "$two/found/dosi"; chmod +x "$two/found/dosi"
  PATH="$two/found:/usr/bin:/bin" DOSI_PLUGIN_DATA="$two/data" DOSI_INSTALLER=/bin/false timeout 5 "$two/a/bin/dosi" --version
}
expect "a newer dosi on PATH is used" "$(found 'dosi 9.0.0' 0)" "dosi 9.0.0"
expect "a pre-release too" "$(found 'dosi 9.0.0-rc.1' 0)" "dosi 9.0.0-rc.1"
expect "not one that is too old" "$(found 'dosi 0.0.1' 0)" '"code":"'
expect "not one that fails" "$(found 'dosi 9.0.0' 1)" '"code":"'
expect "not another program's 9x.y output" "$(found 'dosi 9x.y' 0)" '"code":"'
rm -rf "$two"

# A failed download leaves the current release in place.
min 0.1.15; release fail
sh "$P/hooks/ensure-binary.sh" --upgrade >/dev/null 2>&1
[ $? -eq 3 ] && [ "$(current)" = 0.1.17 ] && ok "failed download keeps current" || bad "failed download: current $(current)"
expect "and says why" "$(cat "$T/data/bin/.failed")" "network down"

# A release that changes the model files' format.
unset DOSI_MODEL
models=subject/semantic_models/wh
model=$T/proj/$models/shop.yml
mkdir -p "$T/proj/.datus"
printf '{"version": 1, "models": {"%s/hub.yml": {}}}' "$models" > "$T/proj/.datus/semantichub.lock"
reset() { # <current> <model text>
  rm -rf "$T/data/bin" "$T/data/model-backups" "$T/state"
  release "$1"; sh "$P/hooks/ensure-binary.sh" >/dev/null
  printf 'version: old\n%s\n' "$2" > "$model"
  printf 'version: old\n' > "$T/proj/$models/hub.yml"
  release 0.3.1
}
after_call() {
  printf '{"tool_name":"Bash","tool_input":{"command":"ls"},"cwd":"%s"}' "$T/proj" | python3 "$P/hooks/model-state.py" --after 2>&1
}
min 0.2.3
reset 0.2.4 broken
out=$("$P/bin/dosi-upgrade"); rc=$?
expect "errors under the new release stop the upgrade" "$rc $out" '4 {"code":"models_need_fixes"'
expect "the errors are named" "$out" "\"$models/shop.yml\": [\"$models/shop.yml: bad in x: broken metric\"]"
[ "$(current)" = 0.2.4 ] && grep -q 'version: old' "$model" && [ ! -d "$T/data/model-backups" ] \
  && ok "nothing changed" || bad "stopped upgrade changed something: $(current)"
printf 'version: old\nfixed\n' > "$model"
echo fail > "$T/latest" # a second download would fail
out=$("$P/bin/dosi-upgrade")
expect "after the fix it goes through, without a second download" "$out" '"to":"0.3.1","changed":true,"models":{'
expect "the file is reported" "$out" "\"files\": [\"$models/shop.yml\"]"
grep -q 'version: new' "$model" && grep -q 'version: old' "$T"/data/model-backups/*/$models/shop.yml \
  && ok "rewritten, the original kept" || bad "rewrite or backup missing"
grep -q 'version: old' "$T/proj/$models/hub.yml" && ok "hub snapshot untouched" || bad "hub snapshot rewritten"
case "$(after_call)" in *"model files in its format"*) bad "told twice" ;; *) ok "told once" ;; esac

reset 0.2.4 broken
expect "--force switches despite errors" "$("$P/bin/dosi-upgrade" --force)" '"rewritten": true'
[ "$(current)" = 0.3.1 ] && ok "forced: current moved" || bad "forced: current $(current)"

reset 0.2.4 fine
sed -i.tmp 's/old/new/' "$model"; rm -f "$model.tmp"
expect "no format change: nothing to report" "$("$P/bin/dosi-upgrade")" '"changed":true,"models":null'

# Below the minimum the plugin replaces the release itself.
min 0.2.1; reset 0.2.2 broken; min 0.2.3
sh "$P/hooks/ensure-binary.sh" >/dev/null
[ "$(current)" = 0.3.1 ] && grep -q 'version: old' "$T"/data/model-backups/*/$models/shop.yml \
  && ok "automatic install backs up and goes on" || bad "automatic install: current $(current)"
expect "the agent hears about it after its next call" "$(after_call)" "model files in its format"
case "$(after_call)" in *"model files in its format"*) bad "notice repeated" ;; *) ok "notice given once" ;; esac

[ $fails -eq 0 ] && echo "upgrade: all cases pass" || exit 1
