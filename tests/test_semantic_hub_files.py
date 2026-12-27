import io
import json
import ssl
import os
from pathlib import Path
import sys
import subprocess
import tempfile
import unittest
from unittest.mock import patch, Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "skills/datus-semantichub/scripts"))
import transfer
from transfer import digest, prepare, safe
from pull import pull
from status import status
from push import push
from diff import diff


class LocalHub(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, Path.cwd())
        root = Path(tmp.name)
        home = root / "home"
        home.mkdir()
        os.chdir(root)
        Path("repo").mkdir()
        os.chdir("repo")
        user = patch.dict(os.environ, HOME=str(home))
        user.start()
        self.addCleanup(user.stop)
        # transfer.CONFIG is resolved at import, before HOME is isolated.
        config = patch.object(transfer, "CONFIG", home / ".config/dosi/datus_host")
        config.start()
        self.addCleanup(config.stop)
        self.args = dict(server=transfer.PUBLIC + "/mcp", userId="alice", modelUid="m",
                         modelPath="models/sales", localPath="subject/semantic_models/dw/sales.yml", transferId="permit")
        self.source = "# 销售\r\nname: sales\r\n".encode()
        self.conn = Mock()
        service = patch("http.client.HTTPSConnection", return_value=self.conn)
        service.start()
        self.addCleanup(service.stop)
        self.response = self.conn.getresponse.return_value
        self.response.status = 200
        self.response.getheader.return_value = "m"

    def ticket(self, data, direction="download", **options):
        self.response.read.return_value = data
        args = dict(self.args, direction=direction, sizeBytes=len(data), contentHash=digest(data),
                    sourceHash=digest(data), **options)
        item = prepare(args)
        self.assertEqual(set(item), {"challenge", "localId", "expiresAt"})
        self.assertEqual(len(item["challenge"]), 43)
        return dict(args, **item)

    def test_pull_preserves_bytes_locks_and_user_changes(self):
        beside = Path("subject/semantic_models/dw/local.yml")
        beside.parent.mkdir(parents=True)
        beside.write_text("local")
        args = self.ticket(self.source, snapshotCommit="a"*40)
        pull(args)
        path = safe(args["localPath"])
        self.assertEqual(path.read_bytes(), self.source)
        self.assertEqual(beside.read_text(), "local")
        self.assertEqual(status(args)["state"], "clean")
        self.assertNotIn("alice", Path(".datus/semantichub.lock").read_text())
        with self.assertRaises(ValueError):
            pull(args)
        path.write_text("edited")
        self.assertEqual(status(args)["state"], "modified")
        self.assertTrue(diff(dict(args, summaryOnly=False, maxBytes=2))["truncated"])
        with self.assertRaises(ValueError):
            pull(self.ticket(self.source, snapshotCommit="b"*40))
        self.assertEqual(path.read_text(), "edited")

    def test_shared_lock_restores_private_base_without_overwriting(self):
        commit = "a" * 40
        pull(self.ticket(self.source, snapshotCommit=commit))
        self.args["userId"] = "bob"
        path = safe(self.args["localPath"])
        path.write_text("edited")
        lock = Path(".datus/semantichub.lock")
        original = lock.read_bytes()
        self.assertFalse(status(self.args)["baseCacheAvailable"])
        self.assertEqual(status(self.args)["modelPath"], "models/sales")
        with self.assertRaisesRegex(ValueError, "BASE_CACHE_MISSING"):
            diff(self.args)
        with self.assertRaisesRegex(ValueError, "BASE_MISMATCH"):
            pull(self.ticket(self.source, snapshotCommit="b"*40, cacheOnly=True))
        pull(self.ticket(self.source, snapshotCommit=commit, cacheOnly=True))
        self.assertTrue(status(self.args)["baseCacheAvailable"])
        self.assertTrue(diff(self.args)["changed"])
        self.assertEqual(path.read_text(), "edited")
        self.assertEqual(original, lock.read_bytes())

    def test_missing_restore_requires_confirmation_and_atomic_creation(self):
        commit = "c" * 40
        pull(self.ticket(self.source, snapshotCommit=commit))
        path = safe(self.args["localPath"])
        path.unlink()
        self.args["userId"] = "new"
        with self.assertRaisesRegex(ValueError, "LOCAL_CONFLICT"):
            pull(self.ticket(self.source, snapshotCommit=commit))
        with self.assertRaisesRegex(ValueError, "BASE_MISMATCH"):
            pull(self.ticket(self.source, snapshotCommit="d"*40, restoreMissing=True))
        self.assertFalse(path.exists())
        args = self.ticket(self.source, snapshotCommit=commit, restoreMissing=True)
        path.write_text("concurrent")
        with self.assertRaisesRegex(ValueError, "LOCAL_CHANGED"):
            pull(args)
        self.assertEqual(path.read_text(), "concurrent")
        path.unlink()
        pull(self.ticket(self.source, snapshotCommit=commit, restoreMissing=True, expectedLocalHash=None))
        self.assertEqual(path.read_bytes(), self.source)
        self.assertEqual(status(self.args)["state"], "clean")

    def test_cache_restoration_after_confirmed_remote_rename(self):
        commit = "a" * 40
        pull(self.ticket(self.source, snapshotCommit=commit))
        lock = Path(".datus/semantichub.lock")
        initial = lock.read_bytes()
        self.args.update(modelPath="models/order_sales", userId="new")
        safe(self.args["localPath"]).write_text("dirty")
        with self.assertRaisesRegex(ValueError, "REMOTE_RENAME_UNCONFIRMED"):
            pull(self.ticket(self.source, snapshotCommit=commit, cacheOnly=True))
        with self.assertRaisesRegex(ValueError, "BASE_MISMATCH"):
            pull(self.ticket(b"different", snapshotCommit=commit, cacheOnly=True, confirmRemoteRename=True))
        pull(self.ticket(self.source, snapshotCommit=commit, cacheOnly=True, confirmRemoteRename=True))
        self.assertTrue(status(self.args)["baseCacheAvailable"])
        self.assertTrue(diff(self.args)["changed"])
        self.assertEqual(initial, lock.read_bytes())
        self.assertEqual(safe(self.args["localPath"]).read_text(), "dirty")

    def test_confirm_move_rereads_after_concurrent_pull(self):
        pull(self.ticket(self.source, snapshotCommit="a"*40))
        moved = "subject/semantic_models/dw/moved.yml"
        safe(self.args["localPath"]).rename(safe(moved))
        args = dict(self.args, localPath=moved, confirmMove=True)
        with transfer.locked_models() as state:
            child = subprocess.Popen([sys.executable, "-c",
                "import sys,json;sys.path.insert(0,sys.argv[1]);from status import status;"
                "print('ready',flush=True);status(json.loads(sys.argv[2]))",
                str(Path(transfer.__file__).parent), json.dumps(args)], stdout=subprocess.PIPE)
            self.assertEqual(child.stdout.readline(), b"ready\n")
            with self.assertRaises(subprocess.TimeoutExpired):
                child.wait(timeout=0.2)
            state["models"]["other.yml"] = dict(state["models"][self.args["localPath"]], modelUid="other")
            transfer.save(safe(".datus/semantichub.lock", True), state)
        child.communicate(timeout=5)
        self.assertEqual(child.returncode, 0)
        self.assertEqual(set(transfer.lock()["models"]), {moved, "other.yml"})

    def test_missing_preview_hash_does_not_replace_a_valid_receipt(self):
        pull(self.ticket(self.source, snapshotCommit="a"*40))
        receipt = dict(self.args, recordMr=True, mrId="mr", revision=1,
                       normalizedHash=digest(self.source), sourceHash=digest(self.source))
        status(receipt)
        missing = dict(receipt, revision=2)
        del missing["sourceHash"]
        with self.assertRaisesRegex(ValueError, "RECEIPT_SOURCE_HASH_REQUIRED"):
            status(missing)
        with self.assertRaisesRegex(ValueError, "INVALID_MR_RECEIPT"):
            status(dict(missing, sourceHash="invalid"))
        self.assertEqual(status(self.args)["receipt"]["revision"], 1)
        status(dict(missing, sourceHash=receipt["sourceHash"]))
        self.assertEqual(status(self.args)["receipt"]["revision"], 2)

    def test_writeback_requires_recorded_revision_and_preserves_base(self):
        pull(self.ticket(self.source, snapshotCommit="a"*40))
        edited = b"name: sale"
        safe(self.args["localPath"]).write_bytes(edited)
        normalized = b"name: sale\n"
        status(dict(self.args, recordMr=True, mrId="mr", revision=2, sourceHash=digest(edited),
                    normalizedHash=digest(normalized)))
        for revision in [1, 2]:
            args = self.ticket(normalized, mrId="mr", revision=revision, expectedLocalHash=digest(edited))
            if revision == 1:
                with self.assertRaises(ValueError):
                    pull(args)
            else:
                pull(args)
        self.assertEqual(status(args)["base"]["contentHash"], digest(self.source))
        pull(self.ticket(normalized, snapshotCommit="b"*40))
        self.assertEqual(status(args)["state"], "clean")

    def test_proof_bound_to_account_direction_and_bytes(self):
        path = safe(self.args["localPath"])
        path.parent.mkdir(parents=True)
        path.write_bytes(self.source)
        args = self.ticket(self.source, "upload", uploadId="u")
        self.assertEqual(transfer.proof_path(args).stat().st_mode & 0o777, 0o600)
        with self.assertRaises(ValueError):
            push(dict(args, userId="bob"))
        self.response.read.return_value = json.dumps(dict(uploadId="u", receivedHash=digest(self.source),
                                                          state="ready")).encode()
        self.assertEqual(push(args)["state"], "ready")
        self.assertEqual(self.conn.request.call_args.args[2], self.source)
        with self.assertRaises(ValueError):
            push(self.ticket(self.source))
        args = self.ticket(self.source, "upload", uploadId="u")
        path.write_text("other")
        with self.assertRaises(ValueError):
            push(args)

    def test_host_access_errors_are_actionable_and_redacted(self):
        for error, expected in [
            (PermissionError("private path"), "LOCAL_ACCESS_DENIED"),
            (RuntimeError("sensitive details"), "OPERATION_FAILED"),
        ]:
            output = io.StringIO()
            with patch("sys.stdin", io.StringIO("{}")), patch("sys.stdout", output), self.assertRaises(SystemExit):
                transfer.run(Mock(side_effect=error))
            self.assertEqual(json.loads(output.getvalue()), {"error": expected})

    def test_network_errors_are_distinct_and_consume_the_proof(self):
        for error, expected in [
            (PermissionError("blocked socket"), "NETWORK_ACCESS_DENIED"),
            (ssl.SSLCertVerificationError("private hostname"), "TLS_CERTIFICATE_UNTRUSTED"),
            (TimeoutError("private endpoint"), "TRANSFER_UNAVAILABLE"),
        ]:
            self.conn.request.side_effect = error
            args = self.ticket(self.source, snapshotCommit="a"*40)
            with self.assertRaisesRegex(ValueError, "^" + expected + "$"):
                pull(args)
            with self.assertRaisesRegex(ValueError, "TRANSFER_EXPIRED"):
                pull(args)
            self.assertFalse(safe(args["localPath"]).exists())

    def test_no_redirect_expiry_or_wrong_uid(self):
        args = self.ticket(self.source, snapshotCommit="a"*40)
        with patch("transfer.time.time", return_value=10**11), self.assertRaises(ValueError):
            pull(args)
        self.response.status = 307
        with self.assertRaisesRegex(ValueError, "REDIRECT"):
            pull(self.ticket(self.source))
        self.response.status = 200
        self.response.getheader.return_value = "other"
        with self.assertRaisesRegex(ValueError, "IDENTITY"):
            pull(self.ticket(self.source))
        self.response.getheader.return_value = "m"
        with self.assertRaisesRegex(ValueError, "HASH"):
            pull(dict(self.ticket(self.source), contentHash=digest(b"other")))

    def test_reject_links_sensitive_files_and_untracked_collision(self):
        Path("link").symlink_to("..")
        for name in ["/a.yml", "link/a.yml", "../a.yml", "dosi-connections.yaml", ".env.yml",
                     "secrets.env", "profiles.yml", ".datus/semantichub.lock"]:
            with self.assertRaises(ValueError):
                safe(name)
        path = safe(self.args["localPath"])
        path.parent.mkdir(parents=True)
        path.write_bytes(self.source)
        with self.assertRaises(ValueError):
            pull(self.ticket(self.source, snapshotCommit="b"*40))
        with self.assertRaises(ValueError):
            status(dict(self.args, server="https://foreign.invalid/mcp"))
