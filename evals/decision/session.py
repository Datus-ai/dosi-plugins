"""One headless Claude Code session in a project, and what it took."""
import json
import os
import re
import subprocess
from pathlib import Path

# What a user of the plugin would say yes to in these tasks. `DOSI_ALLOW_PROGRAM` is their yes to the decisions' functions.
TOOLS = "Bash,Read,Write,Edit,Skill,Task,ToolSearch"        # of the built-in ones; nothing that reaches past the project
ALLOWED = ["Read", "Write", "Edit", "Skill", "Task", "ToolSearch", "mcp__plugin_dosi_dosi", "Bash(dosi:*)", "Bash(dosi-check-mcp:*)", "Bash(python3:*)", "Bash(python:*)",
           "Bash(ls:*)", "Bash(cat:*)", "Bash(head:*)", "Bash(tail:*)", "Bash(grep:*)", "Bash(find:*)", "Bash(mkdir:*)",
           "Bash(echo:*)", "Bash(wc:*)", "Bash(jq:*)", "Bash(cp:*)", "Bash(sed:*)", "Bash(diff:*)", "Bash(git:*)", "Bash(which:*)", "Bash(cd:*)"]


def environment(bin_dir, data_dir, *, programs):
    """The user's shell: dosi and a Python with dosi-engine on PATH, nothing of this session's."""
    env = {k: v for k, v in os.environ.items() if not k.startswith(("CLAUDE", "DOSI_", "ANTHROPIC_MODEL"))}
    env.update(PATH=f"{bin_dir}:{env['PATH']}", DOSI_DEV_BIN_DIR=str(bin_dir), DOSI_PLUGIN_DATA=str(data_dir))
    env["ENABLE_CLAUDEAI_MCP_SERVERS"] = "false"        # not the account's own connectors
    if programs:
        env["DOSI_ALLOW_PROGRAM"] = "true"
    return env


def run(prompt, project, env, out, *, model, plugin=None, mcp_config=None, allowed=ALLOWED, schema=None, budget=5, timeout=1800):
    """Run a session; the stream goes to `out`, and its summary comes back."""
    command = ["claude", "-p", prompt, "--model", model, "--output-format", "stream-json", "--verbose",
               "--setting-sources", "", "--settings", '{"autoMemoryEnabled": false}', "--max-budget-usd", str(budget)]
    if plugin:
        command += ["--plugin-dir", str(plugin)]
    if mcp_config:
        command += ["--mcp-config", str(mcp_config), "--strict-mcp-config"]
    if schema:
        command += ["--json-schema", json.dumps(schema), "--tools", ""]
    else:
        command += ["--tools", TOOLS if plugin else "ToolSearch", "--allowedTools", ",".join(allowed)]
    out = Path(out)
    with out.open("w") as stream:
        try:
            done = subprocess.run(command, cwd=project, env=env, stdin=subprocess.DEVNULL, stdout=stream,
                                  stderr=subprocess.PIPE, text=True, timeout=timeout)
            error = done.stderr.strip()[-2000:]
        except subprocess.TimeoutExpired:
            error = f"stopped after {timeout} s"
    return {**summarize(out), **({"stderr": error} if error else {})}


def events(stream):
    for line in Path(stream).read_text().splitlines():
        try:
            yield json.loads(line)
        except ValueError:
            continue


def summarize(stream):
    """The session's answer, its cost, and how it worked: tools, refusals, SQL written past the model."""
    calls, errors, results, answer, final, skills = {}, [], {}, "", {}, []
    text, model = [], None
    bypass = 0
    for event in events(stream):
        kind = event.get("type")
        if kind == "system" and event.get("subtype") == "init":
            model = event.get("model")
        if kind == "assistant":
            for block in event["message"].get("content", []):
                if block["type"] == "text":
                    text.append(block["text"])
                if block["type"] == "tool_use":
                    name, given = block["name"], block["input"]
                    calls[block["id"]] = (name, given)
                    if name == "Skill":
                        skills.append(given.get("skill"))
                    command = given.get("command", "") if name == "Bash" else given.get("content", "") if name == "Write" else ""
                    bypass += bool(re.search(r"duckdb|(?i:\bselect\b.+\bfrom\b)", command)) and "dosi select" not in command
        if kind == "user":
            for block in event["message"].get("content", []) if isinstance(event["message"].get("content"), list) else []:
                if block.get("type") != "tool_result":
                    continue
                content = block.get("content")
                content = content if isinstance(content, str) else json.dumps(content, ensure_ascii=False)
                if block.get("is_error"):
                    name, given = calls.get(block["tool_use_id"], ("?", {}))
                    errors.append({"tool": name, "input": json.dumps(given, ensure_ascii=False)[:400], "error": content[:600]})
        if kind == "result":
            final = event
            answer = event.get("result") or ""
    tools = {}
    for name, _ in calls.values():
        tools[name] = tools.get(name, 0) + 1
    usage = final.get("usage", {})
    return {"model": model, "answer": answer, "text": "\n\n".join(text), "structured": final.get("structured_output"),
            "ok": final.get("subtype") == "success", "ended": final.get("subtype"), "cost": final.get("total_cost_usd"),
            "seconds": round(final.get("duration_ms", 0) / 1000), "turns": final.get("num_turns"), "tools": tools,
            "skills": skills, "tool_errors": errors, "sql_past_the_model": bypass,
            "denied": [d.get("tool_name") for d in final.get("permission_denials", [])],
            "tokens": {"in": sum(usage.get(k, 0) for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")),
                       "out": usage.get("output_tokens", 0)}}
