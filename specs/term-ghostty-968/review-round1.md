# Review, round 1

Reviewed commit `1ab453af`. One round, by the brief. What was done with each finding, then the review as it came.

- Fixed, each with a test: 1 to 12, 14, 16 and 17.
- 1, what stays: a `settings.toml` that Tervin itself filled with every default cannot say which of them were
  chosen, so writing the switch into such a file by hand takes Ghostty's value for the ones at the default.
- 13: the launch waits one second at most. A read that never returns still holds one background thread.
- 15 and 18: said rather than changed. The keys carry a note where Tervin's action differs, and the switch and the
  guide say sixteen colours and scrollback in lines.

---

Reviewed `1ab453af` against the plan, its parent commit, and Ghostty 1.3.1’s source. Static review only. No builds or tests run.

## P1 — Wrong in ordinary use

1. **Explicit Tervin settings can lose to Ghostty.** `ui/src/lib/ghostty.ts:579,653–663`, `ui/src/lib/store.ts:7948–7955`

   Put `ghosttyConfig = true` and `fontSize = 13` under `[appearance]` in `settings.toml`, with `font-size = 18` in Ghostty. Launch Tervin. The result is **18**, despite the explicit Tervin setting. Because the switch already exists, initialization skips recording the chosen fields. The comparison against defaults then treats 13 as unset.

   The same problem affects cursor style, blink, scrollback and palette. Ownership needs to be recorded independently of the value.

2. **A Ghostty shortcut can shadow a chord the person recorded.** `ui/src/lib/ghostty.ts:479–480,517–521`, `ui/src/lib/keymap.ts:1036–1042,1591–1595`

   On a QWERTZ keyboard, record a global Command-palette shortcut producing `mod+y` from `code=KeyY`. Add `keybind = cmd+key_z=clear_screen`. A press producing `key=z, code=KeyY` matches both bindings. The collision check considers them different, but dispatch checks the terminal-scoped Ghostty binding first. The terminal clears instead of opening the palette.

   The discrepancy between physical and character matching **predates this commit**. The new layer relies on that discrepancy being absent to guarantee precedence.

3. **A later sequence leaves its earlier single-key action active.** `ui/src/lib/ghostty.ts:450–453,468–475`, `ui/src/App.tsx:1319–1345`

   ```ini
   keybind = cmd+u=close_surface
   keybind = cmd+u>n=new_tab
   ```

   Ghostty replaces the first action with a sequence prefix. Tervin retains both, reports both as used, and closes the pane on ⌘U before the second key can arrive. The existing dispatcher deliberately resolves single chords first. The new importer must resolve replacement semantics before supplying bindings to it. [Ghostty’s binding implementation](https://github.com/ghostty-org/ghostty/blob/v1.3.1/src/input/Binding.zig#L2167-L2209) explicitly removes the earlier action.

4. **Resetting the font size permanently breaks inheritance.** `ui/src/lib/ghostty.ts:333,592–597`, `ui/src/App.tsx:4395–4403`

   With `font-size = 18` and `keybind = cmd+0=reset_font_size`, increase the size and press ⌘0. Tervin stores **13**, marks the field as its own and stops following Ghostty. Ghostty defines reset as returning to the [original configured size](https://github.com/ghostty-org/ghostty/blob/v1.3.1/src/input/Binding.zig#L348-L349).

   The hard-coded 13 **predates this commit**. Mapping Ghostty’s reset action onto it introduces the incorrect behavior.

## P2 — Reachable correctness failures

5. **Settings history cannot restore inheritance.** `ui/src/lib/settingshistory.ts:106–110,128–133`, `ui/src/surfaces/settings/changes.tsx:94–99`

   Start with Ghostty supplying 18 over Tervin’s default 13. Choose 16 in Tervin, then put the change back from history. History restores 13 and keeps the field owned by Tervin. The previous effective value was 18 and followed Ghostty. Record whether the field was inherited alongside its underlying value, without storing Ghostty’s value.

6. **An existing installation can be mistaken for a first launch.** `crates/tervin-app/src/state.rs:1480–1486`, `ui/src/lib/ghostty.ts:657–665`

   An existing user removes `agents.toml` to regenerate their profiles before upgrading. Their workspace database and settings remain. The next launch classifies them as new and automatically enables Ghostty, including its keys. Conversely, a new installation with a pre-existing `agents.toml` from dotfiles is classified as existing. The profile-file check existed previously for creating the file. Using it to decide automatic adoption is new.

7. **An unrelated appearance change suppresses the promised notice.** `ui/src/lib/ghostty.ts:653–656`, `ui/src/lib/store.ts:1575,7661–7679`

   Launch without a Ghostty config, change line height, then install Ghostty and launch Tervin again. The appearance save has serialized the default `ghosttyConfig: false`. Discovery now skips the config entirely, so the existing user never receives the notice. The undecided state needs to survive unrelated writes.

8. **Rejected bindings can leave an obsolete action active.** `ui/src/lib/ghostty.ts:429–453`

   ```ini
   keybind = cmd+u=new_tab
   keybind = unconsumed:cmd+u=text:hello
   ```

   The second line returns before removing the earlier binding. Tervin still opens a tab on ⌘U. The effective Ghostty binding is one Tervin must decline. Similarly, a `chain=text:...` following a mapped action leaves the first action installed despite the complete binding including text.

9. **Invalid action parameters become working shortcuts.** `crates/tervin-app/src/ghostty_config.rs:353–369`, `ui/src/lib/ghostty.ts:345–358`

   `keybind = cmd+u=close_surface:typo` becomes `close_surface` because Rust strips the unexpected parameter. Tervin installs a pane-closing shortcut that [Ghostty rejects](https://github.com/ghostty-org/ghostty/blob/v1.3.1/src/input/Binding.zig#L1134-L1139). `increase_font_size:bad` is likewise accepted as a one-step increase. Validate the action before discarding its parameter.

10. **Theme files silently lose supported settings.** `crates/tervin-app/src/ghostty_config.rs:448–472`, `ui/src/lib/ghostty.ts:279–303`

    With `theme = Mine`, put `font-size = 17` and `cursor-style = bar` in `themes/Mine`. Ghostty applies both. Tervin discards both, constructs a palette from defaults and reports the theme as used. Neither discarded line appears in Settings. [Ghostty treats themes as configuration files](https://github.com/ghostty-org/ghostty/blob/v1.3.1/src/config/Config.zig#L538-L551), with the main config taking precedence.

11. **Several unused lines disappear without a reason.** `crates/tervin-app/src/ghostty_config.rs:199–207`, `ui/src/lib/ghostty.ts:204–205,255–260,302`, `ui/src/surfaces/settings/ghostty.tsx:74–103`

    Two independent examples:

    - `config-file = extra` followed by `config-file =` removes the pending include without marking the original line as cleared.
    - With a Tervin font override, `font-family = Fira Code` followed by `font-family = Symbols` leaves both unused. Settings explains only the first. Multiple palette entries suffer the same loss of provenance.

    Keep all contributing lines for each field until precedence has been resolved.

12. **The advertised reader limits do not cover the whole operation.** `crates/tervin-app/src/ghostty_config.rs:154–158,191–196,418–421,457–462`, `SECURITY.md:1286–1291`

    A configuration consisting of 32 files and a light/dark theme pair can read **34 files**. Each theme also receives its own 2,000-line allowance, and excess theme lines are silently truncated. The documented combined limits are 32 files and 2,000 settings. Pass one remaining budget through configuration and theme loading.

13. **An unavailable filesystem can hold up the first pane indefinitely.** `crates/tervin-app/src/ghostty_config.rs:158,219–226`, `ui/src/lib/ghostty.ts:654`, `ui/src/lib/store.ts:7987`, `ui/src/App.tsx:624–645`

    An include on an unresponsive mounted network volume can stall path resolution or reading. The blocking worker keeps the UI thread free, but startup awaits the command before creating panes. This also happens during discovery for an existing user who has never opted in. Separate presence detection from full loading and put a deadline on startup’s wait.

14. **Switching off leaves Ghostty palettes registered.** `ui/src/lib/ghostty.ts:620–630`, `ui/src/design/themes.ts:838–846`, `ui/src/lib/store.ts:1531–1532`

    Give a terminal profile `theme_id = "ghostty:dark"`, enable Ghostty and then disable it. The profile continues resolving the imported palette until restart because the off branch clears `read` without clearing the registry. The switch therefore fails to restore the previous palette resolution.

15. **Some mapped tab actions have different semantics.** `ui/src/lib/ghostty.ts:314–315,350`, `ui/src/App.tsx:3956–3962,3981–3990`

    With three tabs, `goto_tab:9` should select the last tab. Tervin reports that tab 9 does not exist. Likewise, `move_tab:1` on the last tab should wrap to the first position, but Tervin does nothing. Both dispatcher behaviors **predate this commit**. The new mappings present them as equivalent to [Ghostty’s actions](https://github.com/ghostty-org/ghostty/blob/v1.3.1/src/input/Binding.zig#L504-L520).

16. **The shortcut reference omits imported bindings.** `ui/src/lib/ghostty.ts:511,537`, `ui/src/components/KeyReference.tsx:111–112,133–169`, `docs/USER-GUIDE.md:17–21`

    Add `keybind = cmd+k=new_tab`. The shortcut works, but ⌘/ lists the palette as unbound and does not list ⌘K for New tab. The reference enumerates defaults and stored custom bindings, excluding Ghostty’s generated rows. Its existing enumeration now contradicts the guide’s promise to show every binding in force.

## P3 — Minor discrepancies

17. **A UTF-8 BOM loses the first setting.** `crates/tervin-app/src/ghostty_config.rs:238–247`. A BOM followed by `font-size = 18` produces an unknown option. [Ghostty explicitly skips the BOM](https://github.com/ghostty-org/ghostty/blob/v1.3.1/src/config/Config.zig#L3695-L3708).

18. **The interface overstates scrollback and theme support.** `ui/src/lib/ghostty.ts:120–124`, `ui/src/design/themes.ts:915–930`, `ui/src/lib/strings.ts:2501–2502`. Ghostty 1.3.1’s [scrollback setting counts bytes](https://github.com/ghostty-org/ghostty/blob/v1.3.1/src/config/Config.zig#L1296-L1315), which this importer declines. The renderer also uses only the sixteen ANSI colours from a palette. That rendering limitation **predates this commit**. The switch and guide should describe those limits explicitly.

The separation between underlying and effective appearance is a sound starting point. The main design gap is that ownership, provenance and effective bindings are reconstructed independently in several places. I would address those before merging.

CHANGES
