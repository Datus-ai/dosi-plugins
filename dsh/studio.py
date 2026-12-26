"""The Datus Studio address for the Dosi page (studio.mjs): read, check, change.

The address is the one setting that `bin/datus-studio setup` writes and file
transfers read, under the same rules. Prints one JSON object. Only the user's
own request on the page calls `set`.
"""
import contextlib
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
import http.client
import io
import json
from pathlib import Path
import re
import ssl
import sys

sys.dont_write_bytecode = True
SETUP = str(Path(__file__).resolve().parents[1] / "bin/datus-studio")
spec = spec_from_loader("datus_studio", SourceFileLoader("datus_studio", SETUP))
setup = module_from_spec(spec)
spec.loader.exec_module(setup)
transfer = setup.transfer


def answer(action, address=None):
    if action == "get":
        try:
            return {"origin": transfer.origin(), "public": transfer.PUBLIC}
        except (ValueError, OSError):
            return {"error": "untrusted_setting", "public": transfer.PUBLIC}
    try:
        origin = transfer.validate_origin(re.sub(r"(/mcp|/)$", "", address.strip()))
    except ValueError:
        return {"error": "invalid_address"}
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            metadata = setup.discover(origin)
    except setup.SetupError as error:
        return {"error": "not_studio", "reason": str(error)}
    except ssl.SSLCertVerificationError:
        return {"error": "untrusted_certificate"}
    except (OSError, http.client.HTTPException) as error:
        return {"error": "unreachable", "reason": type(error).__name__}
    if action == "set":
        try:
            transfer.atomic(transfer.CONFIG, origin.encode())
        except OSError as error:
            return {"error": "not_saved", "reason": type(error).__name__}
    # DeepSeek Harness has no client ID of its own: it registers one.
    return {"origin": origin, "registers": isinstance(metadata.get("registration_endpoint"), str)}


if __name__ == "__main__":
    print(json.dumps(answer(*sys.argv[1:3])))
