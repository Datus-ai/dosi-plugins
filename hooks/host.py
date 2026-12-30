"""Native hook and command adapter. Project state comes from the session API."""

import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.parse import quote, urlsplit
from setup import BIN, SKILLS


def project(data):
    return Path(
        os.getenv("DOSI_PROJECT_DIR")
        or os.getenv("CLAUDE_PROJECT_DIR")
        or data.get("cwd")
        or Path.cwd()
    ).resolve()


def identity():
    # A trusted host identifier is shared between the MCP child and hooks.
    for key in ("DOSI_SESSION_ID", "CODEX_THREAD_ID", "CLAUDE_CODE_SESSION_ID"):
        if os.getenv(key):
            return key + ":" + os.environ[key]
    # A local single-session CLI may expose only its parent process.
    # Never associate unrelated clients by cwd or a global "latest" file.
    pid = os.getppid()
    for _ in range(6):
        if pid <= 1:
            break
        try:
            line = subprocess.check_output(
                ["ps", "-p", str(pid), "-o", "ppid=,comm="],
                stderr=subprocess.DEVNULL,
                text=True,
            ).strip()
            parent, cmd = line.split(None, 1)
            if Path(cmd).name in ("claude", "codex"):
                return f"{Path(cmd).name}:{pid}"
            pid = int(parent)
        except (OSError, ValueError, subprocess.SubprocessError):
            break
    return None


def descriptor():
    key = identity()
    if not key:
        return None
    base = (
        Path(os.getenv("XDG_RUNTIME_DIR") or Path.home() / ".cache") / "dosi-sessions"
    )
    folder = base / hashlib.sha256(key.encode()).hexdigest()
    folder.mkdir(parents=True, mode=0o700, exist_ok=True)
    stat = folder.lstat()
    if folder.is_symlink() or stat.st_uid != os.getuid() or stat.st_mode & 0o077:
        raise ValueError("A private session directory is required")
    return folder / "connection.json"


def serve(args):
    binary = BIN / "dosi-server"
    if not binary.is_file() or not (SKILLS / "dosi-connect/SKILL.md").is_file():
        sys.exit("Install Dosi with dosi-setup and reconnect.")
    file = descriptor()
    if file is None:
        file = Path(tempfile.mkdtemp(prefix="dosi-client-")) / "connection.json"
    elif file.exists():
        pid = json.loads(file.read_text())["pid"]
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            file.unlink(missing_ok=True)
        else:
            sys.exit("Dosi is already attached to this session")
    options = [
        "--project",
        str(project({})),
        "--mcp-stdio",
        "--local-http",
        "--session-file",
        str(file),
    ]
    for key, flag in (
        ("DOSI_MODEL", "model"),
        ("DOSI_ONTOLOGY", "ontology"),
        ("DOSI_RECORDS", "records"),
        ("DOSI_BUILD_DIR", "build-dir"),
        ("DOSI_CONNECTIONS", "connections"),
        ("DOSI_DECISIONS", "decisions"),
    ):
        if os.getenv(key):
            options += ["--" + flag, os.environ[key]]
    for key, flag in (
        ("DOSI_ONLY_METRICS", "only-metric"),
        ("DOSI_VISIBLE_DATASOURCES", "visible-datasource"),
    ):
        if key in os.environ:
            names = os.environ[key].split(",")
            if not all(name.strip() for name in names):
                sys.exit("Empty permission scope")
            for name in names:
                options += ["--" + flag, name.strip()]
    if args == ["--mcp-static-catalog"]:
        options += args
    elif args:
        sys.exit("Unknown host option")
    os.execv(binary, [str(binary), *options])


class ConfirmationRequired(ValueError):
    pass


class SessionNotAttached(ValueError):
    pass


class Client:
    def __init__(self, root):
        file = descriptor()
        if file is None:
            raise ValueError("Cannot identify the Dosi session")
        if not file.is_file():
            raise SessionNotAttached("Dosi is not attached to this session")
        info = json.loads(file.read_text())
        if Path(info["root"]).resolve() != root:
            raise ValueError("The session has changed projects. Reconnect Dosi.")
        url = urlsplit(info["url"])
        if url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port:
            raise ValueError("Invalid session")
        self.port = url.port
        self.token = info["token"]

    def request(self, path, body=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        try:
            conn.request(
                "GET" if body is None else "POST",
                "/v1/" + path,
                None if body is None else json.dumps(body),
                {
                    "Authorization": "Bearer " + self.token,
                    "Content-Type": "application/json",
                },
            )
            response = conn.getresponse()
            data = response.read()
            if response.status != 200:
                raise ValueError(f"Dosi refused the request ({response.status})")
            return data if path.endswith(".html") else json.loads(data)
        finally:
            conn.close()

    def command(self, args):
        action, *tail = args or ["status"]
        if action == "connect":
            if not tail or tail == ["list"]:
                return self.request("connections")
            if tail == ["discover"]:
                return self.request("connections/discover")
            if tail[0] not in ("test", "save"):
                raise ValueError("Choose discover, list, test, or save")
            body = json.loads(" ".join(tail[1:]))
            if tail[0] == "save" and body.get("confirm") is not True:
                raise ConfirmationRequired("Confirm the save first")
            return self.request("connections/" + tail[0], body)
        project = self.request("project")
        if action in ("status", "refresh"):
            if "paths" in project:
                try:
                    project.update(self.feedback())
                except (ValueError, OSError, http.client.HTTPException):
                    project["project_validation"] = None
            return project
        if action == "validate":
            return self.request("project/validate", {"changed": tail})
        if action not in ("metrics", "lineage"):
            raise ValueError("Unknown Dosi command")
        key = next((a[6:] for a in tail if a.startswith("model=")), None)
        choices = [m for m in project["models"] if key is None or m["id"] == key]
        if len(choices) != 1:
            return {"choose_model": project["models"]}
        mid = choices[0]["id"]
        if action == "metrics":
            # Only the catalog summary goes into the conversation. The full
            # API rows also carry program-only input schemas and expressions.
            rows = self.request("metrics?model=" + quote(mid))
            fields = (
                "name",
                "display_name",
                "kind",
                "description",
                "subject_path",
                "unit",
                "datasets",
            )
            return [
                {k: row[k] for k in fields if row.get(k) is not None} for row in rows
            ]
        body = self.request("models/" + quote(mid) + "/lineage.html")
        with tempfile.NamedTemporaryFile(
            prefix="dosi-lineage-", suffix=".html", delete=False
        ) as out:
            out.write(body)
        metric = next((a for a in tail if not a.startswith("model=")), None)
        return {
            "file": out.name,
            "url": Path(out.name).as_uri()
            + ("#path=metric:" + quote(metric, safe="") if metric else ""),
        }

    def feedback(self, path=None):
        result = self.request("project/validate", {"changed": [path] if path else []})
        # A clean edit can coexist with earlier errors in other files.
        output = {
            "project_validation": {
                key: result[key]
                for key in ("valid", "models_valid", "validated_decisions")
            },
            "full": result["full"],
        }
        if result["related"]:
            output["diagnostics"] = result["related"]
        return output


def hook(event, data):
    if event == "PreToolUse":
        if data.get("tool_name", "").endswith("__run_decision"):
            return {
                "hookEventName": event,
                "permissionDecision": "ask",
                "permissionDecisionReason": "Run the decision and create a record?",
            }
        return None
    if event == "UserPromptSubmit":
        prompt = data.get("prompt", "").strip()
        if not re.match(r"^dosi (connect|lineage|metrics|status)( |$)", prompt):
            return None
    try:
        client = Client(project(data))
        if event == "SessionStart":
            output = client.command(["status"])
        elif event == "UserPromptSubmit":
            output = client.command(
                prompt.split(maxsplit=3)[1:]
                if prompt.startswith("dosi connect ")
                else prompt.split()[1:]
            )
        elif event == "PostToolUse":
            args = data.get("tool_input", {})
            path = args.get("file_path") or args.get("path")
            if path and not str(path).endswith(
                (".yaml", ".yml", ".decision", ".check", ".json")
            ):
                return None
            output = client.feedback(path)
        else:
            return None
        text = json.dumps(output, ensure_ascii=False)
    except ConfirmationRequired:
        text = json.dumps({"saved": False, "confirmation_required": True})
    except (ValueError, OSError, KeyError, TypeError, http.client.HTTPException) as exc:
        # The host may start MCP after this hook returns. Let the next command
        # check the session instead of telling the model to stop and reconnect.
        if event == "SessionStart" and isinstance(exc, SessionNotAttached):
            return None
        text = "Dosi is unavailable for this session. Check setup and reconnect before retrying."
    return {"hookEventName": event, "additionalContext": text}


if __name__ == "__main__":
    mode, *args = sys.argv[1:]
    if mode == "serve":
        serve(args)
    elif mode == "command":
        try:
            print(json.dumps(Client(project({})).command(args), ensure_ascii=False))
        except (
            ValueError,
            OSError,
            KeyError,
            TypeError,
            http.client.HTTPException,
        ) as e:
            sys.exit(str(e))
    elif mode == "hook":
        data = json.load(sys.stdin)
        result = hook(args[0] if args else data["hook_event_name"], data)
        if result:
            print(json.dumps({"hookSpecificOutput": result}))
