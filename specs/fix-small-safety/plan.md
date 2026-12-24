# Plan: eight small safety fixes

Branch `fix-small-safety`, cut from `fix-restore-left` merged with `v3-p4-models`. One commit per
issue. Two touch a protected surface and are what Codex reviews, each on its own: #482 (what the
startup prune deletes from SQLite) and #461 (the rules engine's policy). The rest (#483, #469,
#485, #490, #453, #454) are the window's behaviour, one parser and two tests.

## #482: an unreadable retention setting deletes nothing

**Today.** `AppState::with_terminals` (`crates/tervin-app/src/state.rs`) reads the window with
`.ok().flatten().and_then(parse().ok()).unwrap_or(30)`, so a failed read and a value that is no
number both prune at 30 days, though what is stored may be 0, "keep for ever".

**Change.** Read it with `stored_retention`, which #437 added for the same reason: no row is the
default, a number is itself, and anything else is an error. On an error the window is 0, and the
`if retention > 0` both prunes stand under is what skips them, as it does for "keep for ever".
Startup says so in a notice. (Round 1: it is that guard and not the prunes, since
`prune_events(0)` deletes everything older than now.)

```rust
let retention = store
    .kv_get(RETENTION_KEY)
    .and_then(stored_retention)
    .unwrap_or_else(|e| {
        notices.push(format!(
            "Could not read how long to keep history: {e}. Nothing was deleted."
        ));
        0
    });
```

No schema change, no new command, no new refusal. `history_set_retention`, the only other prune,
is given its number by the person pressing it and reads nothing.

**Not changed.** `history_retention` still answers 30 where the setting cannot be read, so
Settings names a window that was not applied. To refuse there would hide the buttons that write a
readable value (`PromptHistory` draws them only once it has an answer). To be filed.

**Test.** `crates/tervin-app/tests/startup_retention.rs`: a database with an event and saved
output 40 days old, started under no setting, `30`, `60`, `0`, `0 days` and a blob.

## #461: an exact allow rule matches the command it names

**Today.** `Pattern::Exact` compares both texts with every run of white space turned into one
space, newlines and quoted spaces included. A rule allowing `echo pwd` allows `echo`, newline,
`pwd`, which is two commands; one allowing `rm "a b"` allows `rm "a  b"`, a different file. The
allow answers before the line is rated.

**Change.** Only for an *allow* rule, only narrower: `Exact` has to equal the requested text byte
for byte, as a grant already does. In `covers_everything_that_runs`, in place of `return true`:

```rust
if let Pattern::Exact { command } = pattern {
    return command == action;
}
```

`Pattern::matches` is untouched, so a **deny** or **ask** rule holds back every spelling it does
now: narrowing those would let more run. `Prefix`, `Program` and `Regex` are untouched. An allow
that stops matching leaves the line to the other allow rules and then to the classifier, as a rule
that never matched does.

Equal bytes are equal under the old comparison, so nothing is allowed that was not.

**What stops matching**: any difference in spacing, harmless or not. `rm -rf   build` no longer
answers to a rule for `rm -rf build`, nor does either with a space or a newline at its end.

**Not taken.** Rounds 1 and 2 reviewed drafts that kept harmless spacing, by collapsing it up to
the first character that could begin a quote, then only in a line with none. Each time the review
found a line whose own spacing bash hands back to it (`BASH_EXECUTION_STRING`). Which spacing is
harmless cannot be said simply, and no window offers a way to write such a rule
(`ui/src/lib/ipc.registered.test.ts`), so nobody's rule is known to rely on it.

**Not changed.** `Prefix` still collapses white space, so a prefix rule for `rm "a b"` allows
`rm "a  b"`; and a tool's path is shortened before any rule reads it (round 1, finding 2). Both to
be filed.

**Test.** `an_exact_allow_matches_no_other_command_a_difference_in_spacing_makes`
(`crates/rules-engine/src/policy.rs`).
