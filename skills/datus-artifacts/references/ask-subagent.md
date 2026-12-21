# Ask a published Subagent

A new question may consume Datus Credits. Only submit when the user wants
the Subagent to answer. Call `ask_subagent` with the selected version and
a fresh random UUID as `idempotencyKey` for every new turn. Do not reuse
the sample keys. Omit `sessionId` on the first turn.

```json
{"subagentId":"agent_sales","publicationVersion":12,"question":"Why did sales decline in November?","idempotencyKey":"7c1e5051-7b20-47ef-a9d1-f5389c531725"}
```

- If the response was lost before you got a run ID, retry with the exact
  original arguments and key. If you lost those too, explain the possible
  charge and ask before starting another turn. Never change the key to
  work around IDEMPOTENCY_CONFLICT.
- For `running`, wait `retryAfterMs` milliseconds, then call
  `get_subagent_run` with only the returned `runId`. Repeat until terminal
  or the user stops waiting. Each call can wait up to 30 seconds. A poll
  timeout is safe to retry. Never resubmit a pending question.
  If pausing, give the user the run ID. Stopping polling does not cancel it.

```json
{"runId":"run_456"}
```

- For `completed`, present the final Markdown `answer`. Preserve tables,
  caveats and attribution. For a follow-up reuse the same Subagent,
  `publicationVersion` and `sessionId`, with a new key. For example:

```json
{"subagentId":"agent_sales","publicationVersion":12,"sessionId":"session_123","question":"Break that down by region.","idempotencyKey":"ee270e4c-d0b8-4d6b-bae0-b0ad13917363"}
```

- For SESSION_BUSY, finish retrieving the previous turn first. For
  `failed` or `cancelled`, report the error and stop. On INPUT_REQUIRED,
  collect the missing information before a follow-up. On RESULT_UNAVAILABLE,
  the original call may have incurred charges. Never automatically resubmit.
  A version change requires a new conversation.
