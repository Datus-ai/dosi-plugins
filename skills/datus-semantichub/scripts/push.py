"""Upload a single immutable source. This command cannot create or update an MR."""
import json
from transfer import check, digest, read, request, run


def push(args):
    data = read(args["localPath"])
    check(data and args["sourceHash"] == digest(data) and args["sizeBytes"] == len(data), "LOCAL_CHANGED")
    body, _ = request(args, "upload", data)
    result = json.loads(body)
    check(result == dict(uploadId=args["uploadId"], receivedHash=digest(data), state="ready"), "HASH_MISMATCH")
    return result


if __name__ == "__main__":
    run(push)
