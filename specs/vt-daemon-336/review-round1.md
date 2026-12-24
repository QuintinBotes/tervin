# Review of #336 — NO-GO

Reviewed `7d7a014d` against merge base `20b1c53a` using the requested three-dot diff, the plan and the research branch. The diff covers 36 files. I made no changes.

The model is a sound direction. The main blockers are in the contract between the model, the daemon and xterm.js. A correctly reconstructed screen can still be damaged by the window, and several attach races undermine the guarantees the protocol makes.

Paths below abbreviate `crates/terminal-core/src/daemon/` as `daemon/`.

## P1 — Data loss, security or false statements

### 1. The reattach banner destroys restored screen contents

**Pre-existing, now undermines the new screen restoration.**  
`ui/src/components/TerminalPane.tsx:2302–2304, 2402–2409, 4651–4655`

Take a primary screen with four populated rows, move the cursor back to row 1, column 2, and reattach. The formatter restores that cursor. The window then writes two explanatory lines starting there, overwrites existing rows, resets the pen and leaves the cursor somewhere else.

I reproduced this with the installed xterm.js and the branch's actual banner function. The next live `X` changed `four` into `Xour`. Two existing rows had already disappeared.

The alternate-screen exception helps vim, but primary-screen programs, multiline prompts and cursor-addressed output are equally entitled to their screen.

**Fix:** Put the notice outside the terminal for both screens. Preserve the reconstructed cursor, rendition and contents without writing UI prose into the PTY's display.

### 2. Replay can generate input to the live shell

**Introduced for reconstructed screens. Pre-existing for byte fallback.**  
`daemon/vt.rs:112–114, 367`; `daemon/server.rs:1182–1191`; `ui/src/components/TerminalPane.tsx:4669–4679, 5490–5505`

There are two paths.

- A program enabled focus reporting with `CSI ?1004h`. The formatter restores modes. xterm.js responds to enabling that mode by reporting focus immediately.
- A fallback replay contains an earlier cursor-position query, `CSI 6n`. xterm.js answers it again.

I reproduced both responses with the installed xterm.js. The first generated `ESC[O` and the second generated a cursor-position report.

The attach promise can resolve before xterm parses the replay. At that point `writableBackendId()` succeeds and `onData` forwards the response to the shell. The `typed` distinction only protects broadcasting.

Having no libghostty PTY callback correctly silences the daemon. It does nothing to silence the receiving terminal.

**Fix:** Suppress replay-generated terminal responses until xterm has parsed the boundary. Keep genuine user input separate from generated replies.

### 3. A pane ending during attach can be reported as live indefinitely

**Pre-existing, with a larger race window on this branch.**  
`daemon/server.rs:575–599, 722–745`; `daemon/client.rs:747–758`; `ui/src/components/TerminalPane.tsx:4669–4689, 6110–6119`

A concrete interleaving:

1. Attach obtains the session and reads `alive = true`.
2. The child exits. Its pump records the exit, removes the session and backlog, and sends `Exited` to the existing subscribers.
3. Attach subscribes afterwards and returns the earlier `alive = true`.
4. The new subscriber never receives another exit.

The window can now claim a finished session is running.

There is also an interleaving in which `Exited` arrives during replay. The exit handler does not acquire the backlog lock. The client removes the sink and boundary, and subsequent replay pieces are discarded.

The new resize call and potentially expensive formatting enlarge both opportunities.

**Fix:** Serialize attachment and exit against the same pane lifecycle state. A successful attach must have an ordered replay and boundary followed by any exit, or return an already-finished result.

### 4. Secure-input protection is established too late

**Pre-existing, aggravated by larger replays.**  
`daemon/server.rs:591–632, 706–721`; `crates/tervin-app/src/commands.rs:646–661`; `ui/src/components/TerminalPane.tsx:1930–1938, 4669–4680, 6102–6108`

Reattach to a pane already waiting for an unechoed password. The daemon answers the attach before formatting and sends the secure-input state after the entire replay. The window can enable writing before it receives that state.

There is a second race at startup. The secure-input event can arrive before `handles.backendPaneId` is assigned, in which case the listener ignores it. The watcher reports transitions only, so the state may remain wrong until the password prompt ends.

That affects the gates for broadcast input and saved scrollback.

**Fix:** Include the initial secure-input state in the attach response, or keep those gates closed until an ordered initial state has been applied. Serialize subsequent transitions with that initial observation.

### 5. The promised 1,000 lines can become zero lines of history

**Introduced.**  
`daemon/screen.rs:104–111, 219–234`; `daemon/screen/tests.rs:670–698`; `CHANGELOG.md:15–23`; `SECURITY.md:329–334`

The branch's own 900-row truecolour test demonstrates the problem. Once the formatted result exceeds 3 MiB, the implementation drops **all** history and retries with the visible screen alone.

A 1,000-line colour-heavy log therefore fails the stated goal even when the daemon still possesses the lines. The changelog promises those lines unconditionally.

The explanatory message also blames history exceeding 3 MiB when the code actually measures the combined formatted screens.

**Fix:** Send the newest retained history within a defined transport policy, or support a streamed replay large enough to meet the requirement. If the requirement is deliberately weakened, the plan and user-facing claims need to say exactly when.

### 6. The fallback can give mutually contradictory explanations

**Introduced.**  
`daemon/server.rs:985–988, 1050–1062, 1200–1215`

Open a 1,001-column pane, enter vim and reattach. The model is unavailable and the alternate-screen byte ring is empty.

The resulting explanation says both:

- “its most recent output was replayed instead”
- “nothing was replayed”

The same first claim is wrong for an empty ring after a single oversized batch.

Additionally, the older alternate-screen message says the daemon has the program's bytes even though `Backlog::record` explicitly discards them.

**Fix:** Construct the explanation from the actual number of bytes sent and the reason the model was unavailable. Distinguish an empty fallback from a successful byte replay.

### 7. A known loss is reported as `missing: None`

**Introduced.**  
`daemon/screen.rs:219–277`; `daemon/protocol.rs:224–233`; `docs/ARCHITECTURE.md:925–929`

The architecture document explicitly acknowledges that the saved cursor is lost. The protocol nevertheless says `None` means nothing known was omitted.

For example, save the cursor at row 2, column 4 with `ESC 7`, move elsewhere, attach, then issue `ESC 8` and print `X`. The restored terminal lacks the original saved position.

I confirmed the resulting difference in xterm.js. The live terminal writes at the saved position and the terminal without that saved state writes at the origin.

**Fix:** Restore the saved state or report its loss. The definition of `missing` must agree across the implementation, protocol and documentation.

### 8. The alternate-screen notice claims a program is still running without evidence

**Introduced.**  
`ui/src/components/TerminalPane.tsx:2417–2422`; `daemon/screen.rs:204–209`

A process can enter the alternate screen and finish without leaving it, returning control to a still-running shell. A shell can also enter the mode itself.

The model establishes which screen is active. It cannot establish that the full-screen program is still running.

**Fix:** Say the session was reattached on the alternate screen. That is the fact the daemon observed.

## P2 — Wrong in a reachable case

### 9. Resize and replay are separate critical sections

**Introduced.**  
`daemon/server.rs:553–562, 574–599`; `ui/src/components/TerminalPane.tsx:4610–4615, 4674–4679, 5532–5536`

Client A attaches at 80 columns. Its resize completes and releases the pane lock. Client B resizes the same pane to 120 columns before A reacquires the lock. A receives a screen formatted for 120 columns.

A single window can encounter a related problem by resizing while its attach is outstanding. The later `ptyResize` updates the PTY but cannot retroactively change the replay already being parsed.

The daemon also ignores the attach resize result.

**Fix:** Hold the pane lock across the successful resize and snapshot decision. Carry the actual formatted dimensions back to the window and handle a changed receiving grid explicitly.

### 10. A second attach can replace the first attach's callbacks

**Pre-existing.**  
`daemon/client.rs:389–401, 602–612, 698–719`; `ui/src/components/TerminalPane.tsx:2202–2207, 4880–4889`

Issue two attach requests for the same pane before the first replay completes. The second replaces the sink and boundary entries before acquiring the serialized request lock.

The first replay can reach the second sink. Its boundary consumes the second callback, leaving the second replay without its own boundary. A pane already subscribed can also deliver live bytes to the replacement sink before its new replay.

**Fix:** Reject or coalesce duplicate outstanding attaches per pane, including the interval until boundary delivery.

### 11. Byte fallback still splits escape sequences around the banner

**Pre-existing.**  
`daemon/server.rs:1182–1216`; `ui/src/components/TerminalPane.tsx:4646–4655`

Let a fallback pane end its buffered output with `ESC[3` and write `1mX` immediately after attach.

The server sends the prefix, boundary, then suffix. The window writes the banner inside the sequence. I reproduced this in xterm.js, where `1mX` appeared as literal text.

The model's explicit continuation handling is an improvement, but fallback does not share it. A ring beginning partway through a sequence has a corresponding problem at its other end.

**Fix:** Keep notices outside the parser stream and explicitly handle or disclose incomplete fallback sequences.

### 12. The daemon and default window disagree on Unicode cell widths

**Introduced.**  
`daemon/vt.rs:209–228, 345–367`; `ui/src/components/TerminalPane.tsx:4047–4049, 8366`; `ui/src/lib/store.ts:1559`

The default window uses Unicode 11 without grapheme clustering. The model can use grapheme clustering, including when a program enables mode 2027.

For an example, enable that mode and print `👩‍💻AB`. The installed default xterm configuration measures six cells. Ghostty's clustered width is four. A subsequent cursor placement based on the model can overwrite the `A` instead of appending after the `B`.

I verified the xterm side. The [libghostty Unicode documentation](https://lib.ghostty.org/vt/group__unicode.html) describes its corresponding width rules.

**Fix:** Make the model's width configuration part of the compatibility decision and test the actual renderer configurations, especially wrapped emoji near the right margin.

### 13. Replay formatting stalls the pump and has no corresponding bound on accumulated reads

**Introduced cost on a pre-existing unbounded queue.**  
`daemon/server.rs:589–621, 695–699, 1382–1391`; `daemon/vt.rs:232–238, 379–395`; `crates/terminal-core/src/pty.rs:796–817`

An attach holds the pane lock through formatting, snapshot encoding, decoding, possible second formatting, colour rewriting and frame creation.

During that operation:

- The pane's pump cannot broadcast its next batch.
- The PTY reader continues feeding an unbounded channel.
- The connection's request reader cannot process writes or resizes for other panes.
- An alternate-screen snapshot is collected with `usize::MAX`, outside the 3 MiB replay limit.

Repeated attaches to large, heavily styled panes are the important workload here. The research's ordinary formatting measurements do not establish an upper bound for it.

I found no direct new lock-order inversion. The concern is the amount of work performed while holding the lock and the memory accumulated behind it.

**Fix:** Bound pending PTY reads and snapshot memory. Separate the atomic capture from expensive formatting while preserving an ordered queue for subsequent live output.

### 14. The 3 MiB maximum is exceeded after formatting

**Introduced.**  
`daemon/screen.rs:220–251`

The remaining budget subtracts the program's formatted bytes. It does not reserve space for `BETWEEN_SCREENS` or the final cursor-shape sequence, both appended afterwards.

A result sufficiently close to the cap exceeds the documented maximum. The separately sent continuation can add another 1 MiB to the queued data.

Individual screen frames remain safely below the 4 MiB payload limit. This finding concerns the aggregate limit and its queue-budget argument.

### 15. Picture detection confuses a request with an image that was drawn

**Introduced.**  
`daemon/screen.rs:378–399, 421–453`

An iTerm2 `OSC 1337;File=inline=0` transfer is classified as a picture. An incomplete image introducer followed by cancellation is also enough to set the permanent flag.

The flag survives resets and erasure. Consequently, later attaches can keep reporting pictures that were never displayed or are no longer relevant.

**Fix:** Track completed display operations or use wording limited to observing image-related output.

## P3 — Minor findings

### 16. The colour rewrite is based on an incorrect rendering assumption

**Introduced.**  
`daemon/screen.rs:305–350`; `daemon/screen/tests.rs:577–593`; `docs/ARCHITECTURE.md:927–929`

The installed xterm.js renderers brighten bold low palette indices in **both** colour modes:

- `node_modules/@xterm/xterm/src/browser/renderer/dom/DomRendererRowFactory.ts:420–426`
- `node_modules/@xterm/addon-webgl/src/TextureAtlas.ts:324–330`

The test establishes the emitted representation without testing the alleged visual difference.

I found no demonstrated corruption of ordinary text, correctly encoded OSC 8 links or truecolour sequences by `short_colours`. Its byte scan does assume that matching escape sequences can occur only in formatter-generated SGR.

**Recommendation:** Remove the rewrite unless an actual renderer comparison demonstrates a benefit. That also removes the need to trust the byte scan.

### 17. The library override does not prevent the download

**Introduced.**  
`scripts/libghostty-vt.sh:13–35`; `crates/terminal-core/build.rs:16–22`; `package.json:16–26`; `CONTRIBUTING.md:35–38`

Set `GHOSTTY_VT_LIB_DIR` to an existing local copy on a clean, offline macOS checkout and run `pnpm app`.

The script still attempts to download the default archive before Cargo can use the override. Direct Cargo builds behave differently.

The override should be respected consistently or its scope documented.

### 18. The desktop test does not establish screen fidelity

**Introduced test gap.**  
`tests/e2e/reattach.e2e.ts:460–493`; `daemon/screen/tests.rs:325–377`

The desktop test checks the alternate-screen indicator and whether vim accepts input. A blank alternate screen with a working vim would satisfy those assertions. The screenshot is not compared.

The Rust test compares two libghostty terminals. That is valuable, but it does not detect disagreements with xterm.js, the window's banner or its response handling.

Add a deterministic comparison of visible cells, cursor, primary history and the first subsequent live write in the receiving xterm.

## Checks that passed review

| Area | Assessment |
|---|---|
| FFI declarations | No concrete mismatch found in the functions, option values, output types, RGB buffers, mode structure or memory-usage layout I checked. |
| Ownership | Terminal and formatter destruction, decoder lifetime and borrowed snapshot buffer handling look correct. |
| Callback | The writer's synchronous lifetime and non-null data contract agree with the implementation. |
| Threading | `Send` without `Sync`, with access serialized through the pane mutex, is appropriate. |
| Library effects | No PTY writer callback is installed. Kitty image storage and APC buffering are explicitly disabled. |
| Ordinary attach ordering | For a single new subscriber without a concurrent lifecycle change, the backlog lock correctly orders broadcast, recording, replay, boundary and continuation. |
| OSC handling | The Rust live gate prevents replay chunks from being processed as fresh Blocks, clipboard requests, cwd or title signals. Raw fallback still reaches xterm's OSC 133 handler, including its prompt-side effects. |
| Protocol | Version 7 is checked on both sides. The optional size tuple and `alternate_screen` field agree across the Rust protocol, client, Tauri IPC and TypeScript. |
| Build | The local static library matches the pinned SHA-256 and contains both arm64 and x86_64. The download checks archive and extracted library separately. CI covers the relevant macOS build jobs. The non-macOS model is conditionally excluded. |

For the FFI review I consulted upstream's [1.1.0 terminal header](https://raw.githubusercontent.com/ghostty-org/ghostty/refs/tags/vt-1.1.0/include/ghostty/vt/terminal.h), [formatter header](https://github.com/ghostty-org/ghostty/blob/vt-1.1.0/include/ghostty/vt/formatter.h), [snapshot header](https://raw.githubusercontent.com/ghostty-org/ghostty/vt-1.1.0/include/ghostty/vt/snapshot.h) and [writer contract](https://lib.ghostty.org/vt/group__io.html). The local download directory contained only the archive. I did not establish that the native library is crash-proof for arbitrary terminal output.

**Verification limits:** `git diff --check`, shell syntax, Warden syntax, archive inspection and in-memory xterm.js reproduction checks passed. I did not run Cargo, Vitest, the desktop suite, a fresh download or a non-macOS build under the read-only constraint.

## Verdict

The library integration is credible. The branch still fails its central promise at the receiving window, has a demonstrated route for replay-generated input, and deliberately discards the requested history in a tested case.

I would require the P1 findings resolved and the attach, resize and continuation cases exercised against the actual receiving xterm before merging.

**NO-GO**