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
monitorId and use the returned revision and allowedActions. Use metricName
and monitorName for display only. The first rule supplies the monitor name,
so renaming it can change the label.

## Edit while execution is blocked

Check `executionState`, `executionBlockReason`, `blockers` and `nextAction`.
A bound source can still be blocked. When `edit` is allowed, continue with
the requested configuration change even if enable and run are unavailable.
If the server only offers cleanup actions, honor that limit.

- For an existing monitor, patch only rules, severity, scheduleCron or
  timezone. Omit `restrictedFields` and `retainedFields`. Leave enabled
  out of the patch unless the user wants to pause. Never enable or run as
  a test. Keep the entire rules array, including unrelated rules.
- For a rename, change just the requested rule name. Show the user whether
  saving will pause an active schedule, `seriesChanged` and how many open
  alerts will resolve. Wait for confirmation before applying. Then reread
  the selected config and check the revision, rules and enabled state.

## Restore execution

Check the blocker for the requested action. A source can be available
while a specific monitor still needs approval. Never change a binding,
approve execution or enable a schedule as part of a rule edit.

- For `NO_DATASOURCE`, ask a Hub administrator to open the metric or model
  in Semantic Hub and choose **Bind Data Source**. For
  `DATASOURCE_UNAVAILABLE`, ask the administrator to restore the source
  or choose **Change Data Source**. Binding affects every metric in the model.
- For `EXECUTION_STALE`, reload get_monitor_config with the selected
  monitorId. If the model definition or data source ID changed and approval is
  pending, direct a Hub administrator to **Monitors → Edit** in Studio
  to review the new scope before saving. Approval can start a new series
  and close open alerts. Changes to connection settings alone require no
  new approval when the data source ID stays the same.
- For `RESTRICTED`, check access and the model's status. For
  `DATA_SCOPE_UNVERIFIABLE`, check access and whether the monitor has an
  approved series. Never infer hidden details. Project SQL Policy does
  not govern Hub metric queries, monitor runs or alert attribution.

After recovery, reread get_monitor_config. Only preview creation when
`create` is allowed. For a run, require `run` and a fresh executionVersion.

## Choose alert rules with the user

Treat this guide as a reference. Start with the user's prompt, prior decisions
and business goals. Check the metric's units, aggregation period, known cycles
and any existing rules. Use `supportedRules` from `get_monitor_config`.

- **Explicit request.** Use the specified rule, direction, comparison period
  and threshold. For “alert if daily GMV drops by at least 20% from yesterday,”
  use `pct_change` with `maxDrop: 0.2`. Go straight to preview once the other
  settings are clear. If a requested comparison is unsupported, explain the
  limitation and ask before substituting another rule.
- **Partial request.** Keep what the user specified. If they chose a rule but
  left sensitivity open, offer settings for that rule. Ask a focused question
  when a missing detail such as the metric's unit would change the answer.
- **Open request.** Offer two or three concrete options that fit the context.
  Explain what each catches and what it may miss. Recommend one with a reason
  and ask the user to choose or adjust it. Label illustrative numbers as
  suggestions. Wait for a choice before calling `preview_monitor_change`.
  Include multiple rules together only when the user wants them combined.
  Choosing an option still requires a separate confirmation of the preview.

| Business goal | Example entry in `rules` | How it fires |
| --- | --- | --- |
| Enforce a known daily GMV floor | `{"name":"GMV floor","type":"threshold","min":100000}` | Below 100,000 in the metric's own units. An optional `max` sets a ceiling. Equality at either bound is safe. |
| Catch a sudden decline | `{"name":"Daily decline","type":"pct_change","compare":"prev_period","maxDrop":0.2}` | Down 20% or more from the previous period. Use `maxRise` for increases. A zero baseline skips evaluation. |
| Detect unusual values in either direction | `{"name":"Unusual GMV","type":"zscore","window":28,"threshold":3}` | More than 3 standard deviations above or below the mean of up to 28 prior periods. Regular weekday or seasonal swings can trigger alerts. |

Here is one possible response to “Watch daily GMV for anomalies” when the
conversation establishes stable sales with no fixed floor.

> Since daily sales are usually stable, I recommend flagging days more than
> 3 standard deviations above or below the previous 28 days’ average.
> If lost sales are your main concern, we could instead flag drops of 20%
> or more from the previous day. This can also flag the day after a promotion.
> Which option would you prefer, and would you change either setting?

Relative change uses the absolute previous value as denominator. Use `1.5`
for a 150% rise. Z-score requires at least three historical values and accepts
a window of 3–365 periods. Its default window is 28 and its default threshold
is 3. Missing data cannot prove recovery.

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

- For “Change the daily decline alert to 15% and keep everything else the same,”
  use action update, metricUid, monitorId, expectedRevision and a config
  patch with the **entire** rules array.
  Change only the target maxDrop to 0.15. Keep names and other rules.
  Omitted fields remain intact. Never reconstruct retainedFields.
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

## Link to Studio

After `apply_monitor_change` (create or update) or `run_metric_monitor`,
include `[View monitor in Studio](URL)` in the result. Replace `URL` with
the exact `url` from the successful response and translate the label.
This also applies to replayed results. Omit the link for deletion.

When discussing a selected monitor, use `get_monitor_config.url`. In lists,
use each item's own `url` from `list_metric_monitors` or `list_monitor_alerts`.
An alert links to its monitor. If a link is missing, give the monitor ID
when available. Never construct a URL or repeat a write to obtain one.

## Recover writes

Generate one UUID per confirmed operation. On a lost response or
OPERATION_IN_PROGRESS, retry the identical request with the same key
within 24 hours. Back off and stop if the outcome remains uncertain.
A replayed response describes the first outcome. For IDEMPOTENCY_CONFLICT
stop and verify the request. For PREVIEW_STALE, PREVIEW_EXPIRED,
MONITOR_REVISION_MISMATCH or EXECUTION_STALE reread and reconfirm.
For ALERT_STATE_CHANGED refresh the alert. Keep requestId or runId for
support. Never guess a successful run, repeat with a new key or force a write.
