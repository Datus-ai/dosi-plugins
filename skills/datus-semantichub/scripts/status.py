"""Compare the working copy to the last merged snapshot, or record an MR receipt."""
import json
import re
from transfer import cache, check, digest, locked_models, read, run, save, safe


def status(args):
    with locked_models() as state:
        return inspect_local(args, state["models"])


def inspect_local(args, models):
    name = args["localPath"]
    data = read(name)
    value = digest(data) if data else None
    entry = models.get(name)
    uid = args.get("modelUid")
    tracked = next((k for k, v in models.items() if v["modelUid"] == uid), None)
    if tracked and tracked != name:
        if not args.get("confirmMove"):
            return dict(state="tracked_elsewhere", localPath=tracked)
        check(not safe(tracked).exists() and not entry and models[tracked]["contentHash"] == value,
              "MOVE_CONFLICT")
        models[name] = entry = models.pop(tracked)
        save(safe(".datus/semantichub.lock", True), dict(version=1, models=models))
    check(not uid or not entry or uid == entry["modelUid"], "MODEL_IDENTITY_MISMATCH")
    receipt = cache(args, "receipt:" + name)
    if args.get("recordMr"):
        check(args.get("sourceHash"), "RECEIPT_SOURCE_HASH_REQUIRED")
        revision = args.get("revision")
        check(isinstance(uid, str) and uid and isinstance(args.get("mrId"), str) and args["mrId"]
              and type(revision) is int and revision > 0
              and all(isinstance(args.get(key), str) and re.fullmatch(r"sha256:[0-9a-f]{64}", args[key])
                      for key in ("sourceHash", "normalizedHash")), "INVALID_MR_RECEIPT")
        record = {key: args[key] for key in ("modelUid", "mrId", "revision", "sourceHash", "normalizedHash")}
        save(receipt, record)
    previous = json.loads(receipt.read_text()) if receipt.exists() else None
    base = {k: entry[k] for k in ("modelUid", "baseCommit", "contentHash")} if entry else None
    changed = entry and value != entry["contentHash"]
    upstream = entry and (args.get("upstreamCommit", entry["baseCommit"]) != entry["baseCommit"]
                          or args.get("upstreamHash", entry["contentHash"]) != entry["contentHash"])
    state = ("missing" if not data else "untracked" if not entry else "diverged" if changed and upstream
             else "modified" if changed else "behind" if upstream else "clean")
    cached = cache(args, entry["modelUid"] + entry["contentHash"]) if entry else None
    available = bool(cached and cached.is_file() and digest(cached.read_bytes()) == entry["contentHash"])
    return dict(state=state, modelPath=entry["modelPath"] if entry else None, baseCacheAvailable=available,
                localPath=name, modelUid=entry["modelUid"] if entry else None,
                base=base, sourceHash=value, sizeBytes=len(data or b""), receipt=previous)


if __name__ == "__main__":
    run(status)
