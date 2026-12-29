# The one review of #1037, and what was done

Codex, read-only, over the built diff at `0a2a51d2`. Its text is below, unchanged. There was no second review,
so nobody but the builder has read the fixes.

| Finding | What was done |
| --- | --- |
| P1.1 | Fixed. `dictation_start` opens nothing. The window calls `dictation_open` only for a press still wanted, and `Ears` takes open and close one at a time, so a close that crosses an open ends closed. |
| P1.2 | **Narrowed.** `dictation_type` looks in the host with `pane_order` held: a password question, the shell's last mark, the same shell. A program that started before its mark reached the host is still typed the words. No Return is sent. |
| P1.3 | Fixed. The calls that may throw are Objective-C, `dictation_ears.m`, with the handler in the same frame. |
| P2.1 | Fixed. The mark says on before the host is told to open, and a password question is said once the host has closed. |
| P2.2 | Fixed for what the detector sees: `set_secure_input` ends the session itself. Its raw-mode limit is in SECURITY.md. |
| P2.3 | Fixed. Thrown away is never taken back, and Escape or a press tries the stop again. |
| P2.4 | Fixed. One lock and one state that only goes forward. |
| P2.5 | Fixed. The window is told, and a stop for a session the host does not have clears the mark. |
| P2.6 | Fixed. A change of surface, pane or agent closes it, whichever it was for. |
| P2.7 | Said, not prevented: words at a prompt are saved with the pane's screen, as typed ones are. SECURITY.md. |
| P3.1 | Fixed. Control characters but the new line become spaces. |
| P3.2 | Fixed. The file cannot bind `dictation.toggle`, and a held key is one press. |
| P3.3 | Fixed. Such a language is drawn as not on this Mac. |

---

# Correctness review — #1037

**Verdict: NO-GO.** I found three P1 findings, seven P2 findings and three P3 findings in `origin/batch-7...HEAD` at `0a2a51d2`.

The main blockers are microphone lifecycle races, delivery into a pane whose state has changed, and an Objective-C exception guard that cannot protect the release build.

## P1 — Blockers

### P1.1 — A cancelled start can leave an unmarked microphone running

**Introduced by this change.** `ui/src/lib/dictation.ts:122–128,137–144`, `crates/tervin-app/src/dictation.rs:397–435`, `dictation_mac.rs:407–427`.

A concrete ordering, reproduced with the UI code and deferred IPC replies, is:

1. Press Dictate. The window awaits its event subscription.
2. Press Escape before subscription completes. The window sets `dropped` and sends Stop.
3. Subscription completes. Line 123 checks the session ID but ignores `dropped`, so it sends Start.
4. The host processes Stop before Start. Stop succeeds without finding a session.
5. Start opens the microphone. Its reply reaches the window before the Stop reply.
6. The Start continuation sees the same session and sends no compensating Stop. The Stop continuation then removes the indicator.

The microphone can now run until recognition ends or the host's two-minute limit intervenes.

There is a second race after `wanted()` succeeds at `dictation_mac.rs:407`. Cancellation can remove the session before `engine.start()`. The engine still starts, and `Desk::opened` closes it afterwards. A window close or reload before `DESK.begin` also leaves no record that the pending start was cancelled.

The host needs cancellation that survives a late Start, and opening and cancellation must be coordinated through the actual engine transition.

### P1.2 — The final text can reach a running program or password reader

**Introduced by this change's use of the existing pane-write path.** `ui/src/lib/dictation.ts:50–59,70–80`, `ui/src/components/TerminalPane.tsx:1778–1782,3789–3793,6206`, `crates/tervin-app/src/commands.rs:2303–2345`.

`paneAtItsPrompt` reads the last prompt state observed by xterm. `writeToPane` validates characters and submits an ordinary PTY write. The host has no indication that this particular write requires a prompt or must refuse secure input.

A concrete sequence:

1. Begin dictating at an integrated zsh prompt with `cat` already typed.
2. Press Ctrl-O just before the recognition result arrives. Zsh accepts the line without a carriage return, as the existing real-PTY test at `crates/terminal-core/tests/pty_roundtrip.rs:234` establishes.
3. The shell starts `cat` before xterm processes the command-start marker. `handles.prompt.entered` remains false because the key contained neither CR nor LF.
4. Deliver the final transcription during that interval. Both UI checks pass and the text goes to `cat`.

The same ordering applies to a command beginning a hidden read while its secure-input notification is still in transit.

The host already has stronger prompt evidence in `crates/block-engine/src/builder.rs:831–839` and an ordering mechanism in `crates/tervin-app/src/state.rs:2432–2452`. Dictation needs a guarded write using that evidence, with the original backend pane identity and a secure-input check at delivery.

### P1.3 — Objective-C exceptions can terminate the release build

**Introduced by this change.** `crates/tervin-app/src/dictation_mac.rs:227–233,376–380,411–426`, `Cargo.toml:65–68`.

The release profile sets `panic = "abort"`. The installed `objc2` 0.6.5 source explicitly documents that `exception::catch` cannot catch Objective-C exceptions under this configuration. The repository already recognizes this limitation at `crates/tervin-app/src/macos.rs:1798–1803`. See also [objc2's exception documentation](https://docs.rs/objc2/latest/objc2/exception/fn.catch.html).

A concrete failure case is an input device disappearing or changing its hardware format after the format check and before tap installation or engine preparation. Apple documents that unavailable input can raise an exception. The code also checks the output format where Apple recommends checking the hardware input format. [Apple's input-node documentation](https://developer.apple.com/documentation/avfaudio/avaudioengine/inputnode).

An exception on that path can terminate Tervin and every workspace window. The asynchronous recognition and audio callbacks are outside `caught` altogether.

Use an exception boundary implemented entirely on the Objective-C side for operations that can throw, and exercise the failure path in a release-profile build.

## P2 — Significant correctness defects

### P2.1 — The indicator depicts an open microphone as off during startup

**Introduced by this change.** `dictation_mac.rs:419–427`, `dictation.rs:412–415`, `ui/src/lib/dictation.ts:119–128`, `ui/src/shell/DictationMark.tsx:37–49`.

With permissions already granted, `engine.start()` succeeds before the host returns the start result. Until that result or a partial transcription reaches React, the indicator remains in `asking`, displaying **MicOff** and “Opening the microphone.”

Delay delivery of the successful IPC response and the microphone remains open in that state for the delay. The implementation cannot uphold the absolute indicator promise in `SECURITY.md:1616`.

Separately, `ui/src/lib/dictation.ts:183–184` announces that the microphone is off at a password question before Stop has acknowledged closure. I reproduced that ordering in the UI harness.

### P2.2 — A password question can be missed completely

**Introduced by this change.** `dictation.rs:283–319,399–406`, `ui/src/lib/dictation.ts:177–184`, `crates/tervin-app/src/state.rs:2002–2021`.

The host polls current secure-input state every 100 ms. The PTY watcher samples every 20 ms. The UI ignores all target changes while finishing.

A concrete sequence:

1. Stop dictation with words kept. The UI enters `closing`.
2. The pane starts an unechoed read and ends it between two host dictation polls.
3. The host's existing secure-input watcher records both transitions. The dictation watcher sees neither. The UI receives both but ignores them because it is closing.
4. The shell returns to its prompt and the final words arrive. They are typed.

I reproduced the UI half of this sequence.

`AppState::set_secure_input` already ends screen watches immediately for precisely this reason. Dictation needs an equivalent irreversible cancellation at the secure-input transition. The existing detector's raw-mode limitation also needs to qualify the new password promise.

### P2.3 — Escape can become a request to keep the words

**Introduced by this change.** `ui/src/lib/dictation.ts:91–96,137–148`.

Press Escape while listening, reject the Stop IPC promise, then deliver an ordinary final recognition result. The catch block resets `dropped` to false. The final result is consequently inserted into the draft or pane.

I reproduced this with the actual UI module.

Failure to close the microphone must leave the decision to discard irreversible. Retrying shutdown and accepting a transcription are separate decisions.

### P2.4 — Native teardown can run concurrently and repeatedly

**Introduced by this change.** `dictation.rs:205–242,283–305`, `dictation_mac.rs:439–474`.

A concrete ordering:

1. Stop with `keep=true`. `Desk::finish` marks the session finishing and releases the lock.
2. While `microphone.finish()` is running, the watcher observes a password question or the recognition callback delivers its final result.
3. `Desk::end` takes the same microphone and calls `close()`.
4. Both paths can now call `stop`, `removeTapOnBus:` and `endAudio` on the same objects. `Drop` calls `close()` again.

Even an ordinary successful finish repeats teardown when the final result arrives and again on destruction. The `unsafe impl Sync` explanation does not establish safety for these overlapping operations.

Furthermore, `shut()` suppresses its result, while `Desk::finish` unconditionally announces `Closed`.

The native microphone needs serialized, idempotent shutdown with a single owner of the transition. Recognition completion and cancellation should remain distinct.

### P2.5 — Closing and reopening the main window leaves a stale session

**Introduced by this change.** `crates/tervin-app/src/lib.rs:1280–1303`, `dictation.rs:193–201,326–329`, `ui/src/lib/dictation.ts:137–154,177–191`.

Start listening, close the main window using its red button, then reopen it.

On macOS this window is hidden and its webview survives. The host silently removes the session. The visibility handler can request a keep-stop, but a keep-stop against a missing session produces no `Ended` event. The window retains the old session and can display “Microphone on” indefinitely. Subsequent toggle presses keep targeting the missing session.

I reproduced the surviving-window state with a silent host removal. Escape can clear it, but a normal toggle cannot.

### P2.6 — The promised target-loss behavior is incomplete

**Introduced by this change.** `ui/src/lib/dictation.ts:63–68,177–191`, `SECURITY.md:1613–1616`.

Start dictating into the composer, then select another terminal pane without changing the active agent thread. Recording continues because the composer branch checks only `activeThreadId`. The existing pane-selection implementation at `ui/src/lib/store.ts:7040–7064` does not change that ID.

The converse also applies. Selecting another agent while dictating into a pane does not necessarily change the active pane.

I reproduced the composer case. The documentation promises closure on either navigation. The implementation observes only the identity associated with its particular target type.

### P2.7 — An unsubmitted transcription can be saved to disk

**Introduced by this change's delivery into an existing persistence path.** `ui/src/lib/dictation.ts:79`, `ui/src/lib/store.ts:1817,6557–6583`, `ui/src/components/TerminalPane.tsx:2298–2310`, `SECURITY.md:1623–1626`.

With the default session-restore setting enabled:

1. Dictate a distinctive phrase into an ordinary echoing shell prompt.
2. Stop and leave the line unsubmitted.
3. Change the layout or wait for the output checkpoint.

The echoed text is part of the serialized terminal grid and is eligible for `scrollbackSave`. The host persists that grid at `crates/tervin-app/src/commands.rs:15155–15158`.

The dictation module itself has no dedicated transcript log. The broader requirement that words are never stored does not hold after insertion, even before Return. The security explanation needs to state that ordinary pane persistence can include the words, or the implementation must prevent that persistence.

## P3 — Additional correctness and disclosure issues

### P3.1 — The composer receives unsanitized control characters

**Introduced by this change.** `ui/src/lib/dictation.ts:74–79`.

The pane route normalizes whitespace and uses the existing control-character validator. The composer route appends the recognition string verbatim. I verified that a synthetic final result containing LF and ESC preserves both in the draft.

This does not immediately submit anything, but it fails the stated character restriction if that restriction applies to both destinations.

### P3.2 — A settings file can assign dictation to ordinary typing

**Introduced by this change's new action.** `crates/tervin-app/src/settings_file.rs:178–191,479`, `ui/src/lib/keymap.ts:302,968–984`, `ui/src/App.tsx:1462–1479`.

The actual `appearance.dictation` switch is correctly excluded from TOML. However, once the switch has been enabled in Settings, the file can supply:

```toml
[keybindings]
"dictation.toggle" = "a"
```

I verified that the keymap resolves this to dictation in terminal, composer and overlay contexts, including repeated keydown events. Holding a binding can therefore repeatedly toggle recording without fresh presses.

The switch remains protected, but the deliberate-press guarantee is weaker than the microphone disclosure suggests.

### P3.3 — The language picker can offer an unsupported language

**Introduced by this change.** `ui/src/surfaces/settings/dictation.tsx:44–50,58–69`, `ui/src/lib/strings.ts:2566–2570`.

An unsupported language supplied through `dictationLanguage` is reintroduced into the selectable list alongside the filtered supported languages. The interface simultaneously says only on-device languages are available and counts the unsupported language among those omitted.

The host still refuses it at startup. This is a presentation defect.

## Checks that held

- **On-device recognition.** The host checks `supportsOnDeviceRecognition` before opening, sets `requiresOnDeviceRecognition`, and reads it back. This matches [Apple's documented condition](https://developer.apple.com/documentation/speech/sfspeechrecognitionrequest/requiresondevicerecognition). I found no explicit network fallback. Rechecking support after the potentially lengthy permission dialogs would reduce the remaining uncertainty.
- **Objective-C declarations.** Against the installed macOS SDK, I found no independent selector, integer-width, BOOL, block-signature or return-ownership mismatch in the declarations used. The exception and concurrency findings remain.
- **Privacy declarations.** Both required usage descriptions are present, the audio-input entitlement is referenced by the Tauri configuration, and both plist files passed `plutil -lint`.
- **Pane characters.** The pane route uses `writeToPane`, sends no appended Return and retains the existing rejection of C0, DEL and C1 controls.
- **Late results.** Ordinary recognition callbacks arriving after removal of their session are rejected by the session-ID checks. An already extracted callback can still emit after removal because `hear` releases its lock before sending at `dictation.rs:265–270`.

## Verification scope

This was a read-only review of the requested diff and its relevant existing dependencies. I ran in-memory checks against the actual TypeScript modules with simulated IPC timing, inspected the installed SDK headers and `objc2` source, validated the plists, and ran `git diff --check`.

I did not rebuild the app, run the full suites, open the microphone, answer permission dialogs, exercise real recognition, or observe network traffic. The native race sequences are code-path findings, not claims of observed hardware failures.

**NO-GO**
