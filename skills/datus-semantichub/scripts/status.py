"""Compare the working copy to the last merged snapshot, or record an MR receipt."""
import json
from transfer import cache, check, digest, lock, read, run, save, safe


def status(args):
    name = args["localPath"]
    models = lock()["models"]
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
        record = {key: args[key] for key in ("modelUid", "mrId", "revision", "sourceHash", "normalizedHash")}
        save(receipt, record)
    previous = json.loads(receipt.read_text()) if receipt.exists() else None
    base = {k: entry[k] for k in ("modelUid", "baseCommit", "contentHash")} if entry else None
    changed = entry and value != entry["contentHash"]
    upstream = entry and (args.get("upstreamCommit", entry["baseCommit"]) != entry["baseCommit"]
                          or args.get("upstreamHash", entry["contentHash"]) != entry["contentHash"])
    state = ("missing" if not data else "untracked" if not entry else "diverged" if changed and upstream
             else "modified" if changed else "behind" if upstream else "clean")
    return dict(state=state, localPath=name, modelUid=entry["modelUid"] if entry else None,
                base=base, sourceHash=value, sizeBytes=len(data or b""), receipt=previous)


if __name__ == "__main__":
    run(status)
