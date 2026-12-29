# Review, round 1 (the one review)

Codex, `gpt-6.3-astra`, read only, of `488afe6b..ebdc5ed9`. Verdict: do not accept. What was done
about each finding, in the commit that adds this file; no second review was asked for.

| Finding | Action |
| --- | --- |
| P1 1, a key after a Return passed as the Return | Fixed: the exception is gone and every key counts. `focus-window` waits up to four seconds for a pause of three, so a command typed by hand still works. `a_window_is_not_brought_forward_while_the_person_types` |
| P1 2, an approval and a delayed delivery skipped the check | Fixed: the approval waits the same way, and the main thread asks once more before the move. `an_approved_focus_window_still_waits_for_the_person_to_stop_typing`. The check on the main thread has no test: it needs a real window |
| P2 3, `set_focus` activates Tervin | Fixed: only `unminimize` and `show`, which do not activate in the pinned Tao. Read in its source, not watched on a screen |
| P2 4, a refusal recorded as allowed first | Fixed for typing that is there when it is asked; the test compares both rows. Typing that begins during the audit write still leaves allowed and then denied, as every other verb does |
| P2 5, a stored null read as `false` | Fixed: withheld, except for a chord |
| P2 6, patterns that cover secrets were readable | Fixed: withheld from both answers, with the reason |
| P2 7, `tauri dev` replaced the chosen icon | Fixed: drawn again at `RunEvent::Ready`, and the standard one is drawn from its file there. Not watched in a running app |
| P2 8, two quick choices could leave the older picture | Fixed: what is drawn is read from the store on the main thread at that moment. No test of the order: it needs a running app |
| P2 9, External control kept on after its switch failed to store | There before this change; reported, not changed |
| P3 10 to 12 | Fixed: `list-windows` and `list-settings` refuse any other field; `set` is described as "stored"; the row follows a saved settings.toml, `a_saved_settings_toml_moves_the_chosen_icon_under_the_open_page` |
| P3 13 | Fixed: every type of value is in the contract record, and the no-write test compares five rows after reading each setting by name |
| P3 14 | Fixed where this change caused it. The two older sentences are reported |

The verdict as received:

# Correctness and design review

Reviewed `488afe6b..ebdc5ed9`, the requested merge-base diff. Read-only throughout.

I found **two P1 issues, seven P2 issues and five P3 issues**. The principal concern is that `focus-window` can take the keyboard while someone is typing, despite the documented guarantee.

Paths below are relative to `crates/tervin-app/src/` unless otherwise indicated.

## P1 — Required before acceptance

### 1. The Return exception can mistake a subsequent keystroke for Return

**Introduced** — `ctl/windows.rs:71–89`, `commands.rs:2254–2257`.

The comparison accepts a Return recorded up to 150 ms before the most recent key. That includes ordinary typing immediately after Return.

Concrete sequence:

1. Press Return in window A.
2. Type `a` 100 ms later.
3. An external tool requests `focus-window` for window B another 50 ms later.

`is_typing(0.05, Some(0.15s))` returns `false`. The next characters can land in B.

There is a second problem with the same exception. Every `pty_write` ending in `\r` records a Return, including automated workflow submissions (`ui/src/lib/steprunner.ts:934`) and writes that subsequently fail. The timestamp is global across panes.

**Smallest fix:** Record only a successful, person-originated Return. Correlate it with the actual key event and invalidate the exception on a subsequent key. If that distinction cannot be established reliably, remove the exception. Add tests for both sequences.

### 2. Approval and delayed delivery can bypass the typing refusal

**Introduced** — `ctl/acting.rs:602–609`, `ctl/ask.rs:800–823`, `ctl/windows.rs:129–139`, `crates/tervin-app/tests/external_control.rs:5192–5200`.

`would_interrupt` runs only on immediate allowance. The approval path never calls it. The new test explicitly expects delivery while typing.

Concrete sequence:

1. Configure a rule requiring approval for `focus-window`.
2. Request window B, approve it and resume typing in A while the audit write completes.
3. The approved request raises B regardless of those keystrokes.

Even immediate allowance has a gap between the worker-thread check and the queued main-thread operation.

The plan explicitly exempts approval at line 36. That conflicts with the requested invariant and the public documentation.

**Smallest fix:** Apply the typing check to both delivery paths and check again immediately before moving the native window. If an approval gesture deserves an exception, distinguish that gesture from subsequent typing. Reverse the existing test expectation and cover delayed delivery.

## P2 — Correctness and design

### 3. The native focus path still requests application activation

**Introduced** — `ctl/windows.rs:131–139`, `hotkey.rs:323–339`.

When `in_front()` returns true, the code calls `summon_window`, which calls `set_focus`. In the pinned Tao 0.37.3 implementation, `window_delegate.rs:614–622`, that explicitly calls `activateIgnoringOtherApps(true)`.

Concrete sequence: Tervin passes the active-application check, another application becomes active during the window restoration, and the focus operation requests activation again.

This is a race identified from the implementation. I did not reproduce it on a live Dock.

**Smallest fix:** Use a dedicated window-ordering path that never calls application activation. The pinned implementation of `show` already calls `makeKeyAndOrderFront`. Verify with two Tervin windows and another foreground application, including a minimized target.

### 4. A typing refusal records both allowance and denial

**Introduced for typing refusals, using a pre-existing audit pattern** — `ctl/acting.rs:597–607`, `ctl.rs:2790–2843`, `crates/tervin-app/tests/external_control.rs:5171–5173`.

Request `focus-window` under the default Low-risk policy while typing. The audit receives four rows:

`requested → allowed → requested → denied`

The test examines only the final row. `docs/AGENTS.md:2285` promises two.

**Smallest fix:** Check typing before recording an allowance. For a state change after recording, append an explicit delivery failure without manufacturing another request. Assert the complete audit sequence in the test.

### 5. Settings validation can disclose an invalid stored representation

**Introduced, relying on a pre-existing conversion issue** — `settings_file.rs:623–645,754–765`.

`to_toml` converts JSON null into TOML `false` for every kind. `told` validates the converted representation but returns the original JSON.

Concrete input:

```json
{"cursorBlink":null,"readouts":{"cost":null}}
```

Stored as `appearance`, this produces two incorrect answers:

- `get-setting appearance.cursorBlink` reports `false`.
- `get-setting appearance.readouts` returns `{"cost":null}`, which the file cannot hold.

Neither answer is marked withheld.

**Smallest fix:** Permit the null-to-false conversion exclusively for `Kind::Chords`. Require every other stored representation to pass validation without coercion, including nested switches.

### 6. The read surface includes patterns that can contain literal secrets

**Introduced disclosure, pre-existing storage** — `settings_file.rs:88,775–795,815–818`, `ui/src/lib/settingshistory.ts:47–52`.

The file allowlist includes `hideSecretPatterns`. The history implementation deliberately excludes it because a pattern can contain the value it covers.

Concrete sequence: enter a literal private value as a covering pattern, then call `list-settings`. The complete pattern is returned. `get-setting appearance.hideSecretPatterns` returns it as well.

This satisfies the literal file allowlist, but creates a disclosure risk the repository has already recognized elsewhere.

**Smallest fix:** Keep the setting in `settings.toml`, but withhold its value from both socket answers with an explicit reason. Document the exception. This preserves existing settings behavior.

### 7. Development launch overwrites the selected icon

**Introduced** — `lib.rs:1329,1989`, `dock_icon.rs:102–117`.

Choose Grey, quit and relaunch with `pnpm app`.

The pinned Tauri 2.12.7 source runs application setup at `app.rs:1442–1446`, then installs its development app icon at `app.rs:2731–2746`. Tervin currently draws its chosen icon during setup. Tauri subsequently replaces it.

Returning to Standard also clears the development icon using `nil`, despite the comment at `dock_icon.rs:97–99` recognizing that development has its own icon.

**Smallest fix:** Apply the picture from `RunEvent::Ready`, after Tauri's initialization. Preserve and restore the original development image when returning to Standard.

### 8. Concurrent icon changes can leave the Dock and stored choice different

**Introduced** — `dock_icon.rs:78–93,106–117`, `ui/src/surfaces/settings/app.tsx:30–42,208–212`.

Concrete sequence:

1. Select Light, then Grey quickly.
2. The Light database write finishes, but its async continuation is delayed.
3. Grey is stored and drawn.
4. Light's continuation resumes and draws Light.

The stored choice is Grey. The Dock shows Light. The UI's response ordering cannot prevent the host from applying an older picture.

**Smallest fix:** Serialize picture application with selection changes, or have the main-thread callback apply the latest stored choice. Update `DRAWN` only after successful application. Test reversed completion order.

### 9. External control can remain operational after enabling fails

**Pre-existing** — `ctl.rs:1786–1799`.

Start with External control off. Let socket binding succeed and the subsequent `kv_set(CTL_KEY, "on")` fail, for example because the database cannot accept writes.

The command returns an error, but the listener remains installed. The stored switch can report off while the three new reads remain available.

Concurrent enable and disable operations can also disagree because `drop(slot)` separates listener installation from persistence.

**Smallest fix:** Serialize the complete transition. On persistence failure, stop any listener newly created by that transition. Add a failure-injection test asserting both stored state and socket availability.

## P3 — Contract, tests and documentation

| Finding | Location and provenance | Smallest fix |
|---|---|---|
| **10. `list-settings` silently accepts a supplied value.** The socket request `{"verb":"list-settings","value":20}` succeeds because Serde ignores additional fields on internally tagged unit variants. `get-setting` correctly rejects them. | `ctl.rs:1293–1294`, `docs/AGENTS.md:2311`. **Introduced.** | Give `ListSettings` an empty payload struct with `deny_unknown_fields`. Test the socket response explicitly. |
| **11. `set: false` overstates what is known.** Changing and resetting a binding removes its stored override. A Ghostty-provided font can also be effective without a stored Tervin font. Neither supports the claim that it was never changed and the default is in use. | `settings_file.rs:756`, `cli.rs:752–753`, `docs/AGENTS.md:2309`, `SECURITY.md:915`. **Introduced.** | Describe `set` as stored-value presence. Say that values come from the store and may differ from both the file and effective settings. |
| **12. The icon picker can remain stale after a file reload.** Edit `app_icon` while Settings stays focused. The host updates the Dock, but the row rereads only on mount or focus. | `ui/src/surfaces/settings/app.tsx:43–54,199–211`, `lib.rs:1481–1486`. **Introduced for the icon, inherited from the existing hook.** | Subscribe to successful settings reloads, as `quickterminal.tsx:50` does. |
| **13. Contract and no-write tests claim more coverage than they exercise.** The fixture omits strings for both settings answers and booleans, arrays and objects for `get-setting`. The no-write test checks one database row and sends mostly invalid requests to unrelated verbs. | `crates/tervin-app/tests/external_control.rs:5300–5337,9035–9049`, `tests/fixtures/contract-1.json:205,290`. **Introduced.** | Exercise every returned JSON type, including `app_icon`, and compare all mirrored rows before and after valid settings reads. Narrow the test's claim or expand its coverage. |
| **14. Several documentation claims are stale.** | `docs/EXTENSIBILITY.md:34` still says 39 verbs. `SECURITY.md:913` says nothing is kept despite `RETURNED`. `docs/AGENTS.md:2362` omits the native `list-windows` collision. **Introduced drift.** `ctl/tmux_words.rs:129` claims `list-panes` gives tab membership, and `docs/ARCHITECTURE.md:2755` names notices instead of disclosure in settings history. **Pre-existing.** | Correct the count and descriptions, explicitly describe transient Return tracking, and distinguish Tervin windows from tmux windows. |

## What holds

- `list-windows` projects only window labels and pane IDs from the existing pane rows. No title, directory or command text is returned.
- `focus-window` enters the existing Rules engine as itself with `ControlEffect::Shows`, including the existing access-mode, quick-terminal and approval machinery.
- The settings reads use the file's existing allowlists. The custom editor command is withheld.
- I found no direct settings mutation in the four new handlers.
- `app.icon` is reserved against `settings_set`. The icon implementation embeds images and does not write the signed bundle.
- Contract **1** remains unchanged. I compared the fixtures programmatically and confirmed exactly four added answer entries, with every previous entry intact.
- All three committed alternative icons matched the generator pixel-for-pixel at 512 × 512.

## Verification limits

I inspected the complete diff, relevant merge-base implementations and pinned dependency sources. `git diff --check` was clean. I performed the icon and contract comparisons in memory.

I did not run the Rust or UI suites, launch Tervin, or exercise native focus and Dock behavior because this was a read-only review. The working tree remained clean.

**Verdict: do not accept.** The keyboard protection is a required behavioral guarantee, and the current implementation has multiple paths that violate it.