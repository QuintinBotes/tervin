# Review, round 1 (the only one)

One Codex review of the built diff of #990 and #995. What was done about each finding is first, and the
review as it was given is below.

| Finding | Done |
| --- | --- |
| 1. The commands take any path from the web view | Fixed. The host opens the dialog, and none of the commands takes a path. |
| 2. A damaged replacement destroys the working copy | Fixed. The page draws it before it is stored. `a_file_that_is_no_picture_is_refused_and_the_picture_in_use_stays`, `a_picture_this_window_cannot_draw_is_not_kept_and_the_one_in_use_stays` |
| 3. A removed picture stays in another window | **Narrowed.** A removal or replacement is told to every other window. A copy deleted behind Tervin's back is seen when a window opens, at the switch, or at the next change; there is no watch on the file, and DESIGN.md says so. |
| 4. A read under way brings a removed picture back | Fixed. `a_read_that_ends_after_the_picture_was_removed_does_not_bring_it_back` |
| 5. A pipe in the copy's place waits for ever | Fixed. `a_copy_that_is_gone_or_was_swapped_says_so` |
| 6. The chooser goes by the file's name | Fixed. The dialog has no filter; the bytes decide. |
| 7. Contrast fails while the ground fades between themes | Fixed. No fade over a picture. `the_ground_does_not_fade_between_themes_under_a_picture` |
| 8. WebGL draws plain patches behind italic and faint text | **Not fixed, written down.** It is the pinned addon's, and the text has its full contrast. Seen in WebKit. DESIGN.md and PERFORMANCE.md corrected. |
| 9. Settings gives one palette's limit | Fixed in words: the limit names its palette and says a pane with another has its own. The panes are not listed. |
| 10. The quick terminal's controls go stale | Fixed. `shows_what_is_stored_after_the_file_is_saved_and_after_a_choice_that_could_not_be` |
| 11. Ten rows left out the header and padding | Fixed. Both are in the least size. |
| P3, a picture with nothing to see | Fixed, in `a_pixel_that_does_not_show_is_not_measured_and_no_theme_is_no_picture`. |
| P3, the changelog, ARCHITECTURE.md, the bare `blur` class | Fixed. |

## The review

## Findings

### P1

1. **The image commands widen the web view’s access to local files.** `crates/tervin-app/src/commands.rs:18995–19014`

   The host accepts a caller-supplied path without establishing that the person selected it. The setter and reader together expose the contents of qualifying local images.

   **Reproduction:** In an IPC integration test, provide a valid local PNG fixture without selecting it in the dialog. Call `terminal_image_set` with its path, then `terminal_image_read`. The latter returns the fixture’s bytes.

   The host should own the selection or verify a grant issued for that selection. The claims in `SECURITY.md:1372–1375`, `docs/ARCHITECTURE.md:4564–4568` and `capability_surface.rs:93–100` overstate the boundary.

2. **A damaged replacement destroys the previous working copy.** `crates/tervin-app/src/terminal_image.rs:32–35,84–92`

   Header recognition succeeds before the picture is known to be decodable. The subsequent write replaces the existing copy.

   **Reproduction:** Choose a working picture, delete its original as the changelog permits, then choose a PNG truncated immediately after its width and height. The 24-byte PNG fixture at lines 121–125 is sufficient. Rust accepts it, replaces the working copy, and WebKit subsequently rejects it. The previous picture is lost.

   Validate the replacement through decoding before committing it. The existing Rust success test actually demonstrates this defect.

### P2

3. **Deleting the picture does not reliably stop it being displayed.** `ui/src/lib/terminalimage.ts:42–61`

   **Reproduction:** Enable a picture, open the quick terminal, hide it, remove the copy in the workspace, then summon the quick terminal again. Its independent store retains the old picture. A ready picture also survives external deletion without revalidation.

   The shortcut acknowledged at line 46 contradicts the missing-picture requirement and `docs/DESIGN.md:178–179`. Invalidate the picture across windows and revalidate the stored copy when appropriate.

4. **An outstanding read can repopulate the cache after removal.** `ui/src/lib/terminalimage.ts:42–52`

   **Reproduction:** Start loading a picture, remove it before decoding finishes, then let the previous load complete. `forgetTerminalPicture()` never advances `latest`, so the old result becomes ready again. Restoring the enabled setting through settings history can then display the deleted picture.

   I reproduced the `loading → none → ready` sequence with a delayed read. Forgetting the picture needs to invalidate outstanding loads.

5. **A replaced copy can leave Settings waiting indefinitely.** `crates/tervin-app/src/terminal_image.rs:49–54`

   **Reproduction:** With the feature enabled, replace the stored `terminal-image` with a named pipe that has no writer, then launch Tervin. Opening it blocks before `read_checked` runs. Settings receives neither a picture nor an explanation.

   The source path receives a regular-file check, but the stored copy does not. Use a nonblocking open where applicable and verify the opened file is regular.

6. **The native chooser makes the filename decisive for some valid pictures.** `ui/src/surfaces/settings/terminalimage.tsx:34–39`

   **Reproduction:** Rename a valid PNG to `hills.txt` and open Choose a picture. The macOS chooser restricts selection to the three listed extensions. The Rust test accepting `a.txt` cannot establish that the person can choose it.

   Allow unrestricted file selection and retain content validation in the host.

7. **The contrast guarantee fails during theme transitions.** `ui/src/components/TerminalPane.tsx:6625–6629,6801` and `ui/src/design/tervin/terminal.css:152–154`

   **Reproduction:** Enable a black picture at 10%, leave the terminal visible with reduced motion disabled, and change the system appearance while following it. The underlying terminal background transitions for 160ms while xterm changes its ink immediately.

   An intermediate composite of approximately `#727477` gives the dark theme’s foreground 3.67:1 and the light theme’s foreground 3.39:1. Both fail 4.5:1. The strength calculation checks only the destination theme. Disable the ground transition while drawing the picture or change the ground and ink together.

8. **WebGL paints opaque patches behind default-background italic and faint text.** `ui/src/lib/terminalimage.ts:155–160` and `docs/PERFORMANCE.md:2451`

   **Reproduction:** Enable a patterned picture, select WebGL and run `printf '\033[3mitalic\033[0m \033[2mfaint\033[0m\n'`.

   The pinned WebGL addon stores these attributes in the background word. `RectangleRenderer.ts:224–239,335–348` treats the nonzero word as needing a rectangle and assigns it full opacity. I verified the generated rectangle data using real xterm cells. The claim that every cell without its own background shows the picture is too broad.

9. **Settings reports the wrong picture limit for profile-specific palettes.** `ui/src/surfaces/settings/terminalimage.tsx:24–30`

   **Reproduction:** Use the light terminal with Tervin Dark as the workspace palette, open a pane whose profile specifies Tervin Light, and choose a black-and-white picture. Settings offers 11%, while the pane computes a limit of zero and draws nothing.

   The pane correctly applies its own limit. Settings should explain which palette its displayed limit describes and identify affected panes.

10. **Quick-terminal controls become stale after a configuration reload.** `ui/src/surfaces/settings/quickterminal.tsx:45–54`

    **Reproduction:** Leave Settings → Keyboard open, change `[quick_terminal]` from `edge = "top"` to `edge = "left"` in `settings.toml`, save, and summon the terminal. The host opens it on the left while Settings continues to show Top and describes its size as height.

    Refresh the controls on successful configuration reload. Also restore the persisted value after a failed save, since the current error handler leaves the unsuccessful choice displayed.

11. **The documented minimum grid size excludes the space occupied by the interface.** `crates/tervin-app/src/quick.rs:160–166` and `docs/ARCHITECTURE.md:4585–4586`

    **Reproduction:** On the test’s 875-point usable laptop screen, choose 20% height with the default font. The minimum gives a 182-point window. The 34-point pane header and 30 points of vertical padding leave 118 points for the grid, approximately six rows. The forty-column calculation similarly omits padding and the scrollbar.

    Include the surrounding elements in the minimum or describe the minimum accurately as an outer-window dimension.

### P3

- **Fully transparent pictures unnecessarily enable transparency.** `ui/src/lib/terminalimage.ts:93–104,155–159`. With every alpha byte zero, the extrema remain inverted. The default dark palette still returns a 14% limit despite there being no visible pixels.
- **The changelog reverses the light-theme behaviour.** `CHANGELOG.md:26–27`. Bright pictures can be stronger than dark pictures on the light terminal. The default palette permits 35% for white and 11% for black.
- **The architecture document makes unconditional claims about configurable behaviour.** `docs/ARCHITECTURE.md:4576–4577`. Losing focus now hides the window conditionally. The settings-history description at line 2619 also needs to distinguish the three tracked rows from the additional quick-terminal preferences.
- **The blur test misses valid Tailwind syntax.** `ui/src/design/tailwind-usage.test.ts:252–255`. The expression misses the bare `blur` utility, so it cannot fully enforce the claim in `docs/DESIGN.md:164`.

## Verification

- Lint, type checking and all 28 focused tests passed.
- The full UI run produced 7,470 passes, 124 failures and 33 skips. Observed failures included sandbox restrictions and a timezone assertion. I could not establish a clean full-suite result.
- Cargo could not acquire its build lock in the read-only sandbox. The approval request for write access failed.
- I verified the documented default contrast limits and checked the pinned macOS monitor-coordinate implementation. I found no additional placement arithmetic defect. I did not exercise a live mixed-display window or independently reproduce the WebKit performance measurements.

REVISE
