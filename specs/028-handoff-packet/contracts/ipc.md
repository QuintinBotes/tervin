# Contract: IPC changes

No command is added or removed, so `ipc.registered.test.ts` (every command in `generate_handler!` has an `invoke()` caller) is unaffected. Three commands change shape. **This is an IPC surface change: plan and adversarial Codex review before code (CLAUDE.md; tasks T004).**

## `thread_handoff` (`crates/tervin-app/src/commands.rs:4925`; TS `threadHandoff`, `ui/src/lib/api.ts:2265`)

Request: `{ threadId: string, askOfNext?: string | null, leftOut?: string[] }` (new optional arguments; absent means "propose the ask" and "no typed lines").

Response `HandoffResponse` (`commands.rs:4951`):

| Field | Status | Meaning |
|---|---|---|
| `prompt` | unchanged | The fitted packet text. |
| `summary` | unchanged | `describe()`. |
| `bundle` | changed type | ContextBundle v2 (data-model.md). |
| `tokens_estimate` | new | `ceil(prompt chars / 4)`. |
| `cut` | new | Cuts applied, in order. |
| `packet_sha256` | new | `block_engine::run::packet_hash(prompt)`. |

Errors: `no_events` as today (`commands.rs:4935-4940`); `packet_blank_ask` when a supplied `askOfNext` is blank after trim or over 400 characters.

Reads: the Thread's events (up to 50,000, as today) and its Blocks through `Store::query_blocks(&BlockFilter::for_thread(id))` with `limit` raised to the bound named in the task (the default page is 100, `query.rs:81`).

## `thread_start` (`commands.rs:4474`; TS `threadStart`, `api.ts:2363`)

`ThreadStartRequest` (`commands.rs:4433`) gains `#[serde(default)] packet: Option<PacketSend>`.

With a packet, before placement, launch or any write:
1. `check_packet_send(&request.prompt, &request.attachments, &packet)`:
   - `ask_of_next` blank after trim or over 400 characters: `packet_blank_ask`, "Write one instruction for the next agent."
   - `attachments` non-empty: `packet_attachments`, "A handoff is sent without attachments, so the text sent is the text shown."
   - `packet_hash(prompt) != packet_sha256`: `packet_changed`, "the text changed after it was shown"
2. After `runtime.launch` succeeds: `record_handoff` writes the Run and both `handoff.sent` copies. A failure there is pushed to `attachment_notices`-style problems on the response as `handoff_record_problem: Option<String>` (new response field), never undoing the started Thread.

## `thread_send` (`commands.rs:4816`; TS `threadSend`, `api.ts:2375`)

Gains a fourth argument `packet: Option<PacketSend>` (TS `packet?: PacketSend | null`). Same check before `session.send_input`; same record after it succeeds, with `to_thread` = this Thread (US3 scenario 4). Returns `Vec<String>` as today; a record problem is appended to that list as one more notice.

## `PacketSend`

```text
{ from_thread: string, packet_sha256: string, prepared_sha256: string, ask_of_next: string, tokens_estimate: number }
```

`edited` is computed by the host as `packet_sha256 != prepared_sha256`; the client does not send it.

## `task_launch`

Unchanged in 028 (plan.md Open question 4): 012 US4 wires `PacketSend` and `check_packet_send` into it.
