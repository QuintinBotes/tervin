# Review of the built diff, one round

By Codex (`gpt-6.3-astra`, read-only), a design and correctness review of the working tree against
`batch-122` on 2026-12-27. What was done with each finding is first; the verdict follows as it was given.
There was no second round, so the fixes below were not reviewed.

| Finding | What was done |
|---|---|
| P1 removal can delete a person's own files | Fixed. Only a folder an install recorded is removed or replaced; a file or a link is not listed. `what_tervin_did_not_install_is_never_deleted_or_replaced`. |
| P2 an open workflow or command outlives its consent | Fixed. Run reads an extension's workflow again and compares the digest; the host refuses to fill a command that is not offered now. `an_extensions_workflow_that_changed_since_it_was_listed_runs_nothing`, `a_saved_command_listed_before_a_change_is_not_filled_after_it`. |
| P2 unknown keys in commands and workflows | Fixed for extensions; a project's files keep their reading. `a_key_tervin_would_ignore_refuses_the_file_and_is_named`. |
| P2 a stale sheet replaces another window's install | Fixed. The install is told whether the sheet said it replaces one. `a_sheet_that_did_not_say_it_replaces_one_does_not`. It does not tell two installed versions apart. |
| P2 a palette can be picked from an extension out of use | Fixed. Appearance, terminal profiles and the command palette read the extensions again when they open. `opening_appearance_drops_a_palette_whose_extension_changed_since_the_launch`. A change while the page is open is seen at the next open. |
| P2 a personal palette can have an extension's id | Fixed by refusing the stored palette, with a sentence. Only a hand-edited store can hold one. Same test as above. |
| P2 the saved-command preview ignores spaces in a hole | Fixed; it predates this change. `the_preview_fills_a_hole_written_with_spaces_as_the_host_does`. |
| P2 link refusal is incomplete | Not changed in code. A folder picked through a link is read where it leads and the sheet names that place, and a hard link is a file whose bytes are hashed and copied like any other. SECURITY.md now says exactly this. |
| P3 the palette row can hide the id | The id is now first in the hint. |
| P3 three statements | The removal sentence, the empty list and SECURITY.md were corrected. `a_listing_that_failed_is_not_said_to_be_empty`. |

## The verdict

**I found one P1 and seven P2 issues.** The most serious is that removal can delete a file Tervin never installed.

The digest construction and copying from hashed bytes are sound on the normal installation path. The main gaps are ownership of installed files, continued use after consent becomes stale, and validation of contributed data.

## Findings

### P1 — Removal can delete a person's own files

`crates/tervin-app/src/extensions.rs:136–150, 305–320, 336–345`

Put an ordinary personal file named `notes.txt` in Tervin's extensions directory. Open Extensions and press Remove on its row.

`ids()` accepts any directory entry whose name satisfies `is_id()`. `notes.txt` qualifies. It appears as an unusable extension, and Remove deletes the file despite Tervin never having installed it. Installing a pack with that ID can replace it too.

**Expected:** Establish that the target belongs to an installation before removing or replacing it. An ID-shaped filename alone is insufficient evidence of ownership.

### P2 — An open workflow or saved command survives withdrawal of consent

`ui/src/components/Workflows.tsx:223–242`  
`ui/src/components/SavedCommands.tsx:86–96`  
`crates/tervin-app/src/commands.rs:12517–12529`

1. Install an extension containing a workflow with `command: echo hello` and a `LICENSE` file.
2. Open the workflow's final review screen.
3. Change one byte of the installed `LICENSE`, or remove the extension in another window.
4. Press Run.

The cached plan goes straight to `startStepRun`. The plan carries a digest, but Run never checks it. An already-open saved-command picker similarly renders its cached template without checking the installation.

The workflow still goes through Rules, and these are the previously reviewed bytes. Nevertheless, the extension remains usable after it should have gone out of use.

**Expected:** Revalidate the installation and reviewed digest before starting the workflow or filling the pane. Refuse a stale selection and request a fresh review.

### P2 — Unknown keys in contributed commands and workflows are accepted

`crates/block-engine/src/extension.rs:378–399`  
`crates/block-engine/src/workspace_dir.rs:422–431, 1310–1328`

Use a valid manifest and this `commands.toml`.

```toml
[[command]]
name = "Build"
command = "cargo build"
working_directory = "backend"
```

The extension installs, and `working_directory` is silently ignored. A workflow with an additional `environment:` key likewise installs because `workflow::parse` reports unrecognised keys and the extension reader accepts the result.

**Expected:** Refuse the extension and identify the unknown key. Preserve the existing project's more permissive parsing behavior separately.

### P2 — A stale installation sheet can replace another window's installation

`crates/tervin-app/src/extensions.rs:214–225, 251–288, 306–320`

1. In window A, inspect version `1.0.0` of `dev.tools` when no copy exists.
2. In window B, install version `2.0.0` of the same ID.
3. Return to A and press Install.

A's sheet never warned that it would replace an existing installation. Its source digest still matches, so installation proceeds and deletes B's copy.

**Expected:** Bind the installation decision to the destination state observed during inspection. If that state changed, show a fresh replacement decision.

### P2 — A newly selected palette can come from an extension already out of use

`ui/src/lib/store.ts:7679–7689, 7814–7828`  
`ui/src/surfaces/settings/appearance.tsx:98–102, 138`  
`ui/src/components/CommandPalette.tsx:1528–1539`

Install a palette and workflow, leave the palette unselected, then change the installed `LICENSE`. Open Appearance directly and select the palette.

Appearance uses the cached registry. The invalidated palette can be newly applied, and the command palette continues offering the workflow. Opening Workflows will independently detect the change, leaving the surfaces inconsistent.

**Expected:** Refresh eligibility before offering or applying contributions. The documented allowance for an already-drawn palette does not cover selecting it anew.

### P2 — An extension palette can collide with an existing personal palette

`ui/src/design/themes.ts:752–785, 802–815, 858–860`  
`ui/src/lib/store.ts:7684–7688`

Load a previously stored custom palette named `Local` with ID `extension:dev.pack/dusk`. Install `dev.pack` containing a palette with ID `dusk`.

I reproduced this with the actual registry functions in memory. Both palettes were accepted and offered. Selecting the extension's palette resolved to `Local`. Removing the extension can also reset the person's selected personal palette.

The editor restricts newly authored IDs, but the existing stored-palette reader accepts this ID.

**Expected:** Preserve existing personal palettes and ensure extension handles cannot collide with them.

### P2 — The saved-command preview can disagree with the text typed

`ui/src/components/SavedCommands.tsx:284–287, 327–330, 443–446`  
`crates/block-engine/src/saved.rs:93–100, 144–147`

Install a saved command with `command = "echo {{ env }}"` and fill `env` with `staging`.

The preview says `echo {{ env }}`. The Rust renderer trims the parameter name and produces `echo staging`.

I reproduced the preview discrepancy in memory. This is an existing picker defect newly exposed to extension contributions.

**Expected:** Derive the preview from the same rendering semantics used for the pane write.

### P2 — Link refusal is incomplete

`crates/tervin-app/src/extensions.rs:214–218`  
`crates/block-engine/src/extension.rs:313–336`  
`crates/block-engine/src/workspace_dir.rs:1178–1186`

Select a symbolic link to an otherwise valid extension folder. Inspection resolves it before the parser's link refusal can apply. Separately, a regular file hard-linked into a pack is accepted because neither file-type check examines the link count.

The parser test for a linked root calls `read()` directly, so it misses the actual inspection behavior.

**Expected:** Enforce the stated link policy at the installation boundary, including the selected folder and multiply linked files, or explicitly narrow the documented guarantee.

### P3 — The command palette can hide the extension's identity

`ui/src/components/CommandPalette.tsx:1535–1538, 2050, 2079–2086`

Install two extensions with identical workflow names and long IDs differing near their ends. Search for the workflow.

The source is placed after the command count in a 200px, single-line, ellipsised hint. Both rows can look identical.

**Expected:** Keep the distinguishing extension identity readable wherever the workflow is offered.

### P3 — Several statements exceed the evidence

- `ui/src/lib/strings.ts:632` says the original folder is unchanged. Install an extension, edit its source folder yourself, then remove it. Tervin never checked the original again. It can say it deleted its installed copy.
- `ui/src/surfaces/settings/extensions.tsx:124–127, 162` says no extensions are installed while the initial listing is pending, and can continue saying that when the listing fails. Distinguish loading, failure and a confirmed empty listing.
- `SECURITY.md:1138` promises refusal of characters that hide text. A saved command containing U+200B passes `plain()` at `extension.rs:432–435`. The UI deliberately displays that character by name. Document what is actually refused and what is displayed explicitly.

## Assessment against the seven requirements

| Requirement | Assessment |
|---|---|
| 1. Personal installation, independent of projects | Holds on the normal path. No new project discovery or installation route found. |
| 2. Complete digest, exact copy, changed-byte invalidation | Partial. Hashing and copying hold. Cached contributions and replacement decisions can become stale. |
| 3. Refuse links, special files, escaping paths and unknown keys | Partial. Manifest restrictions, special-file checks and descendant symlink refusal hold. Link and contributed-key gaps remain. |
| 4. Read-only parser and build scan | Holds within the repository's existing scan model. The scan is a spelling-based safeguard, as the architecture documents. |
| 5. Attribution, consent and Rules | Partial. Workflows use the existing Rules runner. Saved commands retain the no-Return path. Attribution and stale-selection issues remain. |
| 6. Remove only the installed copy | Fails. Filename matching does not establish ownership. |
| 7. Claim only what was observed | Fails in the cases above. |

**Regression review.** The personal palette collision is a compatibility regression. I found no separate regression in ordinary project workflow consent, project command parsing, workflow export or the existing Rules dispatch route.

**Verification.** Reviewed the working-tree changes against `batch-122`, including the added files, plan, spec and relevant architecture. Both TypeScript checks, ESLint and `git diff --check` passed. I also checked the new parser against the scan's forbidden spellings. I did not run Cargo, Vitest or the live application because this review was read-only. No files were changed.

Verdict: fix first
