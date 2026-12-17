"""Read-only preflight. No credentials, transfer tickets or HTTP requests."""
from contextlib import closing
import json
import os
from pathlib import Path
import re
import shutil
import ssl
import subprocess

from transfer import check, checked_origin, connection, digest, lock, read, run

ROOT = Path(__file__).resolve().parents[3]


def dosi_version():
    minimum = (ROOT / "DOSI_MIN_VERSION").read_text().strip()
    required = tuple(map(int, minimum.split(".")))
    # Probe installed releases only. Invoking the shim can start an installer.
    candidates = []
    if os.getenv("DOSI_DEV_BIN_DIR"):
        candidates.append(("development", Path(os.environ["DOSI_DEV_BIN_DIR"]) / "dosi"))
    cache = Path.home() / ".cache/dosi-plugins"
    data = os.getenv("DOSI_PLUGIN_DATA")
    claude = os.getenv("CLAUDE_PLUGIN_DATA")
    if not data and claude and re.fullmatch("dosi(?:-.*)?", Path(claude).name):
        data = claude
    for directory in ([Path(data)] if data else [cache, cache / "codex"]):
        current = directory / "bin/current"
        if (current / ".ok").is_file():
            candidates.append(("plugin", current / "dosi"))
    binary = shutil.which("dosi")
    if binary:
        candidates.append(("PATH", Path(binary)))

    versions = {}
    for source, path in candidates:
        if (not path.is_absolute() or not os.access(path, os.X_OK)
                or Path.cwd() in path.resolve().parents or path.resolve() == ROOT / "bin/dosi"):
            continue
        try:
            result = subprocess.run([str(path), "--version"], cwd=ROOT,
                                    stdin=subprocess.DEVNULL, capture_output=True, timeout=4)
        except (OSError, subprocess.TimeoutExpired):
            continue
        match = re.fullmatch(rb"dosi v?(\d+\.\d+\.\d+)(-[\w.-]+)?(?:\+[\w.-]+)?", result.stdout.strip())
        if not match or result.returncode:
            continue
        version = match[1].decode()
        versions[source] = version + (match[2] or b"").decode()
        number = tuple(map(int, version.split(".")))
        if number > required or (number == required and not match[2]):
            return dict(minimum=minimum, version=versions[source], source=source)
    return dict(minimum=minimum, found=versions, warning="DOSI_TOO_OLD" if versions else "DOSI_UNAVAILABLE")


def inspect_model(args):
    name = args.get("localPath")
    data = read(name)
    check(data is not None or args["operation"] != "push", "MODEL_MISSING")
    try:
        models = lock()["models"]
        for entry in models.values():
            check(all(isinstance(value, str) and value for value in entry.values())
                  and re.fullmatch(r"[a-f0-9]{40}", entry["baseCommit"])
                  and re.fullmatch(r"sha256:[a-f0-9]{64}", entry["contentHash"]), "INVALID_BASE")
        entry = models.get(name)
        uid = args.get("modelUid")
        if uid:
            check(not entry or entry["modelUid"] == uid, "MODEL_IDENTITY_MISMATCH")
            check(not any(k != name and v["modelUid"] == uid for k, v in models.items()),
                  "TRACKED_ELSEWHERE")
        if not entry:
            check(not uid or args["operation"] != "push", "BASE_MISSING")
            return "untracked" if data else "new_destination"
        if not data:
            return "missing"
        return "clean" if digest(data) == entry["contentHash"] else "modified"
    except (KeyError, TypeError, AttributeError, json.JSONDecodeError):
        raise ValueError("INVALID_BASE") from None


def doctor(args):
    operation = args.get("operation")
    check(operation in ("pull", "push", "recover"), "INVALID_OPERATION")
    scopes = args.get("scopes")
    check(isinstance(scopes, list) and all(isinstance(s, str) for s in scopes), "INVALID_SCOPES")
    required = {"context.read", "hub.read", "hub.export" if operation != "push" else "hub.mr.write"}
    missing = sorted(required.difference(scopes))
    errors = ["MISSING_SCOPES"] if missing else []
    report = dict(missingScopes=missing, errors=errors, warnings=[], tls="skipped")
    if operation == "push" and "hub.export" not in scopes:
        report["warnings"].append("WRITEBACK_SCOPE_MISSING")

    try:
        checked_origin(args)
        report["tls"] = "failed"
        with closing(connection(args, timeout=5)) as client:
            client.connect()
        report["tls"] = "verified"
    except ssl.SSLCertVerificationError:
        errors.append("TLS_CERTIFICATE_UNTRUSTED")
    except PermissionError:
        errors.append("NETWORK_ACCESS_DENIED" if report["tls"] != "skipped" else "LOCAL_ACCESS_DENIED")
    except OSError:
        errors.append("TRANSFER_UNAVAILABLE" if report["tls"] != "skipped" else "LOCAL_ACCESS_DENIED")
    except ValueError as error:
        errors.append(str(error) if str(error) in ("IDENTITY_MISMATCH", "UNTRUSTED_INSTALL")
                      else "UNTRUSTED_INSTALL")
    try:
        report["model"] = inspect_model(args)
    except OSError:
        errors.append("LOCAL_ACCESS_DENIED")
    except ValueError as error:
        errors.append(str(error) if re.fullmatch("[A-Z_]{3,50}", str(error)) else "INVALID_MODEL")
    try:
        report["dosi"] = dosi_version()
    except (OSError, ValueError, RuntimeError):
        report["dosi"] = dict(warning="DOSI_UNAVAILABLE")
    if "warning" in report["dosi"]:
        report["warnings"].append(report["dosi"]["warning"])
    return dict(report, ok=not errors)


if __name__ == "__main__":
    run(doctor)
