# Contract: routine IPC (blocked on spec 012 FR-009)

012 owns `automation_save` and `automation_list` and the `automations` table. This spec adds two
commands to `generate_handler!` in `crates/tervin-app/src/lib.rs` (`:1077`), each with an
`invoke()` caller in `ui/src/lib/api.ts` (required by `ui/src/lib/ipc.registered.test.ts`).
Adding them is an IPC surface change: written plan and adversarial Codex review first.

| Command | Args | Returns | Notes |
|---|---|---|---|
| `automation_delete` | `{ id }` | `()` | deletes the row; its `routine_fires` rows stay, so Insights keeps history |
| `automation_fire_now` | `{ id }` | `FireReport` | a press: launch rows are `Actor::Human`, not the routine |

`automation_save` gains (when 012 lands) acceptance of `kind: "schedule" | "event"` with
`config_json` as in `data-model.md`, and refuses with a sentence when:
- the profile's runtime does not declare `native_permission_bridge: Supported` (research R6);
- the config does not parse.

`FireReport`: `{ launched: n, refused: [{ task_id, sentence }], failed: [{ task_id, sentence }], left: n }`
where `left` is the number of `ready_for_agent` Tasks beyond the per-fire cap.

## Settings row sub (written to `last_fire_sub`)

"Owner: <owner_name>. Last fired <HH:MM>: <n> launched, <m> refused: <first refusal sentence>."
plus " <k> left for the next fire." when `left > 0`. A missed fire: "Missed <HH:MM>: the window was closed."
