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
check allow 'dosi skill show dosi-modeling/window'
check allow 'dosi-upgrade --check'
check allow 'dosi-upgrade --layout --to local'
check ask 'dosi-upgrade --move --to local'
check ask 'dosi-reconcile --same-names'
check allow 'dosi --model .dosi/build/trial.yaml query --format json --execute --metrics revenue'
check allow 'dosi attribute-dimensions --format json --metric revenue --baseline 2026-08-01..2026-09-01 --current 2026-09-01..2026-10-01 --dimensions customers.region'
check allow "dosi attribute-metrics --format json --metric revenue --baseline '2026-08-01..2026-09-01' --current 2026-09-01..2026-10-01"
check ask 'dosi attribute-metrics --metric revenue --baseline 2026-08-01../etc --current 2026-09-01..2026-10-01'
check ask 'dosi attribute-metrics --model ../2026-08-01..2026-09-01/m.yaml --metric revenue'
check ask "dosi attribute-metrics --metric revenue --where '2026-08-01..2026-09-01/..'"
check ask 'dosi query --where "$(cat .dosi/build/w.sql)" --format json'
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
check ask "cat > subject/semantic_models/wh/shop.yml <<'EOF'${nl}x${nl}EOF"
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
check ask "cat > subject/semantic_models/wh/shop.yml <<'EOF'${nl}x${nl}EOF${nl}dosi validate"
check ask "cat > dosi-connections.yaml <<EOF${nl}x${nl}EOF${nl}dosi validate"
check allow 'echo dosi-connections.yaml >> .gitignore'
check ask 'echo x >> .gitignore'
check ask 'echo dosi-connections.yaml >> .gitignore; rm -rf ~'
check allow 'mkdir -p .dosi/build'
check allow 'mkdir -p /work/proj/.dosi/build'
check ask 'mkdir -p .dosi/build && rm -rf ~'
check ask 'mkdir -p /tmp/x'
# What does more than read, inside the project too.
check ask 'dosi --policy-library ./libduckdb.dylib --policy-config policy.yml query --metrics revenue --execute'
check ask 'dosi query --metrics revenue --policy-library=./lib.so'
check ask 'dosi query --metrics revenue --"policy-config" policy.yml'
check ask 'dosi migrate conf --from dbt --out .dosi/build/test.yaml'
check ask 'dosi lineage dump --out report.json'
check ask 'dosi lineage view --no-open --out=.dosi/build/lineage.html'
check allow 'dosi lineage dump --datasource local'
# Decisions: trials and reviews are dosi commands; a period is not a path. A run
# without --no-log leaves a record, as run_decision does.
check allow 'dosi decision run store_check --no-log --connection warehouse --as-of 2026-10-19..2026-11-30 --every 1w --format json'
check allow 'dosi decision --decisions decisions run store_check --replay .dosi/production/store_check --param floor=0.8 --no-log'
check ask 'dosi decision run store_check --connection warehouse --production --label v1'
check ask 'dosi decision --decisions decisions "run" store_check --replay .dosi/production/store_check'
check ask 'dosi decision run store_check --label=--no-log'
check allow 'dosi decision check .dosi/production/store_check --connection warehouse --expect "WARNING.avg(net_sales(time_range: next 7 days) / sales) >= 1"'
check allow 'dosi decision check .dosi/production/store_check --expect-file decisions/store_check/goal.check --connection warehouse'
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
bash_call() { python3 -c 'import json,sys; print(json.dumps({"tool_name":"Bash","tool_input":{"command":sys.argv[1]}}))' "$1"; }
proj=$(mktemp -d)
cli='{"tool_name":"Bash","tool_input":{"command":"dosi decision run credit --connection warehouse --allow-program"}}'
decide ask '' "$cli"
decide ask false "$cli"
for flag in '--\"allow-program\"' "--allow-'program'" '--allow-pro\\gram' "'--allow-program'"; do
  decide ask '' '{"tool_name":"Bash","tool_input":{"command":"dosi decision run credit --connection warehouse '"$flag"'"}}'
done
for cmd in 'cd app && dosi decision run credit --allow-program' '/opt/bin/dosi decision run credit --allow-program' \
  'timeout 60 dosi decision run credit --allow-program | head' 'X=$(dosi decision run credit --allow-program)' \
  "dosi decision run credit \\${nl}  --allow-program" "cat <<'EOF'${nl}x${nl}EOF${nl}dosi decision run credit --allow-program"; do
  decide ask '' "$(bash_call "$cmd")"
done
# Naming them runs nothing.
for cmd in 'git commit -m "dosi: --allow-program docs"' 'grep -rn "dosi decision run --allow-program" README.md' \
  "git commit -m \"dosi${nl}${nl}dosi decision run --allow-program\"" "cat > run.sh <<'EOF'${nl}dosi decision run credit --allow-program${nl}EOF" \
  'dosi validate; grep -- --allow-program README.md'; do
  decide normal '' "$(bash_call "$cmd")"
done
decide normal true "$cli"
# The tools that only read, by name; run_decision writes a record and may run a
# decision's Python, so the user is asked, whatever the server allows.
tool_call() { printf '{"tool_name":"mcp__plugin_dosi_dosi__%s","tool_input":{}}' "$1"; }
for tool in list_models list_metrics get_metric list_datasets get_dataset query_metrics select_records compile_metrics \
  compile_select attribute_metrics attribute_dimensions validate materialize_verify describe_concept find_concept_paths \
  list_decisions describe_decision list_decision_runs list_decision_rows diff_decision_runs check_decision_runs; do
  decide allow '' "$(tool_call $tool)"
done
decide normal '' "$(tool_call run_decision)"
decide normal true "$(tool_call run_decision)"
decide normal '' "$(tool_call run_query)"
# Models, ontologies, decisions and scratch files, but no code and nothing else
# in these folders or beside them.
write() { printf '{"tool_name":"Write","tool_input":{"file_path":"%s"}}' "$1"; }
for file in subject/semantic_models/wh/shop.yml "$proj/subject/semantic_models/wh/shop.yml" subject/ontology/shop.yaml \
  decisions/credit/definition.decision "$proj/decisions/credit/goal.check" .dosi/build/client.txt; do
  decide allow '' "$(write "$file")"
done
for file in decisions/credit/card.py "$proj/decisions/credit/card.py" .dosi/build/x.py decisions/0001-record.md \
  subject/notes.md dosi/model.yaml /elsewhere/subject/semantic_models/wh/shop.yml subject/semantic_models/../../x.yml; do
  decide normal '' "$(write "$file")"
done
# A link leads out of the project: its folder, one above it, or the file itself.
outside=$(mktemp -d)
mkdir -p "$proj/subject/semantic_models/real" "$proj/subject/semantic_models/shared"
ln -s "$outside" "$proj/subject/semantic_models/wh"
ln -s "$outside/gone" "$proj/subject/semantic_models/gone"
ln -s "$outside/shop.yml" "$proj/subject/semantic_models/real/shop.yml"
ln -s real "$proj/subject/semantic_models/alias"
for file in "$proj/subject/semantic_models/wh/shop.yml" subject/semantic_models/wh/new/shop.yml \
  subject/semantic_models/gone/shop.yml subject/semantic_models/real/shop.yml; do
  decide normal '' "$(write "$file")"
done
for file in subject/semantic_models/real/other.yml subject/semantic_models/alias/other.yml; do
  decide allow '' "$(write "$file")"
done
rm -r "$outside"
rm -rf "$proj"
[ $fails -eq 0 ] && echo "allow-dosi.sh: all cases pass" || exit 1
