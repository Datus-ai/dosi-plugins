# Evaluate a published Decision

Use the chosen object's ID and version with `get_decision_schema`.

```json
{"decisionId":"dec_churn","publicationVersion":8}
```

Inspect `inputSchema` for subject key names, types, required inputs,
parameter defaults and bounds. Confirm missing values and the data date.
Use the returned version with `evaluate_decision`. The `as_of` date controls
data selection. It does not choose a historical rule version.

```json
{"decisionId":"dec_churn","publicationVersion":8,"as_of":"2026-11-30","keys":{"customer_id":["C101","C102"]}}
```

For one key, send a scalar or up to 100 values. For a composite key,
send one complete scalar key object per call. Send optional overrides
only through `params`. If the active version changes, confirm the new
version and read its schema again before evaluation.

Report publication version, data date and each subject's `key`, `outcome`
and named `args`. Separate subject errors from successful results. Never
infer a negative outcome from a missing value. Evaluation does not issue
coupons, contact customers or change business records.
