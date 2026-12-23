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

Before staging a new or updated proposal, identify all additions against the
baseline, including copies, derived metrics and metrics in a new model.
Complete the [reuse decision](explore-metrics.md#find-metrics-for-reuse)
for each addition missing an informed choice, including drafts written
elsewhere. A search alone is insufficient. Carry forward decisions for
unchanged additions. Skip this step for binding-only changes and edits
with no additions.

If any addition is undecided, pause the whole file. If the user chooses
reuse or cancels, preserve their edits and resolve the file contents with
them before staging. Include relevant alternatives and the reason for
distinct definitions in the preview summary. Keep binding choices and
explicit approval of the final MR preview separate.

## Choose the binding before upload

For an existing model, use `{"mode":"inherit"}` for additions, edits and
deletions of metrics. Preserve the source project and binding even if the
model has no data source or the source is unavailable. Do not prompt for
a data source or list candidates. Report execution restrictions separately
from whether the definitions MR can be submitted.

When updating an unfrozen MR, use `{"mode":"keepProposal"}` even before a
new model's first merge. Do not repeat the initial choice. If the user
explicitly withdraws a proposed binding, use inherit for an existing
model or definitionOnly for a new one. Never add IDs to inherit or
keepProposal.

### First MR for a new model

Before staging the file, offer these three choices together in the user's
language and wait for an answer. Honor an explicit choice already given
for this model. A new metric in an existing model is an ordinary edit.

1. **Bind a data source.** Let the user select a source as described below.
2. **Create the MR without a data source.** Explain up front that users
   cannot preview metric data directly in Semantic Hub or configure
   monitors until a usable source is bound. Continue to the MR preview
   with `{"mode":"definitionOnly"}`. An explicit projectId is optional.
   Review, history, lineage and Pull remain available.
3. **Cancel MR creation.** Stop before upload. Leave local files intact.

The binding choice is separate from approval of the final MR preview.
Cloud binding does not change the local development connection.

### Bind or switch a data source in an MR

For an explicit binding request, page through list_datasources. Show
workspace, name and type, adding IDs for ties. Let the user choose even
if only one source is available. Check get_datasource for the selected ID
and the source project when known. Require both available and
capabilities.canBind. A project and its selected data source must be linked.

Use the selected ID in the upload target. Omit projectId to keep an existing
model's source project. Include it when explicitly setting a project.

- `{"mode":"bind","datasourceId":"ds_orders"}`
- `{"mode":"bind","datasourceId":"ds_orders","projectId":"project_sales"}`

Send only the fields shown. Connection settings can change under the same
ID without invalidating a binding. Keep the MR revision and base checks.
Alert attribution needs a valid project. A binding-only MR is valid.

Stop on revoked permission or an incompatible source. Never silently
downgrade a failed bind. Repair a deleted project in Studio or explicitly
choose a valid replacement.

## Preview and submit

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
   Compare metric UIDs and paths against the local diff. Separate format
   upgrades, metadata and shared model changes from calculation edits.
   Older previews can mark every metric modified for one file change.
   Verify before claiming a formula changed or dismissing a monitor impact.
   Report any executionBlockReason from accessImpact. A bound source can
   still be blocked. If the reason is absent, report the restriction without
   guessing its cause. A retained monitor may still be unable to run.
   Keep canSubmit separate from execution and merge permissions.
   Cross-check the proposed dataset names and field counts against the
   selected YAML. Identify any omitted scope details. Never infer physical
   table schemas from a data source listing.
   Distinguish file validity, submission and merge gates. Stop on canSubmit
   false, missing writeback rights, an incomplete preview or conflicts.
   When switching sources, explain that existing monitors, observations
   and alerts stay with the metric UID. A Hub administrator must approve
   the new source in each existing monitor's **Edit** dialog before it
   can run. Never clear observations. Confirm the switch separately from
   approval to create or update the displayed MR.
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
   Include a clickable link such as `[Review MR #134](URL)` in the reply.
   Use the actual `number` and exact `url` returned by create_hub_mr or
   update_hub_mr, including on a successful retry. Translate the label.
   Keep the link if local receipt recording or writeback fails and explain
   what remains to sync. If the URL is absent, identify the MR by number.
   Never guess the URL or resubmit to obtain it.

   If requiresWriteback,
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
