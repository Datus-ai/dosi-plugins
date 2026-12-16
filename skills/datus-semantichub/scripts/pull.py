"""Install merged bytes or recover an authorized MR without moving its base."""
import json
import os
import re
from transfer import atomic, cache, check, digest, locked_models, read, request, run, safe, save


def pull(args):
    name, uid, target = args["localPath"], args["modelUid"], args["contentHash"]
    path = safe(name)
    commit = args.get("snapshotCommit")
    check(not commit or re.fullmatch("[a-f0-9]{40}", commit), "INVALID_COMMIT")
    data, expected = request(args, "download")
    check(0 < len(data) == args["sizeBytes"] and digest(data) == target, "HASH_MISMATCH")
    data.decode("utf8")
    with locked_models() as state:
        models = state["models"]
        check(not any(v["modelUid"] == uid and k != name for k, v in models.items()), "TRACKED_ELSEWHERE")
        base = models.get(name)
        check(not base or base["modelUid"] == uid, "MODEL_IDENTITY_MISMATCH")
        if args.get("cacheOnly"):
            check(commit and base and base["baseCommit"] == commit and base["contentHash"] == target,
                  "BASE_MISMATCH")
            check(base["modelPath"] == args["modelPath"] or args.get("confirmRemoteRename") is True,
                  "REMOTE_RENAME_UNCONFIRMED")
            atomic(cache(args, uid + target), data)
            return dict(state="cached", localPath=name, **base)
        receipt = cache(args, "receipt:" + name)
        rec = json.loads(receipt.read_text()) if receipt.exists() else {}
        journal = cache(args, "pending:" + name)
        entry = dict(modelUid=uid, modelPath=args["modelPath"], contentHash=target, baseCommit=commit)
        recovering = journal.exists() and json.loads(journal.read_text()) == entry and target == expected
        confirmed = rec.get("modelUid") == uid and rec.get("normalizedHash") == target
        if args.get("restoreMissing") is True:
            check(commit and base and expected is None, "LOCAL_CONFLICT")
            check(base["baseCommit"] == commit and base["contentHash"] == target, "BASE_MISMATCH")
            check(base["modelPath"] == args["modelPath"] or args.get("confirmRemoteRename") is True,
                  "REMOTE_RENAME_UNCONFIRMED")
        elif commit:
            check(recovering or (confirmed and target == expected) or
                  (expected == base["contentHash"] if base else expected is None), "LOCAL_CONFLICT")
        else:
            check(confirmed and rec["mrId"] == args["mrId"] and rec["revision"] == args["revision"]
                  and rec["sourceHash"] == expected == args["expectedLocalHash"], "REVISION_CONFLICT")
        if "expectedLocalHash" in args:
            check(args["expectedLocalHash"] == expected, "LOCAL_CHANGED")

        def unchanged():
            current = read(name)
            check((digest(current) if current else None) == expected, "LOCAL_CHANGED")

        if commit:
            atomic(cache(args, uid + target), data)
            save(journal, entry)
        unchanged()
        if expected is None:
            # Never replace a file another process created during the transfer.
            staged = path.with_name("." + path.name + "." + os.urandom(12).hex())
            atomic(staged, data, unchanged)
            try:
                os.link(staged, path)
            finally:
                staged.unlink(missing_ok=True)
        elif expected != target:
            atomic(path, data, unchanged)
        if commit:
            check(digest(read(name)) == target, "LOCAL_CHANGED")
            models[name] = entry
            save(safe(".datus/semantichub.lock", True), state)
            journal.unlink(missing_ok=True)
        else:
            entry["baseCommit"] = base["baseCommit"] if base else None
        return dict(**entry, localPath=name, state="pulled" if commit else "normalized")


if __name__ == "__main__":
    run(pull)
