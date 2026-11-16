# Contract: the one matrix of events, versions and replies

The authority for every sentence, note, test and doc that says what Tervin registers or answers on a Claude Code event (review round 1, finding 12). `review-gate.md` D1, D2, D4 and D5 decide it; this table is where they are read from. Two version thresholds apply: `FAIL_CLOSED_SINCE` 2.1.295 (landed) and `FULL_REGISTRATION_SINCE` 2.1.325 (review-gate D4), compared on the launched binary's own `--version`.

## Registration and `onFailure`

| Event | Registered | `onFailure: "block"` written | Fail-closed claimed | Why |
|---|---|---|---|---|
| `PreToolUse` | every version | from 2.1.295 | from 2.1.295, once a valid call has arrived | The one guarded action where `onFailure` is honoured and was observed (R1, R13). |
| `PermissionRequest` | from 2.1.325 | never | never | The failure veto is the follow-up spec's (round 1 finding 3); a failing hook leaves the call to `can_use_tool`. |
| `SubagentStart` | from 2.1.325 | never | never | A block would only show stderr to the user (R13). |
| `SubagentStop` | from 2.1.325 | never | never | The runtime ignores `onFailure` here (R13). |
| `Stop` | from 2.1.325 | never | never | The runtime ignores `onFailure` here (R13). |
| `TaskCompleted` | from 2.1.325 | never | never | The runtime ignores `onFailure` here (R13); a refusal (after spec 001) holds only while Tervin answers. |
| `WorktreeCreate`, `WorktreeRemove` | not until Q1 and Q7 | never | never | BLOCKED on the worktree registry. |

Below 2.1.325 the settings file is `PreToolUse` alone, byte-identical to the reviewed shape for that version.

## Replies, per event

The server sends a typed reply; the client checks it against the event its own stdin names before printing anything, and renders the stdout itself.

| Event | Replies admitted | `no_objection` | Refusal | `protocol_error` or a reply not admitted | Timeline |
|---|---|---|---|---|---|
| `PreToolUse` | `no_objection`, `deny`, `protocol_error` | nothing, exit 0 | `deny`: reason on stderr, exit 2 | nothing on stdout, reason on stderr, exit 2 | refusal: `permission.requested` + `permission.denied { authority }`, the authority from arbitration (`TervinPolicy` for a rule, `Tervin` for a person or an expired hold); the id enters the refused-call set |
| `PermissionRequest` | `no_objection`, `permission_deny`, `protocol_error` | nothing, exit 0, at once; `can_use_tool` holds | `permission_deny`: `{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"deny","message":…}}}`, exit 0 | `Tervin hook:` line, exit 1; the call goes on to `can_use_tool` | `permission.denied { authority: TervinPolicy }` naming the rule; one refusal record per call (review-gate D3) |
| `SubagentStart` | `no_objection`, `protocol_error` | nothing, exit 0 | none | `Tervin hook:` line, exit 1 | start of the subagent record if its key is matched (data-model E9) |
| `SubagentStop` | `no_objection`, `protocol_error` | nothing, exit 0 | none | `Tervin hook:` line, exit 1 | stop attempt on the record; never `subagent.finished` |
| `Stop` | `no_objection`, `protocol_error` | nothing, exit 0 | none | `Tervin hook:` line, exit 1 | stop attempt with `transcript_path`; the turn boundary is the `result` line |
| `TaskCompleted` | `no_objection`, `protocol_error` (and a refusal after spec 001) | nothing, exit 0 | after spec 001: reason on stderr, exit 2 | `Tervin hook:` line, exit 1 | `HookRun` row; after spec 001 a refusal is `permission.denied { action: "complete: <subject>", authority: Tervin }` |
| empty or missing name | none | | | `Tervin hook:` line, exit 1; never the arbiter | `runtime.unclassified` with the raw payload |
| any other name | `no_objection` | nothing, exit 0 | none | | `runtime.unclassified` with the raw payload |
| stdin not JSON | none; the client does not connect | | | `Tervin hook:` line, exit 1 | the `HookRun` row |

Transport failures (stdin unreadable, Tervin unreachable, no answer in the timeout, an answer that is not JSON) exit 1 on every event, as reviewed for US1: a block on `PreToolUse` from 2.1.295, non-blocking everywhere else.

`allow`, `ask`, `defer` and `approve` appear in no row and have no variant. The `can_use_tool` control reply keeps answering `allow` (`claude/mod.rs:1225`) because it is the runtime's own prompt, reached after hooks, deny rules, ask rules, the mode and allow rules (FR-002).
