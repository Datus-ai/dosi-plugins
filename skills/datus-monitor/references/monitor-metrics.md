# Monitor workflows

## Resolve access and identity

Use the connected Studio server. Check `context.read` and `hub.monitor.read`.
Changes and execution also need `hub.monitor.write`. Metric search separately
needs `hub.read`. If the deployment exposes the tools but the grant lacks
scopes, request fresh consent. For business permission failures, check access
to the metric and its data source. Never retry under a different identity.

Call `list_metric_monitors` for visible monitors, then `get_monitor_config`
with the exact metricPath. Follow editableMonitors pagination. Ask which
monitor to change if ambiguous, or whether to create another. Reread with
monitorId and use the returned revision and allowedActions. When binding
or policy blocks execution, explain the blocker. Only offer permitted cleanup
or a separately requested binding review through datus-semantichub.

## Preview and save

For “Check paid GMV every day at 9 AM Shanghai time and alert me if it drops
by 20% or more from the previous day,” verify the daily grain, time zone,
required grouping dimensions, severity, in-app delivery and whether to
enable the schedule. The scheduler selects complete
UTC buckets. The model and database determine which transactions belong to
each day. Weeks start Monday. Sunday is 0 in the five-field cron expression.

Call `preview_monitor_change` with the returned metricUid. Example for a
metric without required slices, after the user chose a new enabled monitor:

```json
{
  "action": "create",
  "metricUid": "met_paid_gmv",
  "config": {
    "enabled": true,
    "scheduleCron": "0 9 * * *",
    "timezone": "Asia/Shanghai",
    "granularity": "day",
    "dimensions": [],
    "filters": [],
    "channelRefs": [],
    "rules": [
      {
        "name": "Daily decline",
        "type": "pct_change",
        "compare": "prev_period",
        "maxDrop": 0.2
      }
    ],
    "severity": "warning"
  }
}
```

- For “Change the threshold to 15% and keep everything else the same,”
  use action update, metricUid, monitorId, expectedRevision and a config
  patch with the **entire** rules array.
  Change only the target maxDrop to 0.15. Keep names and other rules.
  Omitted fields remain intact. Never reconstruct retainedFields.
- A threshold trips strictly below min or above max. Relative change uses
  the absolute previous value as denominator and includes equality. Use 1.5
  for a 150% rise. A zero baseline or missing bucket cannot prove recovery.
  Z-score needs at least three historical points. Window defaults to 28
  (3–365), absolute score must exceed threshold (default 3).
- Enable or disable with only enabled in the patch. Delete with action
  delete, metricUid, monitorId and expectedRevision, omitting config.
- Present the exact target, changes, retained settings, silence, notification
  impact, warnings and affectedAlerts.willResolve. Cancel means discard the
  preview. Only after explicit confirmation call `apply_monitor_change` with
  the returned previewId and a fresh idempotencyKey. Saving never runs a query.

## Execute or silence

For “Run it once now,” reread the selected config. Explain the slices, rules,
active silence and that a real query can write observations and change alerts
even when scheduling is disabled. After confirmation call `run_metric_monitor`
with monitorId, expectedRevision, executionVersion and idempotencyKey.
Use evaluatedCount, skippedCount and breachedCount alongside fired and resolved.
Do not infer health from zero new alerts or claim external delivery.

For `set_monitor_silence`, confirm the target and an explicit future
silenceUntil with time zone, or explicit null to clear. Include monitorId,
expectedRevision and idempotencyKey. Collection continues during silence,
evaluation pauses and skipped notifications are never backfilled.

## Explain and acknowledge

For “Why did this alert fire?” use `list_monitor_alerts` with the alertId
or monitorId.
Use ruleAtFire and observed. If redacted or unavailable, explain the gap
without inferring historical values from today's rule. For authorized
trends use `list_monitor_observations` with the same monitorId, seriesId
and dimKey. Preserve gaps, separate slices and sort oldest first. Alert
times refer to creation, observation times to bucket starts. Use half-open
intervals with explicit offsets. A runId matches newly created alerts only.

Only after the user selects a specific firing alert and requests acknowledgment
call `ack_monitor_alert` with alertId and idempotencyKey. Acknowledged alerts
stay open until recovery or a configuration change closes them.

## Recover writes

Generate one UUID per confirmed operation. On a lost response or
OPERATION_IN_PROGRESS, retry the identical request with the same key
within 24 hours. Back off and stop if the outcome remains uncertain.
A replayed response describes the first outcome. For IDEMPOTENCY_CONFLICT
stop and verify the request. For PREVIEW_STALE, PREVIEW_EXPIRED,
MONITOR_REVISION_MISMATCH or EXECUTION_STALE reread and reconfirm.
For ALERT_STATE_CHANGED refresh the alert. Keep requestId or runId for
support. Never guess a successful run, repeat with a new key or force a write.
