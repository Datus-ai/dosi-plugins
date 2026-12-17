# Metric identity in Semantic Hub

## Editing a governed model

Treat the metric's identity, business path and calculation as separate
decisions. A matching name or formula alone does not establish continuity.

- Preserve existing model and metric UIDs when correcting, renaming or
  moving the same metric within a model. Keep unrelated metadata intact.
- For a new metric or a copy, leave identity assignment to the Hub. Never
  invent a UID, copy one from a template or reuse a retired metric's UID
  for a different measure. If an existing identity is missing or duplicated,
  verify it against a trusted version before proceeding.
- If the business meaning changes, consider whether history and monitors
  should still follow the metric. Ask when continuity is unclear. Treat
  moving between models as a separate migration and verify what the Hub
  supports before changing ownership or identity.
- Keep the business directory and metric name distinct. For new metrics,
  put the directory in `subject_path`. When renaming older definitions,
  check whether the old name is already included as the last segment.
  Verify the intended full path and avoid introducing an extra folder.

## Reviewing a proposal

Local validation checks the model. Use the current Hub validation and
preview to assess the proposed identities, paths and publication impact.
Follow [Push models](push-metrics.md) only for a requested proposal.

- Compare the preview with the requested operation. Investigate unexpected
  removals, identity changes, collisions or changes outside the intended
  scope. For example, a rename appearing as a deletion and a new metric
  may break continuity. Resolve the discrepancy before submission.
- Explain any effects on consumers, access, monitors and historical
  comparisons shown by the preview. Flag missing visibility. Do not
  promise that history or monitoring will carry over based on a local edit.
- Use the Hub's reviewed definitions for any identity writeback. Keep the
  local changes, proposed revision and merged version distinct.
