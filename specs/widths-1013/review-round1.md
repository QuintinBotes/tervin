# Review, round 1 (Codex, gpt-6.3-astra, one round by the owner's rule): NO-GO

What was done with each, in the commit after the reviewed one:

- P2.1, mixed versions: **left**. A daemon from before this change switches the mode off after every
  read, so a program that asked for it is measured without it when that daemon gives the pane back.
  A protocol step would refuse that daemon and lose every session it holds. An older app attaching to
  a pane a newer one opened with the setting on is the same, the other way round.
- P2.2, byte replay: fixed, `a_replay_from_bytes_says_how_the_pane_opened_and_what_was_asked_for_before_they_begin`.
- P2.3, a lost supervisor: fixed, the start of a session is queued behind the bytes before it. No test.
- P2.4, half a character across a move: fixed, `a_character_whose_second_half_comes_after_the_move_is_still_one`.
  Across an attach it is **left**, and ARCHITECTURE.md says so.
- P2.5, a stored Block and a mode changed since: **left**. It needs the mode kept with each Block, a
  schema step. Before this change a card always used Unicode 11 widths, whatever the pane used.
- P3, the prefix read as output: fixed, `a_program_that_has_written_nothing_is_not_made_to_look_as_if_it_had`.
- P3, `tervin attach` leaving the mode on: fixed with XTSAVE and XTRESTORE. No test of the command.
- P3, save and restore in the window: fixed, `is_put_back_to_what_it_was_when_a_program_saved_it`.

The verdict as it was given:

Reviewed `21c82cff` against the plan for #1013. **No P1 findings. Five P2 findings and three P3 findings.** The four documented differences in `ARCHITECTURE.md` are excluded.

## P2

1. **Mixed versions can disagree about mode 2027.** [protocol.rs:330](crates/terminal-core/src/daemon/protocol.rs#L330), [graphemes.ts:171](ui/src/lib/graphemes.ts#L171)

   With the previous daemon, have a program write `CSI ?2027h`, wait for a flush, then write `👩‍💻|`. The previous daemon forcibly disables clustering after every `feed`. The new window keeps it enabled. The cursor ends at column 5 in the model and 3 in the window, counting from zero.

   The reverse also fails. An older app using its default Unicode 11 provider ignores mode 2027 when attaching to a pane opened with clustering enabled by a newer app. The optional field is serialization-compatible in both directions. The behavior requires capability negotiation or a protocol version change.

2. **Byte replay confuses a program's first mode change with the opening default.** [server.rs:1226](crates/terminal-core/src/daemon/server.rs#L1226), [TerminalPane.tsx:5121](ui/src/components/TerminalPane.tsx#L5121), [graphemes.ts:173](ui/src/lib/graphemes.ts#L173)

   Open a 1,001-column pane with clustering off, forcing byte replay. Let the program write `CSI ?2027h`, then reattach and send `RIS` followed by `👩‍💻|`. The original window returns to off and reaches column 5. The reattached window has recorded the program's request as its reset default and reaches column 3.

   Eviction introduces a second failure. A pane opened on, switched off by its program, and then given more than 256 KiB of output loses the switch. Byte replay enables clustering again. Tracking the mode at the beginning of the retained suffix would address this.

3. **Reattaching after supervisor loss can inherit queued mode changes from the previous connection.** [TerminalPane.tsx:5121](ui/src/components/TerminalPane.tsx#L5121)

   Queue `CSI ?2027h` in the old window, lose the connection before xterm parses it, and let the program switch back off while disconnected. Reattach while the old write is still pending. `begin(true)` runs synchronously, then the queued `h` establishes an incorrect reset default. The off/off screen replay contains no corrective mode sequence.

   I reproduced this ordering with xterm and a recorded replay. The window finished with both `on` and `reset` true. The initialization needs the same write-queue ordering discipline as `live()`.

4. **Moving a pane between parts of a grapheme loses the join state.** [paneparcel.ts:128](ui/src/terminal/paneparcel.ts#L128), [paneparcel.ts:169](ui/src/terminal/paneparcel.ts#L169)

   Enable clustering, write `👩‍` (woman followed by ZWJ), move the pane, then write `💻|`. The move permits this boundary because both UTF-8 characters are complete. The parcel preserves the mode and reset default, but its trailing keyboard-mode sequence clears xterm's preceding-character state.

   I reproduced this through the actual `packPane` and `unpackPane` functions. The uninterrupted terminal reached column 3 and the moved terminal reached column 5. Splitting `❤️` across the move also failed. Formatted screen replay has the same exposure because its trailing cursor and rendition sequences clear that state.

5. **Stored Blocks can render different text after a mode change.** [history.ts:444](ui/src/terminal/history.ts#L444), [history.ts:745](ui/src/terminal/history.ts#L745), [outputparse.ts:50](ui/src/terminal/outputparse.ts#L50)

   Capture a Block with clustering enabled whose output is `👩‍💻\x1b[3Gx`. Switch clustering off in a subsequent command, then load the earlier Block from storage. `history.ts` supplies the pane's current mode.

   I verified that `parseOutput` returns `👩‍💻x` with the original mode and `👩‍x` with the later mode. The stored bytes are intact, but the reconstructed text loses the laptop. The Block needs its original width mode.

## P3

- **The synthetic prefix counts as evidence of remote output.** [pty.rs:931](crates/terminal-core/src/pty.rs#L931), [builder.rs:1471](crates/block-engine/src/builder.rs#L1471). Open a clustering-enabled `ssh build-server` pane whose child initially produces nothing. The prefix alone can promote `Entered` to `Unreported` before SSH writes anything. This contradicts the builder's observation requirement.

- **CLI attach can leave the enclosing terminal in clustering mode.** [attach.rs:116](crates/tervin-app/src/attach.rs#L116). Attach to a clustering-enabled pane from a terminal supporting 2027, then detach. The replay enables the mode, and `LEAVE` does not restore it.

- **Mode save and restore remain unsupported in the window.** [graphemes.ts:19](ui/src/lib/graphemes.ts#L19). The implementation acknowledges this shortcut. `CSI ?2027s`, `CSI ?2027h`, `CSI ?2027r` leaves xterm enabled. This limitation deserves explicit coverage alongside the documented differences. I did not independently verify the native library's restore behavior.

## Checks that passed

- **Chunk offsets and Block boundaries.** The prefix enters `ChunkAssembler::push` before program output. Signal, pending-marker, mode-change and query offsets are rebased correctly. I found no prefix leakage into an ordinary command's captured output.
- **Replay byte accounting.** Both replay paths include their synthetic bytes in the boundary count. Screen replay also reserves their space against its size limit.
- **Ordinary spawn and attach.** The matching-version initialization and reset paths are consistent when writes have drained and the screen replay is complete.
- **Width corpus.** All 1,233 entries matched in both modes after accounting for the documented flag and VS15 differences. All eight recorded screen replays matched their uninterrupted xterm counterparts.

The review was read-only. I ran in-memory xterm probes against the installed dependencies and inspected the Rust implementation and previous commit. I did not rebuild or run the native Rust or full workspace suites. The working tree remains clean.

**NO-GO**