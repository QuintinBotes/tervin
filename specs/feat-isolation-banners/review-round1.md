# Review round 1 (Codex, read-only, gpt-6.2-astra, 2026-12-13): NO-GO

The configured model gpt-6.3-astra is refused for this account, so the run named gpt-6.2-astra.

## Verdict as returned

## P1

1. **A restored local pane can claim an SSH profile. Introduced by #151.** A saved pane with `program: "zsh"`, `sshProfile: "Production"`, and no `remote` flag produces a banner saying it was launched from `Production`. Restore accepts any nonempty profile string. A successful attach checks only that the session is alive. A fresh local spawn also retains the string because `markPaneLocal` returns early when `remote` is absent. A local program running as the user can write the saved workspace. The supervisor should own the profile associated with a backend session ID. If it cannot attest to the profile on attach, omit it. [Snapshot parser](ui/src/lib/session.ts:444) · [Attach](ui/src/components/TerminalPane.tsx:4214) · [Local-spawn cleanup](ui/src/lib/store.ts:6786)

2. **Build image puts the project path into shell syntax. Introduced by #103.** The slug is restricted to ASCII letters, digits and hyphens, and the digest comes from the host’s SHA-256 calculation. The extra argument is the problem. The implementation substitutes an absolute path for the specified `.tervin` and quotes it using POSIX rules regardless of the receiving shell. For `/repos/O'Brien` in a PowerShell pane, the generated line has an unmatched quote. Other path text can consequently be parsed as shell syntax. Tervin’s held-command path already recognizes this cross-shell limitation. A project-root shell with the literal `.tervin` argument would remove the interpolation. [Build line](ui/src/surfaces/settings/useSettings.ts:847) · [Quoting helper](ui/src/lib/filedrop.ts:110) · [Existing cross-shell check](ui/src/lib/session.ts:597)

3. **An extra mount can give the container writable repository Git metadata. The mount behavior predates #103. Its Settings assurance is new.** For a repository at `/repos/shop`, a saved read-write mount of `/repos/shop/.git` at the same guest path passes the mount checks. The linked worktree can then reach its Git metadata, even as Settings says the repository’s Git directory is excluded. Enforce the decision against the canonical Git directory and common directory, including mounts of their ancestors. [Plan construction](crates/tervin-app/src/work.rs:4436) · [Settings assurance](ui/src/surfaces/settings/useSettings.ts:789)

## P2

- **Build image can send input to the wrong program or submit pending input. Introduced for Build image by #103. The raw PTY behavior predates it.** Start `ssh buildbox` from an ordinary local shell, leave its remote prompt focused, and press Build image. `pane.remote` still describes the original local launch, so the remote prompt receives the local project path. Separately, with `pwd` pending in zsh and `d` bound to `accept-line`, the first character of `docker` submits `pwd`. The writer does reject CR, LF and other controls. That establishes the byte guarantee, but raw typing into an arbitrary foreground program cannot guarantee a reviewable draft. [Build target selection](ui/src/surfaces/settings/isolation.tsx:146) · [PTY write contract](ui/src/components/TerminalPane.tsx:1620)

- **A failed place update leaves a stale numbered banner. Introduced by #151.** Move a pane from tab 2 to tab 1 and let that `pane_places` invocation fail. The UI discards the error, and an unchanged layout never triggers a retry. The next banner still says tab 2. A close that renumbers surviving panes has the same failure mode. [Publishing effect](ui/src/App.tsx:1256) · [Host lookup](crates/tervin-app/src/commands.rs:1212)

- **A user-saved layout loses genuine SSH provenance. Introduced by #151.** Save a layout containing the `Production` SSH connection and reopen it. The snapshot contains `sshProfile`, but `paneFromSaved` copies only `remote`. The resulting SSH pane’s banner omits `Production`. The committed-layout reader correctly drops the field at its own trust boundary. [Snapshot writer](ui/src/lib/session.ts:373) · [Saved-layout opener](ui/src/lib/store.ts:4766) · [Committed-layout filter](ui/src/lib/layouts.ts:360)

- **Settings can display a file outside `.tervin` as the Dockerfile. The path race predates #103. Returning the file’s text is new.** If the admitted Dockerfile is replaced by a link to a sibling `notes.txt` before the open, the reader follows the replacement and Settings displays the notes. Text and digest still agree with each other. The missing check concerns which file was opened. Use a directory-anchored open, as the committed-layout reader does. [Dockerfile open](crates/block-engine/src/workspace_dir.rs:1208) · [Anchored layout read](crates/block-engine/src/workspace_dir.rs:780)

- **Different Dockerfile bytes can have identical review text. Introduced by #103.** A literal `<U+200B>` in an `ENV` value and an actual zero-width space both render as `<U+200B>`. The digests differ and Save checks the digest correctly, but the person reviewing the value cannot distinguish the two from the preview. Render generated escapes distinctly from literal text. [Preview conversion](ui/src/surfaces/settings/useSettings.ts:825)

- **A failed label inspection is reported as “Not labelled.” Introduced by #103.** Take a correctly labelled, pinned image and let the label inspection time out. The probe returns `None`, and the row makes a negative claim about that image. The positive “Labelled” branch correctly requires both the pinned image ID and the exact consented digest. Preserve an “unable to check” result for inspection failures. [Label inspection](crates/agent-runtime/src/isolation.rs:901) · [Image row](ui/src/surfaces/settings/useSettings.ts:774)

- **A quick-terminal banner promises a click destination it cannot reach. Predates #151.** Its generic “From a pane” is accurate. Clicking the banner summons the main window, whose focus handler cannot find the quick terminal’s backend ID. The quick terminal has its own window and does not mount that handler. [Click dispatch](crates/tervin-app/src/lib.rs:143) · [Main-window lookup](ui/src/App.tsx:904)

## P3

- **The example-Dockerfile test can pass on a broken example. Introduced by #103.** Once Docker and the base image are available, a build failure still returns early from the test. An invalid instruction in the shipped example therefore produces a passing test. Fail on build errors after prerequisites have been established. [Example test](crates/agent-runtime/tests/isolation_container.rs:166)
- **The security documentation still says banners omit the tab and SSH profile. Introduced by #151.** [SECURITY.md](SECURITY.md:105)

I found no direct route from an OSC title, OSC 7 directory, or notification body into `panePlaces`. Normal spawn, successful attach and reconnect use backend IDs, and the numbering follows the same tree walk as the pane header. On the consent path, the host hashes the bytes it decodes for display and rejects a different digest at Save. Lint and typecheck passed. Vitest and Cargo could not start their suites in the read-only workspace because they needed temporary files and a build lock.

NO-GO
## What was done with each finding

- P1-1 restored pane claims an SSH profile (introduced): fixed. The session file neither writes nor reads `sshProfile`; a pane taken back says nothing of a host. Test `never stores or takes back an ssh profile, which a banner names as Tervin's word` (session.test.ts).
- P1-2 build line quoting across shells (introduced): fixed. No line is typed for a project path holding `'`, `\` or U+2018 to U+201B; Settings says why. Test `build_image_types_nothing_for_a_path_a_shell_would_quote_differently`.
- P1-3 an extra mount can hold `.git` (mount behaviour pre-existing; Settings claim introduced): the claim is fixed: "the repository's git directory included" is said only when no extra mount exists. Test `the_mounts_row_says_the_git_directory_is_not_mounted_only_when_no_extra_mount_could_hold_it`. The plan's acceptance of such a mount is pre-existing and left for the coordinator.
- P2 Build image into an `ssh` started from a local shell, or pending input submitted: read as the behaviour the brief asks for. "Build image" fills the focused pane and presses nothing; the line is visible before anything runs, and the raw PTY write predates this change. Not changed.
- P2 failed `pane_places` leaves a stale place: not changed. `pane_places` is infallible on the host; only a malformed list (a window bug a retry repeats) or a closing window fails it. No input reaches it.
- P2 saved layout loses SSH provenance: consequence of P1-1's fix and intended; omission is FR-005's "nothing".
- P2 Dockerfile swapped for a link before open (race pre-existing; text display introduced): fixed. The file is opened from the held root with no link followed, as a layout is. Test `a_dockerfile_that_is_a_link_is_never_followed_even_to_a_file_inside_the_directory`.
- P2 literal `<U+200B>` reads as an escape (introduced): fixed. A literal `<U+` is written out as `<U+003C>U+`. Test `a_literal_escape_in_the_file_reads_differently_from_a_character_written_out`.
- P2 failed label inspection says "Not labelled" (introduced): fixed. No label read, or a probe of another image, reads "Could not read whether it is labelled". Test `the_image_row_says_labelled_only_when_the_label_equals_the_consented_digest` (updated).
- P2 quick-terminal banner click (pre-existing): not changed.
- P3 example test returns early on a failed build: fixed; the build now fails the test once docker and the base image are present.
- P3 SECURITY.md said banners name neither tab nor profile: fixed.
