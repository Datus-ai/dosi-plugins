"""One proof per file. All commands take a single JSON object on stdin."""
import base64
from contextlib import contextmanager
import fcntl
import datetime
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import ssl
import stat
import sys
import tempfile
import time
from urllib.parse import urlsplit

MAX = 5242880
PUBLIC = "https://studio.datus.ai"
CONFIG = Path.home() / ".config/dosi/datus_host"
# The official site's firewall answers 403 to a request without one.
AGENT = {"User-Agent": "dosi-plugins"}


def check(ok, code):
    if not ok:
        raise ValueError(code)


def origin():
    check(not CONFIG.is_symlink(), "UNTRUSTED_INSTALL")
    if not CONFIG.exists():
        return PUBLIC
    check(CONFIG.is_file() and CONFIG.stat().st_uid == os.getuid()
          and not CONFIG.stat().st_mode & 0o022, "UNTRUSTED_INSTALL")
    return validate_origin(CONFIG.read_text().strip())


def validate_origin(value):
    match = re.fullmatch(r"https://([A-Za-z0-9.-]+)(?::([0-9]{1,5}))?", value)
    check(match and all(re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?", label)
                        for label in match[1].split(".")), "UNTRUSTED_INSTALL")
    port = int(match[2] or 443)
    check(0 < port <= 65535, "UNTRUSTED_INSTALL")
    return "https://" + match[1].lower() + (f":{port}" if port != 443 else "")


def install_origin(value):
    """Publish once, without replacing a concurrent installer or existing host."""
    data = validate_origin(value).encode()
    CONFIG.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=CONFIG.parent) as temp:
        temp.write(data)
        temp.flush()
        os.link(temp.name, CONFIG)


def digest(data):
    return "sha256:" + hashlib.sha256(data).hexdigest()


def b64(data):
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def safe(name, internal=False):
    check(isinstance(name, str) and name and "\\" not in name and len(name) <= 1024
          and not any(ord(c) < 32 for c in name), "UNSAFE_PATH")
    parts = name.split("/")
    path = Path.cwd()
    for part in parts:
        check(part not in ("", ".", "..") and not part.lower().startswith((".git", ".env"))
              and (internal or not part.startswith(".")), "UNSAFE_PATH")
        path /= part
        check(not path.is_symlink(), "UNSAFE_PATH")
    if path.exists():
        check(path.is_file() and path.stat().st_nlink == 1, "UNSAFE_PATH")
    if not internal:
        check(path.suffix.lower() in (".yaml", ".yml")
              and path.stem.lower() not in ("dosi-connections", "secrets", "profiles", "connections", "credentials", "secrets.env"),
              "PROTECTED_FILE")
    return path


def read(name):
    path = safe(name)
    if not path.exists():
        return None
    with path.open("rb") as stream:
        data = stream.read(MAX + 1)
    check(0 < len(data) <= MAX, "INVALID_SIZE")
    data.decode("utf8")
    return data


def atomic(path, data, guard=None):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        temp.write(data)
        temp.flush()
        os.fsync(temp.fileno())
    try:
        if guard:
            guard()
        os.replace(temp.name, path)
    finally:
        Path(temp.name).unlink(missing_ok=True)


def save(path, value):
    atomic(path, (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode())


def checked_origin(args):
    endpoint = origin()
    user = args.get("userId")
    check(args.get("server") == endpoint + "/mcp" and isinstance(user, str) and user,
          "IDENTITY_MISMATCH")
    return endpoint


def connection(args, timeout):
    return https_connection(checked_origin(args), timeout)


def https_connection(address, timeout):
    endpoint = urlsplit(address).netloc
    context = ssl.create_default_context()
    # Some macOS Python installations ship without a populated CA bundle.
    # Respect an explicitly configured trust store, even when it is empty.
    if (sys.platform == "darwin" and not context.cert_store_stats()["x509_ca"]
            and not any(key in os.environ for key in ("SSL_CERT_FILE", "SSL_CERT_DIR"))
            and Path("/etc/ssl/cert.pem").is_file()):
        context.load_verify_locations(cafile="/etc/ssl/cert.pem")
    return http.client.HTTPSConnection(endpoint, timeout=timeout, context=context)


def private(args):
    checked_origin(args)
    server, user = args["server"], args["userId"]
    key = digest(json.dumps([server, user, str(Path.cwd())]).encode())[7:]
    root = Path.home() / ".datus-semantic-hub"
    check(Path.cwd() not in root.parents and not root.is_symlink() and root != Path.cwd(), "UNSAFE_CACHE")
    for path in (root, root / key):
        check(not path.is_symlink(), "UNSAFE_CACHE")
        path.mkdir(mode=0o700, exist_ok=True)
        info = path.stat()
        check(info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o700, "UNSAFE_CACHE")
    return root / key


def cache(args, label):
    path = private(args) / digest(label.encode())[7:]
    check(not path.is_symlink(), "UNSAFE_CACHE")
    return path


@contextmanager
def locked_models():
    # Replacing the lock file changes its inode. Serialize on the stable
    # repository directory, and read the current file only after acquiring it.
    fd = os.open(".", os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield lock()
    finally:
        os.close(fd)


def lock():
    path = safe(".datus/semantichub.lock", True)
    state = json.loads(path.read_text()) if path.exists() else {"version": 1, "models": {}}
    check(state["version"] == 1, "INVALID_BASE")
    known = set()
    for key, model in state["models"].items():
        safe(key)
        check(set(model) == {"modelUid", "modelPath", "contentHash", "baseCommit"}
              and model["modelUid"] not in known, "INVALID_BASE")
        known.add(model["modelUid"])
    return state


def proof_path(args):
    token = args["localId"]
    check(re.fullmatch("[a-f0-9]{48}", token), "INVALID_LOCAL_ID")
    path = private(args) / ("proof-" + token)
    check(not path.is_symlink(), "UNSAFE_CACHE")
    return path


def prepare(args):
    root = private(args)
    for path in root.glob("proof-*"):
        if not path.is_symlink() and path.stat().st_mtime < time.time() - 180:
            path.unlink(missing_ok=True)
    if args.get("cancel"):
        proof_path(args).unlink(missing_ok=True)
        return {"state": "cancelled"}
    direction, name = args["direction"], args["localPath"]
    check(direction in ("upload", "download"), "WRONG_DIRECTION")
    data = read(name)
    current = digest(data) if data is not None else None
    if direction == "upload":
        check(current and current == args.get("sourceHash"), "LOCAL_CHANGED")
    verifier = b64(secrets.token_bytes(32))
    token = secrets.token_hex(24)
    expiry = int(time.time()) + 180
    save(root / ("proof-" + token), dict(verifier=verifier, expires=expiry, localPath=name,
                                       direction=direction, current=current))
    return dict(localId=token, challenge=b64(hashlib.sha256(verifier.encode("ascii")).digest()),
                expiresAt=datetime.datetime.fromtimestamp(expiry, datetime.timezone.utc).isoformat().replace("+00:00", "Z"))


def request(args, direction, data=None):
    path = proof_path(args)
    check(path.is_file(), "TRANSFER_EXPIRED")
    with path.open() as stream:
        path.unlink()
        record = json.load(stream)
    check(record["expires"] > time.time(), "TRANSFER_EXPIRED")
    check(record["direction"] == direction and safe(record["localPath"]) == safe(args["localPath"]), "WRONG_DIRECTION")
    check(direction != "upload" or digest(data) == record["current"], "LOCAL_CHANGED")
    token = args["transferId"]
    check(re.fullmatch("[A-Za-z0-9_-]{1,128}", token), "INVALID_TRANSFER")
    conn = None
    try:
        conn = connection(args, timeout=45)
        conn.request("PUT" if data else "POST", f"/transfers/{token}/{direction}", data,
                     {"X-Datus-Transfer-Proof": record["verifier"], "Content-Type": "application/octet-stream", **AGENT})
        res = conn.getresponse()
        if res.status != 200:
            check(not 300 <= res.status < 400, "REDIRECT_DENIED")
            code = json.loads(res.read(4096)).get("code", "")
            raise ValueError(code if re.fullmatch("[A-Z_]{3,50}", code) else "TRANSFER_FAILED")
        body = res.read(MAX + 1)
        check(len(body) <= MAX, "FILE_TOO_LARGE")
        if direction == "download":
            check(res.getheader("X-Datus-Model-Uid") == args["modelUid"], "MODEL_IDENTITY_MISMATCH")
        return body, record["current"]
    except ssl.SSLCertVerificationError:
        raise ValueError("TLS_CERTIFICATE_UNTRUSTED") from None
    except PermissionError:
        raise ValueError("NETWORK_ACCESS_DENIED") from None
    except (OSError, http.client.HTTPException):
        raise ValueError("TRANSFER_UNAVAILABLE") from None
    finally:
        if conn is not None:
            conn.close()


def run(handler):
    try:
        args = json.load(sys.stdin)
        check(not set(args).intersection({"url", "host", "verifier", "token", "datus_host"}), "UNTRUSTED_INPUT")
        print(json.dumps(handler(args), ensure_ascii=False))
    except Exception as error:
        # Never return exception messages containing host paths, URLs or proofs.
        if isinstance(error, PermissionError):
            code = "LOCAL_ACCESS_DENIED"
        elif isinstance(error, ValueError) and re.fullmatch("[A-Z_]{3,50}", str(error)):
            code = str(error)
        else:
            code = "OPERATION_FAILED"
        print(json.dumps({"error": code}))
        sys.exit(1)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--config":
        # Only the human installer supplies this option, never a tool response.
        try:
            key, address = sys.argv[2].split("=", 1)
            check(key == "datus_host", "UNTRUSTED_INSTALL")
            atomic(CONFIG, validate_origin(address).encode())
            print('{"state":"configured"}')
        except Exception:
            print('{"error":"UNTRUSTED_INSTALL"}')
            sys.exit(1)
    else:
        run(prepare)
