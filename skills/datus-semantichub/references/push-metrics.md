# Submit a local model

For an update first call get_hub_mr by number or mrId, never both. Verify
the author, local source, current revision, model identity, canUpdate and
open, changes_requested or frozen status. Read all reviews with their cursors.
For a frozen MR, the source project was deleted. Ask the user to explicitly
select a valid project and verify its data source association. Include the
project ID in the new target. Never use keepProposal or inherit for recovery.
The same file and title can be resubmitted for a fresh review. If the local
file lacks its normalized IDs, stop and recover the reviewed copy from a
trusted backup. Frozen snapshots cannot be downloaded. For an existing
unbound model needing only project repair, use the Studio review page.
Use the returned mrId and expectedRevision throughout. Recover any missing
normalized writeback before editing again.

Run status.py and diff.py (summaryOnly defaults to true, optional maxBytes
for a bounded excerpt). Existing models require their exact lock base.
Check list_semantic_model_versions using the stored modelPath and compare modelUid,
head and binding. Restore missing baselines first. On an upstream change,
compare all three versions and explicitly confirm resynchronization. Use
base null only for an explicitly new independent model, including updates
before its first merge. Preserve model and metric UIDs.

| Intent | target | Effect |
|---|---|---|
| New with chosen cloud source | {"mode":"bind","datasourceId":"…","configRevision":"…"} | Optional projectId |
| New without a source | {"mode":"definitionOnly"} | Optional projectId, no default database |
| Existing bound, ordinary edits or added metrics | {"mode":"inherit"} | Keep production binding and project |
| Existing unbound, skip | {"mode":"inherit"} | Keep definitions only |
| Existing unavailable, defer repair | {"mode":"inherit"} | Keep the stale reference and explain restrictions |
| Existing explicit bind, switch or reauthorize | {"mode":"bind","datasourceId":"…","configRevision":"…"} | Keep valid source project unless explicitly changed |
| Update an unfrozen MR | {"mode":"keepProposal"} | Default to the last proposed binding, even for a new model |

To withdraw a proposed binding explicitly, use inherit for existing models
or definitionOnly for new ones. Never add IDs to inherit or keepProposal.
Never silently downgrade a failed bind. Stop on a revoked permission,
changed configuration or incompatible source. Repair a deleted project
in Studio or explicitly choose a valid replacement.

For new, unbound or unavailable models explain the choice, for example
“Binding enables Studio previews and monitoring for all 13 metrics. Choose
Sales / production (MySQL), Test / production (MySQL), or skip for now.
Your local development connection stays unchanged.” Skipping still allows
definitions, history, lineage, Pull and review. Alert attribution also
requires a valid project. Do not prompt again for a normal bound edit.
Use list_workspaces and list_projects only for an explicit project.
Page list_datasources, show workspace, name and type, adding IDs for ties.
Never auto-select even a sole candidate. Verify the selected ID with
get_datasource including projectId if specified. Require canBind and use
that exact configRevision. A binding-only MR is valid.

1. Run transfer.py with direction upload and sourceHash. Send challenge,
   target, base, sourceHash and sizeBytes to prepare_semantic_model_upload, adding
   mrId and expectedRevision on update. Run push.py with localId,
   transferId, uploadId, sourceHash and sizeBytes. It stages one file only.
   For lost replies check validate_semantic_model with the same uploadId.
   Retry pending briefly. After expiry prepare again if still incomplete.
2. Require ready and validate_semantic_model.valid. Fix errors, explain
   warnings. Call preview_hub_push with uploadId, title, optional description
   and expectedRevision for updates. Omit description to retain it, null
   clears it. Show online and previous proposal differences, withdrawals,
   source project, before/after binding, dataset scope, metric changes,
   query audience, grants, policies, monitor impact, checks and conflicts.
   Apply the [metric identity checks](metric-identity.md) before requesting
   approval. Resolve any mismatch between the intended change and the
   preview, then preview the corrected proposal again.
   Cross-check the proposed dataset names and field counts against the
   selected YAML. Identify any omitted scope details. Never infer physical
   table schemas from a data source listing.
   Distinguish file validity, submission and merge gates. Stop on canSubmit
   false, missing writeback rights, an incomplete preview or conflicts.
   When switching sources, explain that existing monitors, observations
   and alerts stay with the metric UID. Never clear observations. Ask for
   separate switch confirmation and explicit confirmation to create or
   update the displayed MR.
3. Recompute status.py after approval. Stop and re-preview any change.
   Use create_hub_mr or update_hub_mr with previewId, identical sourceHash
   and a fresh random idempotencyKey (32 hex characters). Updates also
   require mrId and the same expectedRevision. Reuse the exact request and
   key for an uncertain retry within 24 hours. After that verify in Studio.
   On stale revision reread and compare. Never create a second proposal.
4. Immediately call status.py with recordMr=true. Copy sourceHash from the
   confirmed preview or the exact submission request. The submission response
   provides modelUid, mrId, revision and normalizedHash. It omits sourceHash.
   On RECEIPT_SOURCE_HASH_REQUIRED or INVALID_MR_RECEIPT, use get_hub_mr to
   verify the same MR, revision and hashes. Retry only the local receipt.
   Never substitute the hash of a subsequently edited file or resubmit the MR.
   Return the review URL. If requiresWriteback,
   run transfer.py for download and call prepare_mr_download with mrId,
   revision and challenge. Verify sourceHash and normalizedDownload's UID
   and hash. Pass its fields to pull.py with localId, mrId, revision and
   expectedLocalHash equal to sourceHash, omitting snapshotCommit. On
   failure recover only this MR and revision with a new proof. If the revision
   changed reread and compare before proceeding. Never claim UIDs by name.
   Keep the merged baseline unchanged until the next post-merge Pull.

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
