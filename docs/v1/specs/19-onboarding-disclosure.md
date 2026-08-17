# Spec 19 — Onboarding & disclosure levels

Designed in full in the mockup. **Not built at all.**

## Context

`spec_file.md`'s first acceptance criterion is *"A developer can open a project and begin
real shell work within seconds."* There is currently no first-run experience whatsoever —
the app opens to a terminal with no shell integration explanation, no project chosen, and
no indication that anything else exists.

The mockup designs a three-step flow and a disclosure-level system that `DESIGN.md` also
references (*"In Guided mode add exactly one plain-English sentence under a command: no
jargon, no second sentence."*) and which the code does not have.

## The designed flow, verbatim from the mockup

**Step 1 — "Where do you work today?"**
*"Tervin brings your setup across. This takes about a minute."*
Sources: the Claude desktop app, VS Code, a terminal (iTerm2/Terminal.app).

**Step 2 — "Here is what Tervin found"**
*"Nothing has been changed yet. Uncheck anything you would rather keep separate."*

Per source, the mockup's actual copy:
- *desktop:* the Claude account already signed in ("No API key, no billing setup"); two
  Claude installs found and **kept apart**; six project folders added as workspaces;
  *"Nothing is uploaded — Tervin reads these folders on your Mac. Files only leave when
  you ask Claude to work on them."*
- *vscode:* theme, font, size and tab width copied; ⌘P becomes the palette, ⌘⇧P stays the
  profile switcher, ⌃\` opens a terminal; recent folders added with their git branches;
  *"Open in editor" hands files back to VS Code.*
- *terminal:* shell and prompt detected (zsh 5.9, Oh My Zsh, powerlevel10k, *"rendered
  exactly as it is today"*); SSH hosts from `~/.ssh/config`; tmux and zellij attachable;
  iTerm2 and Terminal.app keybindings mapped.

Plus a setup checklist: shell integration installed, project indexed, agents found on this
machine each with its permission tier.

**Step 3 — "How much do you want to see?"**
*"You can change this later in Settings — it only affects how much Tervin explains."*
Guided · Standard · Expert.

Closing line: **"Nothing leaves this machine until you run an agent."** — not printed; see
19.5 for what replaced it and why.

## Slices

### 19.1 — The three-step flow
Build it. Skippable at any point, re-runnable from Settings, and never blocking — a user
who hits Escape lands in a working terminal.

*Exit:* first launch shows step 1; Escape at any step leaves a usable app; Settings can
re-run it.

> **Superseded on form by spec 21.7, and only on form.** The three-step wizard shipped
> and was replaced by **one 620px dialog carrying four rows and a derived `n of 4 done`**:
> a sequence implied an order these steps do not have — installing the shell hook and
> choosing a project do not block each other — and it forced somebody who wanted one of
> the four through all of them. 19.2, 19.3 and 19.5 are untouched; what they detect,
> apply and print is drawn in the rows. The exit criterion reads *first launch shows one
> dialog of four rows; Escape at any row leaves a usable app; Settings and the command
> palette can re-run it* — plus one it did not have: **onboarding may not be drawn while
> a permission request is waiting**, because this is the highest overlay in the product.

### 19.2 — Import: detection
Detect what is actually there rather than claiming it. Claude installs (`profile.rs`
already discovers these and keeps accounts apart), VS Code settings, iTerm2 and
Terminal.app preferences, shell and prompt, `~/.ssh/config` hosts, tmux and zellij
sessions, agents on the machine.

**Import the existing ANSI palette, not just the font.** Tervin ships fifteen palettes and
reads none of the user's, so someone arriving with a tuned terminal has to find the
nearest match by eye and will not find it. The 16 colours are readable from iTerm2's
`com.googlecode.iterm2.plist`, Terminal.app's `com.apple.Terminal.plist`, and Ghostty's
and Alacritty's config files.

This matters more than it sounds, and `themes.ts:10-14` says why: prompt frameworks —
oh-my-zsh, powerlevel10k, starship, spaceship — draw themselves out of the ANSI palette,
so the palette *is* the user's prompt. A kphoen prompt is `$fg[red]`, `$fg[magenta]`,
`$fg[blue]` and `$fg[green]`; get the palette wrong and their prompt is wrong, however
good the chrome looks.

Import it as a `TerminalPalette` under the spec 20.4 split, so it survives independently
of which chrome theme is chosen — and offer it, never adopt it silently.

**Nothing may be claimed that was not observed.** "6 added" must be six real folders. A
source that is absent is not shown at all rather than shown as zero.

*Exit:* a machine with no VS Code does not offer the VS Code path. Every count is real.

### 19.3 — Import: consent and application
*"Nothing has been changed yet. Uncheck anything you would rather keep separate."* Nothing
is applied until Continue, everything is individually declinable, and a summary says what
was changed and where.

The two Claude installs case is the important one: **kept apart by default**, because
`profile.rs:40-50` already scrubs account-selecting variables precisely so an ambient
`CLAUDE_CONFIG_DIR` cannot silently run the work account under a profile labelled
"personal". Onboarding must not undo that.

*Exit:* declining everything changes nothing on disk. Accepting reports what it wrote.

### 19.4 — Disclosure levels
Guided, Standard, Expert. Per `DESIGN.md`: in Guided mode add *exactly one* plain-English
sentence under a command — no jargon, no second sentence. That constraint is the whole
design; a Guided mode that becomes chatty defeats it.

Expert removes explanatory text and confirmations that are not safety-bearing. **It does
not remove safety confirmations** — a level that quietly disables checks is
`bypassPermissions` under another name, which the product refuses.

The level shows in the status rail (`{{levelLabel}} mode`) and is changeable in Settings.

> **Where it is set moved with 21.7, and what it means did not.** The picker on step 3 is
> gone: the level is a preference with a safe default rather than a setup step, it ships
> as Standard, and Settings → Appearance is the one place that sets it. First run carries
> the level in force, where it is changed, and `DISCLOSURE_READS_TODAY`. The constraint
> below is unchanged and is held statically by `disclosure.safety.dom.test.tsx`.

*Exit:* Guided adds one sentence per command and never two. Expert removes no safety
confirmation. A test asserts the second claim.

### 19.5 — The privacy line, and making it true
*"Nothing leaves this machine until you run an agent."*

That is the strongest claim in the entire product. Onboarding displaying it is fine **only
if a test proves it**, because a claim in an onboarding screen is exactly where a future
regression would go unnoticed.

**The exit criterion below was reworded in the slice that built it, and the mockup's line
is not printed.** Writing the enumeration is what showed the absolute to be false. Three
things reach the network with no agent involved: `LocalModelRuntime::discover` asks each
configured endpoint whether it is running, at startup; opening a saved SSH connection
reaches that host; and asking whether an SSH host is up opens a connection to it. None can
be removed without deleting a feature — a Tervin that cannot say whether your local model
is running, or cannot open an SSH pane.

The claim that *is* true, and is `README.md`'s own wording, is about **content rather than
timing**: nothing about this machine — scrollback, file contents, environment — leaves it
except as something the user attached, in a turn they started. That is what onboarding
prints, and its three exceptions are named on the closing step rather than implied.

*Exit:* `cargo test -p tervin-app --test nothing_leaves_this_machine` passes
`every_outbound_network_call_site_is_named_and_justified`, which fails when an unlisted
outbound construct appears anywhere under `crates/*/src`, and
`no_outbound_call_carries_scrollback_files_or_environment`, which asserts against a real
HTTP endpoint and a real TCP listener that a turn's body is exactly the prompt plus its
attachments and that a reachability probe sends nothing. The enumeration is recorded in
`SECURITY.md` beside the threat model.

## Verification

```sh
cargo test --workspace
pnpm exec vitest run
```

Manual: onboard on a machine with a fresh config directory. Then again with VS Code and
two Claude installs present, declining everything, and confirm nothing on disk changed.
