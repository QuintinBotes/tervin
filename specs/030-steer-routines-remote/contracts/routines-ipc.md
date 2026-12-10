# Contract: routine IPC

Rewritten on 2026-11-17: 012 creates no shared table (its `board_rules` is its own, 012 D7), so
routines have a table and a command pair of their own; fire-now and delete are deferred (plan D4,
D5). Adding the two commands is an IPC surface change: written plan and Codex design review first
(plan part B, brief round 2). They land with the Settings rows (T027, T028, after 016 E4), each
with an `invoke()` caller in `ui/src/lib/api.ts` (`ui/src/lib/ipc.registered.test.ts`) and a
reader outside `api.ts` (`exports.reachable.test.ts`).

| Command | Args | Returns | Notes |
|---|---|---|---|
| `routine_save` | `{ routine: { id?, name, config, enabled } }` | `Routine` | creates or replaces one row of `routines` for the open project; owner taken from git identity at save |
| `routine_list` | `{}` | `RoutineRow[]` | every routine of the open project, each with its newest fire composed into `sub` |

`routine_save` refuses with a sentence, and writes nothing, when:
- the config does not parse (the parse sentence);
- the profile does not exist, or its runtime does not declare `native_permission_bridge:
  Supported` (owner answer 2): the sentence names the host and quotes its own capability
  sentence;
- the profile's binary is `NotInstalled` or `Unproven` (`Located`'s own sentence).

At every fire the checks are not repeated against the current snapshot: they run on each
`PreparedLaunch` that `launch_prepared` then takes (plan part B item 5), so the profile, adapter
and binary admitted are the ones launched, and a profile that preparation re-resolved refuses. A
failure there is a `refused` fire row with the sentence.

`RoutineRow`: `{ id, name, config, owner_name, owner_email, enabled, sub, unreadable: string |
null }`, where `unreadable` is the parse sentence for a row whose config does not parse.

## Settings row sub (composed at read)

"Owner: <owner_name>. Last fired <HH:MM>: <n> launched, <m> refused: <first refusal sentence>."
plus " <k> left for the next fire." when the fire's `left_over` is above zero. A missed fire: "Missed <HH:MM>: no fire was recorded between <HH:MM> and <HH:MM>.", which
says what was observed and no cause (a clock set forward misses with the window open). An
interrupted one: "Started at <HH:MM> and recorded no end." A refused one: "Not fired at <HH:MM>:
<sentence>."
