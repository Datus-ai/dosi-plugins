"""Bounded local diff against cached merged bytes."""
import difflib
from transfer import cache, check, digest, lock, read, run


def diff(args):
    name = args["localPath"]
    base = lock()["models"].get(name)
    before = cache(args, base["modelUid"] + base["contentHash"]).read_bytes() if base else b""
    check(not base or digest(before) == base["contentHash"], "BASE_MISMATCH")
    after = read(name) or b""
    result = dict(changed=before != after, summary=dict(beforeBytes=len(before), afterBytes=len(after)), truncated=False)
    if not args.get("summaryOnly", True):
        limit = max(0, min(args.get("maxBytes", 2048), 8192))
        excerpt = bytearray()
        for line in difflib.unified_diff(before.decode().splitlines(True), after.decode().splitlines(True)):
            excerpt.extend(line.encode())
            if len(excerpt) > limit:
                result["truncated"] = True
                break
        result["excerpt"] = excerpt[:limit].decode("utf8", errors="ignore")
    return result


if __name__ == "__main__":
    run(diff)
