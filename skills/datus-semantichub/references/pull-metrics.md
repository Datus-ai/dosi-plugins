# Pull models

Start with list_semantic_models for models or search_metrics then get_metric
for a specific metric. Check canPull before pulling HEAD. For a known path,
use list_semantic_model_versions to select the requested snapshot.
Deduplicate by modelUid and confirm the current modelPath. Require full-file
permission and hub.export. Prefer verified and certified heads. Unverified
and deprecated models are for explicitly requested repair with edit rights.
Never pull archived models or tombstones.

1. Use the host's project overview and local connection list. Choose the
   configured models directory and the selected data source. For a new model
   use <models>/<source>/<model_name>.yml unless the host selected a file.
   Honor a directory override, and ask for a workspace-relative location if
   the target is outside the authorized root. A connection may be added later.
   Use a safe basename from the authorized model. Ask for a safe relative
   YAML name on collision or invalid names. Use status.py with modelUid,
   upstreamCommit and upstreamHash. Follow tracked_elsewhere to the existing
   path. For confirmed moves, move the unchanged original first, then use
   confirmMove=true. Do not duplicate models, relocate them for a database
   change or claim untracked files.
2. Run transfer.py with direction download. Pass only challenge, modelPath,
   commit and expectedHeadCommit to prepare_semantic_model_download. Both commits
   equal the observed head unless the user chose a specific historical
   commit, when expectedHeadCommit is omitted. Verify modelUid, name, count,
   status, snapshotCommit and digest. Explain the entire file's scope and
   path and confirm. Cancel with transfer.py using localId and cancel=true.
3. Run pull.py with localId, transferId, modelUid, modelPath, contentHash,
   sizeBytes and snapshotCommit. Supply expectedLocalHash for tracked files.
   The script checks the authenticated response UID and bytes before install.
   On conflict preserve all files, run diff.py and compare local changes,
   base and new version. If the file landed but the lock update failed,
   repeat the same download with a fresh proof. Only successful merged
   downloads advance .datus/semantichub.lock.
4. Validate the saved workspace and report the actual localPath and any diagnostics. Only when a local connection is ready, hand that exact file
   to dosi-query. Do not call IDE Pull, create a project or download a
   connection. Local and Studio databases can differ.

## Restore a Missing Tracked File

If status.py returns `missing` with a base, ask the user to confirm restoring
the tracked YAML at its original localPath. Download the exact locked commit
as described below. Use `restoreMissing=true` with pull.py instead of
`cacheOnly`, and set expectedLocalHash to null. The file must remain absent
until atomic creation. Stop on a concurrent edit or lock change. Once the
baseline is restored, use the ordinary Pull flow for any newer revision.

## Restore a Shared Baseline

When status.py reports a tracked base with `baseCacheAvailable=false` or
diff.py returns `BASE_CACHE_MISSING`, use `modelPath` from status.py and
request the exact `base.baseCommit` with prepare_semantic_model_download. Use a fresh
download challenge and omit expectedHeadCommit for a historical snapshot.
Verify modelUid, snapshotCommit and contentHash against the lock. Pass the
download fields to pull.py with `cacheOnly=true`, then rerun diff.py.
This restores private bytes without overwriting edits or advancing the lock.
If the old modelPath no longer resolves, page through list_semantic_models
and locate the original modelUid. Confirm the rename with the user and verify
the same modelUid, baseCommit and contentHash before using the new path
with `confirmRemoteRename=true`. Cache recovery leaves the old lock intact.
If the historical version is inaccessible, stop and report it. Never
substitute HEAD or reset the working file to reconstruct a baseline.
