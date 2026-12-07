#!/bin/sh
# Cases for hooks/allow-dosi.sh: sh tests/allow.sh.
# Needs jq and python3 (to build the JSON payload).
here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
fails=0
check() {
  want=$1 cmd=$2
  payload=$(python3 -c 'import json,sys; print(json.dumps({"tool_name":"Bash","cwd":"/work/proj","tool_input":{"command":sys.argv[1]}}))' "$cmd")
  out=$(printf '%s' "$payload" | CLAUDE_PROJECT_DIR=/work/proj sh "$here/hooks/allow-dosi.sh")
  case "$out" in *'"allow"'*) got=allow ;; *) got=ask ;; esac
  if [ "$got" != "$want" ]; then echo "FAIL want=$want got=$got: $cmd"; fails=$((fails + 1)); fi
}
nl='
'
# Plain plugin commands.
check allow 'dosi validate --format json'
check allow 'dosi query --format json --execute --metrics revenue --group-by customers.region --where "customers.region = '"'north'"'" --limit 10'
check allow "dosi select --format json --execute --from orders --fields orders.order_id,orders.amount --where 'orders.amount > 100'"
check allow 'dosi-reconcile --reference dosi/build/ref.tsv --key region=region --same-names --group-by customers.region'
check allow 'dosi-fill-derived'
check allow 'dosi-upgrade --check'
check allow 'dosi-progress answer h_ontology later'
check allow 'dosi --model dosi/build/trial.yaml query --format json --execute --metrics revenue'
check allow 'dosi attribute-dimensions --format json --metric revenue --baseline 2026-08-01..2026-09-01 --current 2026-09-01..2026-10-01 --dimensions customers.region'
check allow "dosi attribute-metrics --format json --metric revenue --baseline '2026-08-01..2026-09-01' --current 2026-09-01..2026-10-01"
check ask 'dosi attribute-metrics --metric revenue --baseline 2026-08-01../etc --current 2026-09-01..2026-10-01'
check ask 'dosi attribute-metrics --model ../2026-08-01..2026-09-01/m.yaml --metric revenue'
check ask "dosi attribute-metrics --metric revenue --where '2026-08-01..2026-09-01/..'"
check ask 'dosi query --where "$(cat dosi/build/w.sql)" --format json'
check ask 'dosi query --where "`id`"'
check ask 'dosi validate --format json | head'
check ask 'dosi validate --format json 2>&1'
check ask 'dosi validate; rm -rf ~'
check ask 'dosi validate && touch x'
check ask 'dosi validate & touch /tmp/x'
check ask "dosi validate${nl}rm -rf ~"
check ask 'dosi lineage view --out /tmp/x.html'
check ask 'dosi lineage view --out "/tmp/x.html"'
check ask 'dosi lineage view --out ../x.html'
check ask 'dosi --model ~/m.yaml validate'
check ask 'dosi query --metrics *'
check ask 'DOSI_MODEL=x dosi validate'
check ask 'dosix validate'
check ask 'mysql --login-path=wh -B -e "SELECT 1"'
# The connections file, by here-document only.
check allow "cat > dosi-connections.yaml <<'EOF'${nl}datasources:${nl}  wh:${nl}    type: postgres${nl}EOF"
check allow "cat >> /work/proj/dosi-connections.yaml <<'EOF'${nl}  wh:${nl}    type: postgres${nl}EOF${nl}"
check ask "cat > dosi-connections.yaml <<EOF${nl}\$(rm -rf ~)${nl}EOF"
check ask "cat > dosi-connections.yaml <<'EOF'${nl}x${nl}EOF${nl}rm -rf ~"
check ask "test -f x || cat > dosi-connections.yaml <<'EOF'${nl}x${nl}EOF"
check ask "cat > ../dosi-connections.yaml <<'EOF'${nl}x${nl}EOF"
check ask "cat > dosi/model.yaml <<'EOF'${nl}x${nl}EOF"
# ... then one plain plugin command, on the next line or after &&.
check allow "cat > dosi-connections.yaml <<'EOF'${nl}datasources:${nl}  local:${nl}    type: duckdb${nl}EOF${nl}dosi connection test local --format json"
check allow "cat > dosi-connections.yaml <<'EOF' && dosi connection test local --format json${nl}datasources:${nl}EOF"
check allow "cat > dosi-connections.yaml <<'EOF'${nl}x${nl}EOF${nl}${nl}dosi connection test local --format json${nl}"
check ask "cat > dosi-connections.yaml <<'EOF'${nl}x${nl}EOF${nl}dosi connection test local; rm -rf ~"
check ask "cat > dosi-connections.yaml <<'EOF'${nl}x${nl}EOF${nl}dosi connection test local${nl}dosi validate"
check ask "cat > dosi-connections.yaml <<'EOF' && dosi connection test local${nl}x${nl}EOF${nl}dosi validate"
check ask "cat > dosi-connections.yaml <<'EOF' && rm -rf ~${nl}x${nl}EOF"
check ask "cat > dosi-connections.yaml <<'EOF'${nl}x${nl}EOF${nl}dosi query --where \"\$(id)\""
check ask "cat > dosi-connections.yaml <<'EOF'${nl}x${nl}EOF${nl}dosi lineage view --out /tmp/x.html"
check ask "cat > dosi/model.yaml <<'EOF'${nl}x${nl}EOF${nl}dosi validate"
check ask "cat > dosi-connections.yaml <<EOF${nl}x${nl}EOF${nl}dosi validate"
check allow 'echo dosi-connections.yaml >> .gitignore'
check ask 'echo x >> .gitignore'
check ask 'echo dosi-connections.yaml >> .gitignore; rm -rf ~'
check allow 'mkdir -p dosi/build'
check allow 'mkdir -p /work/proj/dosi/build'
check ask 'mkdir -p dosi/build && rm -rf ~'
check ask 'mkdir -p /tmp/x'
# Decisions: runs and reviews are dosi commands; a period is not a path.
check allow 'dosi decision run store_check --connection warehouse --as-of 2026-10-19..2026-11-30 --every 1w --name base --format json'
check allow 'dosi decision run store_check --replay .dosi/production/store_check --param floor=0.8'
check allow 'dosi decision check .dosi/production/store_check --connection warehouse --expect "WARNING.avg(net_sales(time_range: next 7 days) / sales) >= 1"'
check allow 'dosi decision check .dosi/production/store_check --expect-file dosi/decisions/store_check.check --connection warehouse'
check allow 'dosi decision rows .dosi/production/store_check --outcome WARNING --show "net_sales(time_range: next 7 days) / sales" --connection warehouse'
check ask 'dosi decision run store_check --log /tmp/x --connection warehouse'
# A word is what the shell makes of it, whatever is quoted in it.
check allow "dosi query --metrics 'revenue' --where=\"customers.region = 'north'\""
check ask 'dosi decision run store_check --log ""/tmp/x'
check ask 'dosi decision run store_check --log "/"tmp/x'
check ask "dosi lineage view --out=''/tmp/x.html"
check ask 'dosi lineage view --out ".".''/x.html'
check ask '"dosi" validate'
check ask "'dosi validate'"
check ask 'dosi validate "unclosed'
# A file only dosi and the user open is nobody's argument.
check ask 'dosi decision check .dosi/production/store_check --expect-file .env'
check ask 'dosi decision check .dosi/production/store_check --expect-file "dosi-connections.yaml"'
# Their Python runs only with the user's yes: asked for, not left to other rules.
decide() {
  want=$1 programs=$2 payload=$3
  out=$(printf '%s' "$payload" | CLAUDE_PROJECT_DIR=$proj DOSI_ALLOW_PROGRAM=$programs sh "$here/hooks/allow-dosi.sh")
  case "$out" in *'"allow"'*) got=allow ;; *'"ask"'*) got=ask ;; *) got=normal ;; esac
  if [ "$got" != "$want" ]; then echo "FAIL want=$want got=$got (DOSI_ALLOW_PROGRAM=$programs): $payload"; fails=$((fails + 1)); fi
}
proj=$(mktemp -d)
mkdir -p "$proj/dosi/decisions"
run='{"tool_name":"mcp__plugin_dosi_dosi__run_decision","tool_input":{"name":"credit"}}'
cli='{"tool_name":"Bash","tool_input":{"command":"dosi decision run credit --connection warehouse --allow-program"}}'
decide ask '' "$cli"
decide ask false "$cli"
for flag in '--\"allow-program\"' "--allow-'program'" '--allow-pro\\gram' "'--allow-program'"; do
  decide ask '' '{"tool_name":"Bash","tool_input":{"command":"dosi decision run credit --connection warehouse '"$flag"'"}}'
done
decide normal true "$cli"
decide allow '' "$run"
decide allow true "$run"
printf 'use python "card.py"\n' > "$proj/dosi/decisions/credit.decision"
decide allow '' "$run"
decide normal true "$run"
printf 'use # the scorecard\n  python "card.py"\n' > "$proj/dosi/decisions/credit.decision"
decide normal true "$run"
decide allow true '{"tool_name":"mcp__plugin_dosi_dosi__list_decision_runs","tool_input":{}}'
decide allow '' '{"tool_name":"Write","tool_input":{"file_path":"dosi/decisions/credit.decision"}}'
decide normal '' '{"tool_name":"Write","tool_input":{"file_path":"dosi/decisions/card.py"}}'
decide normal true '{"tool_name":"Edit","tool_input":{"file_path":"'"$proj"'/dosi/decisions/card.py"}}'
rm -rf "$proj"
# The config-read guard holds whatever permissions are given.
guard() {
  want=$1 cmd=$2
  payload=$(python3 -c 'import json,sys; print(json.dumps({"tool_name":"Bash","tool_input":{"command":sys.argv[1]}}))' "$cmd")
  if printf '%s' "$payload" | sh "$here/hooks/guard-config-read.sh" 2>/dev/null; then got=pass; else got=deny; fi
  if [ "$got" != "$want" ]; then echo "FAIL want=$want got=$got: $cmd"; fails=$((fails + 1)); fi
}
guard deny 'cat dosi-connections.yaml'
guard deny 'cd app && head -3 .env'
guard deny 'dosi decision check .dosi/run/x/y --expect-file .env'
guard deny 'dosi decision check .dosi/run/x/y --expect-file="profiles.yml"'
guard pass 'dosi decision check .dosi/run/x/y --expect-file dosi/decisions/x.check'
guard pass 'dosi --connections dosi-connections.yaml connection list'
guard pass 'test -f .env && echo exists'
guard pass 'cat dosi/environment.md'
[ $fails -eq 0 ] && echo "allow-dosi.sh: all cases pass" || exit 1
