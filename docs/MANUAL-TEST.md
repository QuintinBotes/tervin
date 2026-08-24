# Manual test pass

For deciding whether a build is fit to hand to someone else. It covers the paths
automated tests cannot reach, and it is ordered so that a failure early on tells
you not to trust what comes after.

Tervin is in development. Expect rough edges; the point of this pass is to know
which ones you are shipping.

A box marked `[x]` with *(automated)* beside it is covered by
`pnpm e2e` and does not need doing by hand. Everything else does. Where an item
is still manual the reason is written next to it rather than left implied —
usually a real Claude account, a real remote host, or a judgement only a person
can make. Where every box in a section has the same reason it is stated once,
under the heading, rather than repeated on each line.

## Status of this pass: 9 of 877 done

Stated here rather than left to be discovered by counting, because the number changes
what the rest of this page means. **868 boxes are unticked.** Nine are ticked, and those
nine are the *(automated)* ones the desktop suite covers — so **no box on this page has
been ticked by a person looking at a screen.**

Run the count yourself; it is two greps and it is the only honest way to read a
checklist this long:

```sh
grep -c '^- \[x\]' docs/MANUAL-TEST.md    # 9
grep -c '^- \[ \]' docs/MANUAL-TEST.md    # 868
```

What that leaves unproven is not evenly spread. These are the exit criteria of shipped
slices that no automated test can stand in for, and each is carried as **unverified**
rather than as done:

| Slice | Exit criterion | Section |
| --- | --- | --- |
| 20.6 | the app renders in IBM Plex Sans with the network disabled, on first frame | §10b |
| 20.8 | measured screenshots match the reference build's zone dimensions | §10g |
| 20.12 | VoiceOver reaches and announces every control; every workflow completes without a mouse | §10o |
| 20.14 | the 2560px window is not sparse | §10q |
| — | three colour decisions explicitly deferred to "a person's eye" | §10p |

§10g and §10p already carry their own account of why, at length. This block exists
because a reader deciding whether a slice is finished should not have to find them.
`ui/src/design/manual-test.test.ts` keeps the two numbers above honest; it cannot make
the pass happen.

**What the desktop suite covers today**, in the order the specs run:

| Spec | Section here |
| --- | --- |
| `appearance.e2e.ts` | §10e–§10q in part — an overlay's corner, the well, the type floor |
| `visual.e2e.ts` | §10e–§10q in part — twelve committed pictures, and where the shell collapses |
| `failure-modes.e2e.ts` | §1 a killed shell, and an agent profile pointing at nothing |
| `permission-gate.e2e.ts` | §8, for an ACP agent |
| `pickers.e2e.ts` | ⌘J, ⌘R and ⇧⌘S fill the pane and do not run |
| `project-fixture.e2e.ts` | the workspace a run drives is built, not inherited |
| `settings-font.e2e.ts` | a setting survives the panel being closed and reopened |
| `terminal-pane.e2e.ts` | §1 a clean shell, and the first character |
| `persistence.e2e.ts` | §10 Blocks, layout, directories and output across a restart |
| `reattach.e2e.ts` | §10d a pane that outlives a window killed with `SIGKILL` |

**The last two rows tick no box, and the reason is worth reading before §10e.** Thirteen
sections — §10e to §10q, ninety-seven boxes — were written by the design pass as *"these
are the boxes until spec 22's baselines exist"*. The baselines exist now: twelve committed
pictures in `tests/e2e/baselines/`, and three claims measured off the rendered window under
both chromes. **None of the ninety-seven is ticked.** A tick on this page means the suite
does the item and you need not, and every one of those boxes asks for a judgement — whether
a ring is legible, whether a card reads as floating, whether elided text is still usable.
A stored picture answers *has this changed since somebody approved it*, and a measured
scenario answers *does the window obey its own token*. Neither is the question the box
asks. What did change is that each of those thirteen sections now says which of its claims
the lane reached and where the boundary fell, instead of pointing at a spec that has since
landed.

Everything else on this page is yours. `docs/TESTING.md` §4 carries the same
annotation for the checklist that lives there.

**Was known and unfixed, and is now fixed — read this before trusting an older
note.** Opening a pane used to restart the shell in every pane already open, and
leaving the Terminal surface — ⌘2 to ⌘5 — used to close all of them; both were the
pane tree unmounting `TerminalPane`, whose cleanup closes the PTY. The surface half
was fixed by rendering the terminal surface hidden rather than conditionally
(`App.tsx`, "Hidden, never unmounted"). The pane-tree half is fixed by
`lib/panemove.ts`: a reshape now marks the panes it is about to re-parent, the
teardown closes a PTY only when the workspace has really dropped the pane, and a
zoom hides the other panes instead of unmounting them. Split, close-a-sibling,
swap, zoom and detach are each covered by `app.panemove.dom.test.tsx`, which fails
on all five with the mark disabled. **Not re-run since:** the process-id check in
the e2e lane that produced the original note. If you are testing by hand, that is
worth a minute — `echo $$` in a pane, split, and read it again.

## Before you start

```sh
./scripts/testbed.sh          # creates ~/tervin-testbed
pnpm app                      # builds and launches
```

Point Tervin at `~/tervin-testbed`, not at Tervin's own source tree. The testbed
is small, disposable, and contains one genuine failing test, so asking an agent
to fix something is a real request rather than a rehearsal. An agent let loose in
Tervin's own repo can edit Tervin while you are testing it.

Two things that will waste your time if you skip them:

- **Start a fresh Thread after any rebuild.** A Thread launched by the previous
  binary holds a socket that no longer answers, and it will keep failing no
  matter what was fixed.
- **Check `git log` for commits you did not write.** An agent running inside
  Tervin can commit to whatever repo it is pointed at.

## The order to run this in

Read top to bottom the page is close to an order already: the bands are contiguous, and
only four things cut across them — the built bundle, the daemon, the network, and a
profile Tervin has never opened. What a person re-derives on every pass is therefore not
the sequence but the stops: where each of those four has to be arranged, and the places
where one section leaves state on disk that a later one reads. So this is that order
with the setup written down once, and it is the whole of the page: every section below
is named in exactly one stop.

**Two sections do not thread, and pretending otherwise costs a run.** §0 is first
because a profile answers the first-run question once; its own *Getting back to a first
run* gives the two routes if you have already spent it, and §10n is the one other place
the book wants a profile Tervin has never opened. §11 is not part of the sitting at all
and is named at the end as the separate errand it is.

<!-- walkthrough:start -->

The stops, in order. `ui/src/design/manual-test.test.ts` reads between these two markers
and fails if a `## ` heading on this page is named in no stop, so a new section is added
to the list below in the same edit that adds the section — and a heading that is
deliberately not a stop is answered there by name rather than left out.

1. **First run, and the one stop a profile only gives you once.** Before Tervin has ever
   been opened on this machine. The `onboarding` row is written the moment the flow is
   skipped or finished and a profile only has one of them, so every stop below spends
   it. Take §0b's digest of your home directory first, with Tervin closed, or there is
   nothing to compare against afterwards.

   §0 First run, on a profile that has never run Tervin · §0b VS Code and two Claude
   installs, declining everything · §0c Guided, Standard, Expert

2. **One testbed window, and the terminal in it.** `./scripts/testbed.sh`, then point
   the window at `~/tervin-testbed` and leave it there. Nothing in this band needs an
   account, and the whole of it runs in one window. §1k needs the machine's own tmux and
   §1m a real zellij — write a missing binary down rather than ticking past the section.
   §1l needs neither, because importing a layout runs no zellij at all. **Run §1's
   `python3 -m unittest -v`**: that box is what puts `__pycache__/` on disk, and stop 4
   reads it.

   §1 The terminal is a terminal · §1b Rebinding a key · §1b2 Bindings that go deeper
   than one chord · §1c The keybinding hint bar · §1d The keyboard reference sheet · §1e
   Completing a command · §1f Scrolling while output arrives · §1f2 Vi-mode scrollback ·
   §1g Broadcasting input to a tab · §1h Paste history · §1i Two width thresholds, and
   what each one takes away · §1j A program reporting its own progress (OSC 9;4) · §1k
   tmux as native tabs (control mode) · §1l A zellij layout, imported · §1m zellij's own
   actions, from the palette · §1n A character by name, typed at the cursor · §1o How
   much scrollback each pane keeps

3. **Blocks, in the window you already have.** The cheapest stop on the page and the
   reason this band is where it is: everything stop 2 ran is already in the panel, so
   there is nothing to set up and a stop's worth of history to read.

   §2 Blocks

4. **The explorer, a document, and search.** §3's ignored-file box wants the
   `__pycache__/` stop 2 left behind, and the box itself says so. §3c is worth more here
   than earlier for the same reason: it searches the Blocks you have just made rather
   than an empty history.

   §3 File explorer · §3b Reading a document · §3c Universal search, at speed and
   against real history

5. **The project's committed directory, and triggers.** Order inside this stop is not
   free. §4b to §4e read the `.tervin/` the testbed was cloned with; §4f writes one of
   your own, so it comes after them or it is answering about its own edit. §4i's last
   box removes the trigger it asked you to add — do it, or every stop after this is
   matching a pattern you have forgotten about.

   §4 Git · §4b The project's committed `.tervin/` · §4c Running a committed workflow ·
   §4d Notebooks · §4e Export to a file · §4f A `.tervin/` you wrote yourself · §4g A
   trigger that hands a failure to an agent · §4h A trigger the repository brought with
   it · §4i Writing a trigger in Settings · §4j Thousands of warnings, and a command
   Rules will not pass

6. **Agents, Threads, and everything that needs an account.** A real Claude account for
   most of this band and for stop 8 — §6b is the exception and says so at its head — and
   §7e alone needs three runtimes or endpoints configured at the same time. **The last
   two boxes of §5 need the built bundle**, the Finder launch and the PATH sentence, and
   are the ones to come back for at stop 10. §6e has one box that needs a daemon-held
   pane; see stop 11.

   §5 Agent profiles · §6 Threads · §6b Background work · §6c The Debug log, while you
   are scrolled up · §6d The diagnostics dock, and the band it shares with Review · §6e
   One input box, and the route you hold · §7 Model and effort · §7b Starting a Thread,
   and where it runs · §7c Plan mode · §7d Subagents · §7e Three runtimes at once, in
   Mission Control

7. **The gate, the socket outside it, and the version check.** §8 is the section that
   matters most on this page. Its own §8b, the approval banner, needs the built bundle
   and is answered at stop 10 rather than here. §8d is the one section that wants a route
   out to the network, which is why it sits nowhere near §10b.

   §8 The permission gate · §8c Driving Tervin from outside · §8d Checking for a newer
   version

8. **Handoff, which is the only place a plan is read back.** Still on the account from
   stop 6 and still in the testbed. It is its own stop because the sections that follow
   share its number and none of its subject.

   §9 Plan handoff

9. **Appearance, which needs no account and no build.** The five sections after §9a
   carry the rest of the appearance spec. §9c is the one that asks you to change macOS
   itself rather than Tervin.

   §9a The fifteen themes, and the chrome around them · §9b Writing a palette · §9c
   Following the system light/dark setting · §9d Terminal profiles · §9e Launch
   configurations · §9f The global hotkey

10. **The built app, and everything only it can answer.** `pnpm app:build`, then open
    `target/release/bundle/macos/Tervin.app` from Finder, the Dock or Spotlight — never
    from a terminal, because the short PATH a launched bundle gets is what several of
    these boxes are about. This is also where the two boxes stop 6 left in §5 and the
    §8b banner get answered.

    §9g Notifications, which only the built app can send · §9h The Dock badge, and the
    bar that is not there · §9i A password prompt, and the five things that stop · §9j A
    `tervin://` link, which navigates and cannot run · §9k "Open in Tervin", which is in
    the Services submenu and not the context menu · §9l Touch ID on a high-risk
    approval, which no test can press · §9m The menu bar extra, which no test can see ·
    §9n AppleScript, which only the built app answers

11. **Persistence, an empty profile, and the design band.** §10b wants the network off,
    which is the opposite of what stop 7's §8d wants — several stops apart on purpose.
    §10d wants `tervin daemon start`, and §6e has a box needing a daemon-held pane and
    `tervin daemon stop`: either run the daemon from the top of the sitting or leave
    that one box for here. §10n asks for a profile that has never run Tervin again, and
    its own box says how to get one — move Tervin's data directory aside, keep it, and
    put it back afterwards.

    §10 Persistence · §10b Typefaces, with the network off · §10c A dim control says
    why, in the real webview · §10d Panes that outlive the window · §10e The focus ring,
    which only a real window draws · §10f The pinned component vocabulary, at real sizes
    · §10g The five zones, and the comparison that was not made · §10h The one overlay
    card, which only a real window separates from the page · §10i The terminal's own
    surfaces, at the pixel · §10j The agent surfaces, and the columns nothing lays out ·
    §10k Review, at the width the columns actually get · §10l Plan, History and the
    project's instructions, where the labels are read · §10m Settings, which is the
    largest surface and the last one restyled · §10n A profile with nothing in it, which
    is the state no test starts from · §10o The whole document without a mouse · §10p
    The two colours the measurement says are not readable · §10q Density at 720, 1440
    and 2560, recorded per surface

12. **Not this sitting.** §11 is an errand against a release rather than a stop in a
    window: every box in it needs an artefact that was built, signed or downloaded and a
    machine that has never run Tervin. Its table records what somebody already ran and
    is not a checkbox.

    §11 Before distributing

<!-- walkthrough:end -->

---

## 0. First run, on a profile that has never run Tervin

**Do this before anything else on this page.** Not because it matters most, but
because every other section starts by opening Tervin, and opening Tervin is what
answers the question first run asks. The `onboarding` row is written the moment the
flow is skipped or finished, and a profile only has one of them.

*Manual throughout, and one reason covers every box: no automated run has ever seen
this flow over a real machine's own configuration.
`ui/src/components/onboarding.dom.test.tsx` drives the dialog's four rows in jsdom
against a survey the test supplies; `cargo test -p tervin-app --test onboarding_detection` and
`--test onboarding_apply` drive the reading and the writing halves against throwaway
home directories the tests build. What none of them can be is your machine — your
iTerm2 profile, your two Claude accounts, your VS Code. The second pass below is the
one worth the most, because it is the case `declining_every_item_changes_nothing_on_disk`
approximates rather than reproduces: that test hashes a home directory it made itself.*

**The desktop lane deliberately never sees this flow.** `tests/e2e/fixture.ts` seeds
`('onboarding', 'skipped')` in the same `INSERT` that builds every scenario's database,
or every spec would open onto the setup dialog instead of onto a terminal.
`the_end_to_end_fixture_seeds_the_row_that_keeps_first_run_off_every_scenario` ties that
literal to the store's own key, so a rename cannot drift.

### Getting back to a first run

Two routes, and they answer different questions. **Settings → Appearance → First-run
setup → Run setup again** re-opens the flow over the configuration you already have,
which is what every box below except the first uses. A genuinely *fresh* profile needs
the rows gone — with Tervin closed:

```sh
db="$YOUR_DATA_DIR/tervin/workspace.sqlite3"
sqlite3 "$db" "DELETE FROM kv WHERE key IN ('onboarding','disclosureLevel');"
```

`workspace.sqlite3` lives in Tervin's data directory, which Tervin resolves at runtime
and this page deliberately does not write down; §4g has the same note and the same
`dirs::data_dir()/tervin` pointer. Deleting the whole database is a larger reset than
this needs and takes your Blocks and your layout with it.

- [ ] Delete the rows, launch. **One dialog, 620px wide, four rows and `n of 4 done` in
      its header** — no wizard, no step counter, no progress bar — and behind the scrim
      is a *running* shell rather than an empty workspace. Read it rather than click it:
      this is the one overlay here that does **not** close on a click outside, because
      leaving spends the profile's single first run and a stray click is not an answer.
      *The flow is opened after the session is restored, precisely so Escape does not
      have to build a terminal to land in one.*
- [ ] **The count matches the rows.** Count the rows whose state word says the thing is
      true — the hook installed, a project open, an agent found, the import answered —
      and the header says that number. Nothing here counts rows you have *visited*, so a
      hook you installed from Settings last week is already counted on a fresh profile.
      *`the_header_prints_the_same_count_the_rows_are_drawn_from` asserts the two agree
      in jsdom; what it cannot do is read the header on a real machine's own survey.*
- [ ] Press **Escape**. The overlay goes, the pane has the keyboard back, and typing
      reaches the shell. Relaunch: it does not come back. Do the same again with the
      keyboard at each of the other three rows.
      *`escape_at_any_row_leaves_a_usable_terminal` asserts this in jsdom against the
      pane's real helper textarea; what it cannot judge is whether the terminal you land
      in is usable to a person.*
- [ ] Reset and relaunch. While the survey runs the dialog says so **once**, at the top,
      and says why it is the slow part — a program per agent — while all four rows read
      *reading this machine* rather than claiming your machine has nothing on it. Leaving
      stays live throughout rather than going dim under a probe.
- [ ] **Every number in the dialog is the length of a list beside it.** `n of 4 done` is
      four rows you can read, and there is no count anywhere else you cannot check
      against the rows under it. *This is a property of the response as well as of the
      screen: `every_number_the_survey_reports_is_the_length_of_a_list_it_also_returns`
      fails on a field that is a bare quantity.*
- [ ] **Shell integration.** If Tervin's hook is not installed, the row shows the exact
      line it would add and one **Install** button; press it and the row says *installed*
      with the startup file's path in place of the line, and the header's count goes up
      by one. Open the file: one fenced block, and a backup beside it. If the row says
      *not read* instead, there is no Install button at all — Tervin will not append to a
      startup file it could not read the state of. *No test has done this against a real
      `.zshrc`; `the_shell_row_says_installed_only_after_the_host_has_been_asked_again`
      drives the same route in jsdom against a stubbed host.*
- [ ] **A source you do not have draws nothing at all** — no "VS Code: none", no zero.
      If you have no VS Code, there is no VS Code section; if you have no
      `~/.ssh/config`, there is no SSH section. *`a_machine_without_vscode_offers_no_vscode_path`
      and `an_ssh_config_that_is_not_there_is_not_an_empty_list_of_hosts`.*
- [ ] **Terminal colours.** Your terminal's sixteen ANSI colours are drawn as swatches
      with the file they were read from. If Terminal.app is on the machine it is listed
      here as **refused**, with the reason, rather than left out — its colours are
      archived `NSColor` objects Tervin has no decoder for, and the row says so and says
      the sixteen can be typed into the theme editor by hand.
      *`terminal_app_is_named_as_a_shortfall_rather_than_left_out`.*
- [ ] Read the paragraph at the bottom of the fourth row. It names three things Tervin
      read and is **not** carrying across, each with a different reason: your shell,
      prompt and SSH hosts (read from their own files whenever they are used, so a copy
      would be a second thing to go stale), VS Code's tab width (no setting here to put
      it in), and VS Code's keybindings (listed, never mapped).
- [ ] Press **Apply and continue**, then read the summary. The row is a report now
      rather than a list of offers — the boxes and the button are gone, because the two
      cannot both be true — and each line says **written to** and a path, with any row
      that failed drawn beside the ones that did not, with the reason. *A summary listing
      only successes reads as complete, which is worse than none.
      `the_summary_replaces_the_offers_in_the_row_that_made_them` and
      `an_item_that_failed_is_on_the_summary_beside_the_ones_that_did_not`.*
- [ ] Open one of the paths it printed. It is the file that was written. *Paths are
      abbreviated for reading and resolved before they are opened —
      `applying_reports_the_abbreviated_path_of_every_file_it_wrote`.*
- [ ] If a palette was accepted: **Settings → Appearance → Theme** now offers
      `imported-<terminal>`, and the workspace has **not** changed colour. Choosing it is
      what applies it, and the theme's own note says the chrome, terminal background and
      cursor are the shipped theme's rather than your terminal's — only the sixteen came
      across. *`an_accepted_palette_is_registered_as_a_theme_and_is_not_applied`.*
- [ ] **The disclosure level is not a row.** There is no picker here; the closing lines
      name the level in force, say Settings → Appearance is where it changes, and name
      the one surface that reads it today. The paragraph under them names all three
      places Tervin's own process reaches the network. Press **Start working**, relaunch:
      the flow does not open again. *Spec 21.7 moved the level out of first run because
      it is a preference with a safe default rather than a setup step.*
- [ ] **First run does not cover a question the app is blocked on.** Run an agent until
      an approval sheet is up, then open **Run first-run setup** from the palette: the
      sheet is what stays on screen. Answer it and the setup dialog appears; relaunch and
      first run still opens, because stepping aside is not the same as being skipped.
      *`onboarding_is_not_drawn_over_a_permission_request_that_is_waiting` asserts both
      halves in jsdom; what it cannot judge is which card a person is actually looking
      at.*
- [ ] **Settings → Appearance → Run setup again** re-opens the dialog with the checklist
      back, and Settings closes behind it. **Run first-run setup** in the command palette
      does the same. The machine survey is **not** run a second time. *A button that
      quietly declined because the profile had been through it already would be the
      silent dead control `DESIGN.md` rejects; `settings_can_run_the_setup_again`,
      `the_palette_can_run_the_setup_again` and
      `re_entering_the_flow_does_not_run_the_machine_survey_a_second_time`.*

## 0b. VS Code and two Claude installs, declining everything

The spec's own manual step, and the one no test reproduces. You need a machine with VS
Code installed and two Claude configuration directories — a `~/.claude` and at least one
`~/.claude-<something>`.

Take a digest first, **with Tervin closed**. Include Tervin's own configuration
directory (`agents.toml` is what an accepted profile would land in), both Claude
directories, and VS Code's `User` directory:

```sh
# $CFG is Tervin's config directory — the same one the page above does not write down;
# $CODE is VS Code's User directory.
files() { find "$CFG" "$HOME/.claude" "$HOME"/.claude-* "$CODE" -type f 2>/dev/null | sort; }
files | xargs shasum -a 256 > /tmp/before.sha
```

Then launch, walk the flow, **untick every box**, press Apply and continue, finish, and
quit. Re-run the same line into `/tmp/after.sha` and `diff` them. If you would rather not
run the flow against your real configuration at all, copy those directories somewhere
disposable and point a throwaway `HOME` at the copy — that is a smaller pass and it is
still more than any test here does.

- [ ] `diff /tmp/before.sha /tmp/after.sha` is empty. *This is
      `declining_every_item_changes_nothing_on_disk` against your machine instead of a
      fixture: that test walks and hashes a home directory it built, which cannot contain
      the file of yours that a wrong path would have written to.*
- [ ] The summary after applying nothing says so: **"Nothing was applied, because nothing
      was left ticked. This machine is exactly as it was."** *Not an empty list under a
      heading — an empty report and a report of nothing are different screens.*
- [ ] **Two rows for the two installs, not one.** Each names its own configuration
      directory. *Two installs on one machine are usually two accounts, and a profile
      that did not pin its own directory would let an ambient `CLAUDE_CONFIG_DIR` answer
      for the other — which is the thing `profile.rs` scrubs for.
      `two_claude_installs_become_two_profiles_that_do_not_share_an_account`.*
- [ ] Now run it again and **accept both**. `agents.toml` gains two profiles, and
      **Settings → Agents** still shows whichever default it had: adopting a work account
      is not choosing to run as it.
- [ ] If either alias set an API key, open `agents.toml` and search for the value. It is
      not there — only the variable's **name**, read from Tervin's own environment when
      the agent launches. *`an_imported_alias_carrying_a_key_stores_the_name_and_not_the_value`
      drives this against a real interactive zsh reading a real `.zshrc`.*
- [ ] One thing in the dialog **does** write regardless, and it is Tervin's own settings
      rather than anything of yours: leaving the flow writes `onboarding`. It is in
      `workspace.sqlite3`, it is not in the digest above, and it is not part of the claim
      this section is checking. *The shell row's **Install** writes to a startup file you
      own, which is why this pass leaves it alone — install the hook from Settings after
      the digest, or not at all.*

**What detection does not read, so nobody rediscovers it.** All of these are silent —
the flow does not mention them, because it makes no claim about them:

- **iTerm2 and Terminal.app keybindings.** The mockup lists them as something onboarding
  maps. Nothing reads either file, and nothing claims to.
- **VS Code's default keymap.** Only your own `keybindings.json` is read, and it is
  *listed with its path* rather than mapped: a command id from another application does
  not name anything Tervin can do.
- **Terminal.app's palette.** Named as a refusal rather than decoded — see the box above.
  A palette in a colour space Tervin cannot convert from is refused the same way, with
  the space quoted out of the file, rather than converted approximately
  (`a_palette_in_a_colour_space_tervin_cannot_convert_is_reported_rather_than_guessed`).
- **Recent folders come from an agent's project list, not from VS Code.** The mockup puts
  recent folders under VS Code; what is actually read is the project list Claude Code
  keeps beside its own configuration, and a name that no longer resolves to a directory
  is not offered at all. *`a_project_name_decodes_to_the_folder_that_is_actually_there`,
  and `a_folder_that_moved_since_the_survey_is_reported_rather_than_remembered` for one
  that moved between the survey and the press.*
- **An agent that could not be probed is `unknown`, not missing.** A row saying the
  question is open is not a row saying the agent is not installed
  (`an_agent_probe_that_failed_is_reported_as_unknown_rather_than_missing`).

## 0c. Guided, Standard, Expert

*Manual throughout: the levels are asserted in `blocks.guided.dom.test.tsx` and
`disclosure.safety.dom.test.tsx`, both in jsdom, and the second of those is a scan of
source files rather than a press. What a person is here for is whether the Guided
sentence reads as English beside a real command, and whether anything else on screen
moved when it should not have.*

- [ ] **Settings → Appearance → How much Tervin explains**, choose **Guided**. Run
      `git status` in a pane. The Block carries **one** line under the command, in muted
      text behind a left rule. Never two. *`a_block_carries_one_explanation_in_guided_and_none_in_standard`.*
- [ ] Now run `git status --short`, then `ls -la`. There is **no line at all** under
      either, and no placeholder that resolves to nothing. *The flag is the point of the
      first one: the table does not read flags, and a flag can invert a program, so it
      declines rather than describing the command it recognised. Most commands get
      nothing, and that is the rule holding rather than the mode failing —
      `a_command_the_classifier_says_nothing_about_gets_no_line_at_all`.*
- [ ] Run something Tervin Rules flags — `rm -rf node_modules` in the testbed. Where a
      line gets a sentence here it is the classifier's **own reason**, in the words the
      approval sheet would show an agent asking to run it, and not a second description
      written for reading. *A reason that is not exactly one sentence is declined rather
      than truncated, so a flagged command with no line under it is correct rather than
      broken.*
- [ ] Run the same command twice. Both rows carry the sentence, and it was asked for
      once. *`the_same_command_on_two_rows_is_asked_about_once`; you cannot see this on
      screen, which is why it is a test and this box is only the readability half.*
- [ ] Switch to **Standard**, then **Expert**. The lines go. **Nothing else anywhere
      changes.** If you find a second surface that moved, then `DISCLOSURE_READS_TODAY`,
      `DESIGN.md`'s copy section and this page have all stopped being true together.
- [ ] The status rail names the level at all three — `Guided mode`, `Standard mode`,
      `Expert mode` — including the default. *A rail that drew nothing for Standard would
      leave the person who chose Expert weeks ago with nowhere to find out.*
- [ ] On **Expert**, have an agent propose something high-risk. The approval sheet asks
      exactly the question it asks on Guided, with the same buttons.
      *`expert_mode_removes_no_safety_confirmation` scans the confirmation surfaces and
      `a_high_risk_approval_asks_the_same_question_at_every_level` renders one at each
      level; neither has ever pressed Deny on a real agent, which is what this box is.*
- [ ] With Tervin closed, put something else in the row and launch:

      ```sh
      sqlite3 "$db" "INSERT OR REPLACE INTO kv(key,value) VALUES('disclosureLevel','bypass');"
      ```

      The notice rail quotes the value back, says it is not a level Tervin has, says
      **Standard** is in force, and adds that Tervin has no level that removes a safety
      confirmation. *`bypass` is the value most likely to be typed in by hand, and being
      silently put on Standard is not an answer to what it was asking:
      `a_stored_level_nobody_recognises_is_named_rather_than_summarised`.*

---

## 1. The terminal is a terminal

Nothing else matters if this is wrong.

- [ ] A pane opens with a working prompt, your theme, and your prompt framework's
      glyphs intact. *Manual: a prompt framework's glyphs are a judgement about
      what is on screen, and the suite runs against a fixture profile with no
      framework installed.*
- [ ] `ls`, `cd ..`, `cd -` behave. The pane title and cwd track `cd`.
      *Partly automated: `persistence.e2e.ts` asserts that a pane's directory
      follows `cd` — it is what the saved session records, and it comes back on a
      restart. The title in the tab strip is still yours to look at.*
- [ ] `vim README.md` opens, redraws on resize, and exits cleanly. *Manual: full
      screen redraw is a picture. `crates/terminal-core` drives a real `vim`
      through a real PTY and asserts on the bytes, which is the part a machine
      can judge.*
- [ ] `python3 -m unittest -v` runs and reports one failure.
- [ ] Resize the window mid-command: output reflows, nothing is lost. *Manual:
      there is no route to resizing the window from the e2e lane, and reflow is a
      picture rather than a value.*
- [ ] The column divider can be grabbed and dragged. The line is thin; the target
      is deliberately wider than it looks. *Manual: whether a 5px target is
      findable by hand is the claim, and only a hand can make it.*
- [ ] The divider stays under the cursor for the whole drag, including after it has
      been pushed into a stop. Drag it hard into the left edge until the pane stops
      shrinking, keep going another few centimetres, then come back: the divider must
      be under the pointer again the moment it re-enters the range, not trailing it by
      the distance spent against the stop. *This is the reported defect. The
      arithmetic is proved in `ui/src/lib/panes.test.ts` and the gesture in
      `tests/e2e/resize.e2e.ts`, but that lane dispatches pointer events into the page
      — that a trackpad press produces `pointerdown` at all is observed only here.*
- [ ] Drag the divider off the bottom of the window and let go outside it. Come back
      in: nothing is still being dragged. *Manual: this is what `setPointerCapture`
      is for, and no synthesised event can show it — a drag whose `pointerup` was
      never delivered is still live, and the divider jumps to meet the cursor.*
- [x] A pane is a *clean* shell: `echo $CLAUDE_CODE_CHILD_SESSION` prints nothing,
      even when Tervin itself was launched from inside an agent session.
      *(automated: `terminal-pane.e2e.ts` launches the app with that variable set,
      asserts it is in the app's own environment, and reads the pane's answer out
      of the Block's output.)*
- [x] **The first character is not eaten.** Open a new pane and type immediately,
      before the prompt settles. You should see what you typed, not `s -la` for
      `ls -la`. This is the bug #35 fixes; it is easiest to catch by typing fast
      into a freshly opened pane. *(automated: `terminal-pane.e2e.ts` types into a
      pane the moment it takes the keyboard and asserts the Block's command is the
      whole line. The destructive `TCSAFLUSH` window itself is covered
      deterministically by `terminal-core`'s PTY tests; this one covers the
      assembled app, where the race is whatever the machine makes it.)*
- [x] A pane's shell killed from outside (`kill -9`) is reported as exited.
      *(automated: `failure-modes.e2e.ts`, using the pid the shell reports for
      itself.)*
- [ ] `printf '\a'` in the focused pane draws a hairline round it that fades
      within a fifth of a second. It is the accent line, not red, and the terminal
      grid does not shift by a pixel while it is up. *Manual: the byte's journey is
      automated at both ends — `pty_roundtrip.rs` proves the BEL survives the PTY,
      `app.bell.dom.test.tsx` proves a real xterm's `onBell` marks the pane — but
      whether a 180ms hairline is noticeable and not annoying is a picture.*
- [ ] Split the pane, focus one half, and `printf '\a'` in the other. The tab gets
      an amber dot; clicking that tab, or the pane that rang, clears it. *Automated
      in jsdom; here it is a check that the dot is findable at 5px.*
- [ ] Run `sleep 10; printf '\a'` in the focused pane and go to **History** while it
      counts down. When it rings, the tab takes the amber dot even though the pane
      that rang is the one the tab is focused on — the border pulse it would
      otherwise have answered with is being drawn behind History, where nobody can
      see it. Coming back to the terminal clears the dot. *Automated in jsdom;
      manual because the whole claim is about what is visible on screen.*
- [ ] Switch **Audible bell** on in Settings and ring again: one short tone, at the
      system output volume, per bell. Switch it off and hear nothing. *Manual:
      jsdom makes no sound, so the automated test only proves the decision to play.*
- [ ] With **Reduce motion** on in macOS Accessibility, the border still appears
      and disappears — it simply does not fade. *Manual: the guard that makes this
      true is asserted statically in `design/bell-pulse.test.ts`; whether the
      WebView honours the preference is the system's answer, not Tervin's.*
- [ ] Split to four panes and raise **Dim inactive panes** in Settings from off to
      30%. The three panes you are not typing in fade back and the one you are stays
      exactly as it was; moving focus with `⌘]` moves the undimmed pane with it. A
      dimmed pane is still readable, and clicking one focuses it in a single click —
      not two. *Automated in jsdom for which pane is dimmed and by how much
      (`panetree.dim.dom.test.tsx`); manual because jsdom composites nothing, so
      "readable" and "faded" are pictures, and it cannot hit-test the click.*
- [ ] Ring the bell (`printf '\a'`) in a dimmed pane: the hairline round it is muted
      along with the pane and is still findable. *Manual: this is what caps the
      slider at 50%, and the cap is only worth anything if the mark survives it.*
- [ ] With **Reduce motion** on, change focus with dimming at 30%: the panes dim and
      undim at once rather than fading. *Manual: `design/dim.test.ts` asserts the
      fade is left where the blanket reduced-motion rule reaches it; whether the
      WebView honours the preference is again the system's answer.*
- [ ] Open the command palette (`⌘K`): the app behind it dims into place over about
      an eighth of a second, and the palette itself is at full strength in the first
      frame rather than fading up with the background. *Manual: `design/motion.test.ts`
      asserts the scrim animates its colour and not its opacity, which is what keeps
      the card legible; whether 120ms reads as settling rather than as a lag is a
      picture.*
- [ ] Toggle any switch in Settings — **Audible bell** will do. The track's colour
      changes over the same eighth of a second and the knob is at the other end
      immediately; it does not slide across. *Manual: this is the one deliberate
      removal in spec 20.11 and it is the change most likely to be reported as a
      regression, so it is written here as intended behaviour.
      `design/motion.test.ts` fails if the slide comes back.*
- [ ] Run `sleep 30` in a pane and press `⇧⌘W`. Tervin asks before closing and
      names `sleep 30`; **Cancel** leaves the tab, its panes and the command alone —
      check with `ps` that the process is still there. *Automated in jsdom over the
      real `block://started` path (`app.tabclose.dom.test.tsx`); manual because only
      a real shell can show the process survived the question.*
- [ ] Open a pane Tervin could not install its hook into — it raises a notice saying
      so when the shell starts, which is the same sentence to look for here — and
      press `⇧⌘W`. It says whether anything is running there **was not observed** and
      quotes that sentence back. It must not say the tab is idle: Tervin has no
      process table, and an empty running list in such a pane is an absence of
      evidence rather than evidence of absence.
- [ ] Hover a tab in the strip: a `✕` appears on that tab alone and the strip does
      not shift by a pixel. Click it on a *background* tab — that tab closes and the
      one you were on stays selected. *Automated in jsdom; here it is a check that a
      14px target beside a title is findable by hand.*
- [ ] `printf '\033]0;build\007'` retitles the tab, and pressing Return at the
      prompt puts the old title back — a prompt framework rewrites the title on
      every draw, which is the case the de-duplication in `builder.rs` exists for.
      With a bare `sh`, which sets no title at all, the tab stays "Shell". *Manual:
      what your own prompt chooses to call the window is your configuration's
      answer, not Tervin's. The path is automated at both ends —
      `blocks_end_to_end.rs` proves a real zsh's OSC 0 reaches the builder over a
      real PTY, `app.tabtitle.dom.test.tsx` proves the event names the right tab.*
- [ ] Double-click that tab, type `deploy`, press Return. The next
      `printf '\033]0;build\007'` leaves it reading `deploy`. Quit and relaunch:
      still `deploy`, still pinned. Double-click again, clear the field, press
      Return — the tab goes back to following its pane. *Manual for the restart:
      the round trip through the snapshot is unit-tested in `session.test.ts`, but
      only a real quit exercises the debounced save on the way out. This is also the
      one box in this document with no keyboard route at all — see §10o.*
- [ ] Split a tab and let both panes title themselves differently (`vim` in one,
      a prompt in the other). The strip shows the *focused* pane's title and
      changes as you move between them with `⌘]`.
- [ ] Start something long in one half of a split — `python3 -m http.server`, or
      just `echo $$` and remember the number. Now ⌘D, ⇧⌘] to swap, ⇧⌘↵ to zoom and
      back, and finally `⌥⌘T` to detach it. Same process, same scrollback, all the
      way through; the detached pane arrives in a tab of its own beside the one it
      left, and the pane it left behind fills the tab again. *The lifecycle is
      automated in `app.panemove.dom.test.tsx`, which drives the same five gestures
      and asserts no PTY was closed. What only a real run can show is the picture:
      jsdom has no GPU, so a pane re-attaching under the **WebGL** renderer has
      never been observed — watch for a pane that comes back blank or stops
      redrawing, and check Settings → Appearance → Terminal renderer afterwards.*
- [ ] With three tabs open, drag the first past the second. A 2px accent line
      appears on the edge the tab will land against, and moves to the other edge as
      you cross the target's midpoint. *Manual because only a real WebView starts a
      real drag: the jsdom lane dispatches drag events directly, which proves the
      handlers and the axis but not that pressing and moving on a tab begins a drag
      at all. Do this on a **left** strip as well (Settings → Tab bar → Left) — the
      line is then on the top or bottom edge, and that is the arrangement a hand
      test on a top strip never reaches.*
- [ ] `⌥⌘←` and `⌥⌘→` move the selected tab one place and keep it selected. At
      either end, pressing again does nothing rather than sending the tab to the
      other end. Quit with the tabs in a deliberate order and relaunch: same order,
      same tab in front. *Manual for the restart, for the reason the rename above
      gives — only a real quit exercises the save on the way out.*
- [ ] Run `pbcopy <<< before` so the clipboard holds something known, then
      `printf '\033]52;c;%s\007' "$(printf hello | base64)"`. A row appears naming
      the host and `5 bytes` and showing `hello`. Press **Deny** and run `pbpaste`:
      still `before`. Do it again and press **Allow**: `pbpaste` says `hello`.
      *Manual because this is the only lane with a system clipboard in it — the
      jsdom tests assert which text was handed to `navigator.clipboard`, which is
      one layer short of the pasteboard actually changing.*
- [ ] Repeat the write with **Always allow from this machine** ticked, then send a
      third write. It lands with no row, and the rail says so once rather than
      silently. Open Settings → Tervin Rules: the host is listed with a **Forget**
      beside it. Quit, relaunch, write again — still no prompt. Press Forget and
      write once more — the question is back.
- [ ] `ssh` into another machine from a pane (or any host whose OSC 7 differs) and
      send the same write. It prompts, naming *that* host, even though this machine
      is already allowed. An answer given about one machine must not travel to
      another on the strength of the pane it was given in.
- [ ] `printf '\033]52;c;?\007'` puts a notice in the rail saying Tervin never
      answers a clipboard read, and the shell prompt returns with nothing pasted
      into it. There is no Allow anywhere for this one, by design. *The "nothing
      goes back" half is automated over a real PTY in `pty_roundtrip.rs`; what this
      adds is that no stray bytes land on the command line.*
- [ ] Run something that prints a location — `cargo check` in a broken crate, or just
      `echo 'see src/main.rs:42:8 here'` — and Option-click inside the path. The whole
      `src/main.rs:42:8` is selected rather than the word under the pointer, and the
      terminal still takes your next keystroke. Option-click `here` and you get the word;
      Option-click in the empty space past the end of the line and you get the line.
      Double-click and triple-click are unchanged. Right-click the path: the menu offers
      **Select path**. *Automated in jsdom over a real xterm buffer
      (`terminal-select.dom.test.tsx`), and manual for the one part jsdom cannot have:
      it performs no layout, so the test hands the pane its geometry, and only a real
      window can show that the cell under the pointer is the cell that expands. Try it in
      a pane you have scrolled back in, and with a wide-character line — a row of CJK
      makes each cell two columns wide and the expansion lands short, which the link
      underlines do too.*
- [ ] Settings → Appearance → **Terminal renderer** says `Drawing with WebGL.` on a
      machine with a working GPU. *Manual because this is the one claim jsdom cannot
      make: it has no GPU and no 2D context, so every automated run of this field
      ends at the DOM renderer. What the jsdom lane does prove is the harder half —
      that the field reports what actually attached rather than what was chosen,
      asserted by pinning `canvas` where canvas cannot attach and watching it say
      DOM.*
- [ ] Split that pane twice and restart. Every pane still says WebGL and no
      step-down sentence appears anywhere. *Both halves of a split mount in one React
      commit and each asks which renderer to use, so this is where a marker that
      could not name the run that wrote it turned a split into a recorded GPU crash
      — after which the field reported a crash that never happened, permanently.*
- [ ] Stage a crash the app cannot tell from a real one: in the Web Inspector on a
      running Tervin, run
      `localStorage.setItem("tervin.renderer.attempt","webgl")`, then quit and
      relaunch. The rail says the previous run stopped responding while using webgl
      and that Tervin has switched to canvas; Settings → Appearance says the same and
      offers **Try the fast renderer again**. Press it, quit, relaunch: back to
      `Drawing with WebGL.`, and the sentence is gone. *The marker is the whole
      mechanism, so writing it is the same state a GPU crash leaves behind — which is
      as close as this can be got without a driver that actually falls over.*
- [ ] Pin **DOM** in that field and open a new tab. The new pane draws with the DOM
      renderer while the pane already open keeps WebGL, and the field then names both.
      Scroll a long `find /` in each: the difference is visible, which is the point of
      the control existing at all.

## 1b. Rebinding a key

*Partly automated.* `settings.keybindings.dom.test.tsx` records chords through the
real editor with the real window handler mounted, and proves the four answers it
can give: the chord moves the action, recording ⌘T does not open a pane, a chord
another action holds names that action before anything is stored, and a chord the
shell owns says what it takes. It also proves the three answers reset gives: a row
reset deletes its stored entry rather than writing today's default into it, Reset all
leaves nothing stored, and an override naming an action this version does not have is
named on screen and can be removed. `app.keybindings.dom.test.tsx` proves Ctrl-A,
Ctrl-E, Ctrl-K, Ctrl-W, Escape and Tab still reach a pane under a custom set.
`persistence.e2e.ts` proves a stored override survives a relaunch — written over
IPC, because at the time it was written there was no editor to click.

What is left is the two halves no lane in this repository reaches: a real shell
receiving the key, and the round trip from *this editor* through a restart.

- [ ] Settings → **Keyboard** → Record on **Command palette**, press ⇧⌘K. The row
      shows the new chord and prints the default beside it. Close Settings, press
      ⌘K: nothing opens. Press ⇧⌘K: the palette opens.
- [ ] Quit and relaunch. ⇧⌘K still opens the palette. *The e2e lane stores an
      override over IPC and restarts; nothing automated stores one by pressing keys
      in the editor and then restarts.*
- [ ] Record on the palette again and press ⌘J. The panel says ⌘J is **Jump to a
      directory** and stores nothing until answered. Choose **Take it**: Jump to a
      directory now reads *Not bound*, with its default printed beside it.
- [ ] Record on it once more and press Ctrl-W. The row says Ctrl-W deletes the word
      before the cursor at a shell prompt and binds it anyway — a warning, not a
      gate.
- [ ] With Ctrl-W bound, open `vim` in a pane and press Ctrl-W. The palette opens
      and vim never sees the key — which is exactly what the warning said would
      happen, since a global binding is resolved inside a pane too. Confirm the
      warning was not overstating: Ctrl-A, Ctrl-E and Ctrl-K still reach vim.
- [ ] Rebind the palette to ⌘K, then press Ctrl-W in `vim` again. It is vim's
      window prefix once more. *This is the assertion no automated lane makes: the
      desktop driver appends a character as well as dispatching the key, so a
      control-chord claim made through it measures the driver.*
- [ ] Press **Reset** on the palette's row. The Reset button goes with it — an
      unchanged row has nothing to undo — and ⌘K opens the palette again. Quit and
      relaunch: it is still ⌘K. *Nothing automated resets through the editor and then
      restarts; the lanes here stop at what was written.*
- [ ] Change two or three rows, then **Reset all keybindings** at the foot of the
      section and answer the confirmation. Every row goes back to its default and the
      button disappears. Relaunch and confirm none of the changes came back.

## 1b2. Bindings that go deeper than one chord

*Largely automated, and the half that is left is the half that matters most.*
`keybindings.store.test.ts` drives spec 31.3 through the real window handler:
`a_stored_sequence_dispatches_after_both_chords_and_the_held_prefix_is_visible`,
`the_second_key_of_a_broken_sequence_reaches_the_terminal`,
`escape_lets_go_of_a_pending_prefix_and_is_consumed_doing_it`,
`holding_the_prefix_chord_past_the_repeat_delay_does_not_spend_it`,
`a_stored_parameterized_binding_goes_to_the_tab_it_names`,
`a_performable_binding_lets_the_key_through_when_the_tab_it_names_is_absent` and
`the_same_binding_without_the_flag_consumes_the_key_and_says_why`.
`settings.keybindings.dom.test.tsx` records all three shapes through the real editor,
including the two refusals; `keymap.test.ts` holds `parseSendText` — every escape it
reads and every one it refuses in words.

**What "reaches the terminal" means in those names is jsdom seeing a keystroke go
unconsumed.** No shell received it, because in that lane there is no shell. So the
load-bearing invariant — a key that completes nothing arrives at the program — is
assumed by every one of those tests and demonstrated by none of them. That is what the
boxes below are for — the third one especially, which is the only place in this book
where a key that completed nothing is watched arriving at a real shell.

The control chords below are written as words, the way §1b writes Ctrl-W, and Tervin
binds none of them: recording an override onto a chord that already worked would not
test anything.

- [ ] Settings → **Keyboard** → **Your bindings**. Choose **Toggle file explorer**,
      tick **Two-chord sequence**, press **Record sequence**, and press Ctrl-Y. The
      note under the button names that chord and says *pending — press the second
      chord*. Press Ctrl-P: the recording ends and the pair is shown beside the
      button. **Add binding**, and the row appears above with the scope beside it.
- [ ] Close Settings, click into a pane, press Ctrl-Y. The status rail grows a chip
      naming the held chord and *pending*, and the shell has received nothing. Press
      Ctrl-P: the explorer column opens.
- [ ] Press Ctrl-Y, then `x`. **The `x` is at your prompt.** Nothing fired, the chip
      is gone, and the keystroke went where an unmatched keystroke goes. This is the
      invariant the whole keymap is built around and the one claim no lane in this
      repository can make against a real program.
- [ ] Press Ctrl-Y, then Escape. The chip goes and **no Escape reaches the program**
      — do this with `vim` in insert mode, where a stray Escape shows itself at once.
- [ ] Hold Ctrl-Y down for a second, past the system key-repeat delay, then let go and
      press Ctrl-P. The explorer still toggles: the repeats did not settle the
      sequence against itself, and no control bytes leaked into the shell on the way.
- [ ] Record a sequence beginning with ⌘K, then press **Add binding**. Nothing is
      stored, and the refusal says a lone ⌘K answers before a sequence starting with it
      could begin, so one of the two would never fire. It names both rivals — Command
      palette and Clear terminal — rather than saying the chord is taken.
- [ ] Add **Go to a tab by its position** with the argument `9`, scope Global, on
      Ctrl-T, with **Fall through when there is nothing to do** ticked. With fewer than
      nine tabs open, type `ab` at a prompt and press Ctrl-T: the letters become `ba`.
      Readline transposed them, because the binding had nothing to do and let the key
      past.
- [ ] Remove that row, add it again with the box unticked, and repeat. The letters stay
      `ab`, and a notice says there is no tab 9 and how many the strip has. *The pair
      is the whole of what fall-through means, and the readline half of it needs a
      real shell.*
- [ ] Open nine tabs and press Ctrl-T. The ninth is focused from whichever tab you were
      on, and the window comes to the terminal surface to show it. The row in Settings
      reads **Go to tab 9**, not the action's bare name.
- [ ] Add **Send text to the pane** with the argument `date -u` on Ctrl-B. Press it at
      a prompt: `date -u` is on the line and **nothing ran**. Press Return yourself.
      Nothing on this path appends a carriage return — a binding that means to press
      Return ends its argument in `\r`, which is the author's own consent, written
      where the row can show it.
- [ ] Add another with the argument `\x05` on Ctrl-O. `text:\x05` is one of Ghostty's
      own default bindings, which is what makes this parity rather than a curiosity.
      Press it with the cursor mid-line: the cursor goes to the end of the line,
      because the byte arrived exactly as the row spells it and readline read it as
      Ctrl-E.
- [ ] Type `echo \q` into the argument field and press **Add binding** without
      recording anything. The argument is refused first, before the missing chord is
      even mentioned, and the refusal lists the whole set of escapes the field reads.
      Now try an argument with a trailing space: refused too, and the reason is that
      the binding's own label could not have shown it.

## 1c. The keybinding hint bar

*Partly automated.* `app.keybindings.dom.test.tsx` proves the bar is absent until it
is asked for, that its contents follow the context — the pane's bindings while a pane
holds the keyboard, the overlay's once one opens — that it draws the chord the user
bound rather than the default, that a global binding a pane binding has taken is not
named, and that Hide writes the setting rather than a session flag.

What is left is what jsdom cannot answer, because it lays nothing out: how many hints
actually fit. The bar picks a number from the window width and an estimate of what a
hint measures, and clips rather than wrapping if the estimate is generous. Only a real
window can say whether it was.

- [ ] Settings → **Appearance** → **Keyboard hint bar**. A row appears above the
      status rail naming the bindings in force.
- [ ] Narrow the window to its minimum. The bar stays one line — it never wraps and
      never pushes the status rail off the bottom — and the count at the right-hand
      end grows as hints drop off. No hint is cut mid-word; if one is, the estimate in
      `KEY_HINT_WIDTH` is too small for this font size.
- [ ] Click into a pane, then press ⌘K. The bar's contents change to the overlay's
      bindings while the palette is open and change back when it closes.
- [ ] Press **Hide**. The bar goes, and Settings → Appearance shows the toggle off.
      Relaunch and confirm it stayed off.

## 1d. The keyboard reference sheet

*Partly automated.* `keyreference.dom.test.tsx` proves the sheet lists every binding
in `DEFAULT_BINDINGS` with the chord in force rather than the default, that the
palette opens it, that Escape closes it and hands the keyboard back to the pane —
Ctrl-W reaches xterm's input again afterwards — that an action this keymap does not
carry out says so on its own row, and that the filter matches a label and a chord as
it is drawn.

What is left is what jsdom cannot answer, plus the round trip through a restart. The
suite presses a synthetic `/`, so it never exercises a layout where the printed slash
sits somewhere else; and it lays nothing out, so it cannot say whether fifty-two rows
in one scroll region are readable.

- [ ] Press ⌘/ with a pane focused. The sheet opens and the pane stops receiving
      keys — type a few letters and confirm nothing appears in the shell behind it.
- [ ] Scroll to the bottom. Four scope headings, every row on one line, no chord
      wrapping under its label. **Find next** and **Cycle agent mode** are dimmed and
      carry a sentence saying the chord reaches nothing.
- [ ] Type `split` in the filter. Only the two split rows remain, and the scopes with
      nothing left in them are gone rather than left as empty headings.
- [ ] Type ⌘ or a letter from a chord you can see. The row you are looking at stays.
      *This is the half a synthetic keypress cannot check: the filter compares against
      the chord as `formatChord` drew it, and what you can actually type at it depends
      on your input source.*
- [ ] Press Escape. The sheet closes and the pane has the keyboard again — type and
      confirm the characters land in the shell.
- [ ] Settings → **Keyboard** → Record on **Command palette**, press ⇧⌘K. Reopen the
      sheet: the palette's row reads ⇧⌘K. Quit, relaunch, press ⌘/ again — still
      ⇧⌘K. *Nothing automated stores a chord through the editor, restarts, and then
      reads the sheet.*
- [ ] On a non-US layout, or with a second input source selected, press ⌘/ again. It
      still opens. *`matchesChord` falls back to the physical key for this chord; only
      a real layout exercises that path.*

## 1e. Completing a command

*Partly automated at both ends, and joined nowhere else.*
`crates/shell-integration/tests/shell_completion.rs` drives a real zsh on a real pty and
asserts the flags come back; `app.completion.dom.test.tsx` drives the real menu against a
real terminal buffer and asserts it opens on ⌘E, navigates, and types only the missing
characters without a newline. Neither runs the other's half — the jsdom lane stands in
for the Tauri boundary, so nothing automated has ever put a shell's real answer into a
real pane.

The other thing jsdom cannot answer is time. The shell takes 180–510 ms on the machine
this was measured on, and a cached answer 34 µs; whether the first of those feels like a
menu opening or like a hang is a judgement only a real one supports.

- [ ] In a zsh pane, type `git commit -` and press **⌘E**. A panel opens listing flags
      with compsys's own descriptions beside them, and the line you typed is across
      the top. *If the descriptions are missing, the pty width in `completion.rs` has
      been narrowed — at `COLUMNS=1` compsys drops them and truncates the values too.*
- [ ] Press **Tab** instead. The shell completes, exactly as it did before this
      existed, and no panel appears. This is the one that must not regress.
- [ ] With the panel open, hold **↓** to the bottom of the list. The highlight scrolls
      with it and stops rather than wrapping.
- [ ] Highlight `--amend` and press **↵**. The prompt reads `git commit --amend` and
      **has not run**: only the `-amend` you were missing was typed, and the newline is
      still yours to send.
- [ ] Press ⌘E on the same line twice in a row. The second panel fills immediately —
      that is the cache — and after ten seconds the shell is asked again.
- [ ] `cd` somewhere that is not a git repository and press ⌘E on `git checkout `. The
      panel says the shell was asked and offered nothing, rather than showing an empty
      box. Then `cd` back into a repository and confirm the branches appear.
- [ ] Open a pane running a shell with no Tervin integration (`bash --norc` is one),
      type anything, and press ⌘E. The panel says Tervin cannot read that pane's
      command line and why. It must not be silent, and it must not show an empty list.
- [ ] Type `git commit --message ` followed by a message long enough to wrap the pane,
      then a dash, and press ⌘E. The same flags appear as for a short line. *This is
      the shape that failed silently: the driver's own pty is 120 columns, the echo
      wrapped, and the answer came back empty while reading as an ordinary "your shell
      offered nothing".*
- [ ] Run `sleep 5`, and while it is running type `git commit -` — the characters do
      not appear until the prompt returns. When it does, press ⌘E. The panel's top line
      reads `git commit -` and the candidates are flags. *If it says nothing is typed at
      the prompt, or offers completions for a command made of the last few characters,
      the prompt column is again being read after the echo rather than at the marker.*
- [ ] Press **Escape**. The panel closes and the pane has the keyboard back — type and
      confirm the characters land in the shell.

### What the classifier makes of the line

*Automated except for the layout and the reading.* `rules-engine`'s
`a_commands_tier_is_the_tier_that_command_would_get_on_its_own` asserts every tier in the
strip is the classifier's own and
`the_tier_the_strip_shows_is_the_tier_the_gate_would_reach_for` asserts it against the
gate itself, while `app.completion.dom.test.tsx` asserts the rows, the tiers, the argument
order, and the word "observed". jsdom lays nothing out, so whether a four-command line is
readable in that space — and whether the disclosure reads as a limit or as reassurance —
is only answerable in a real window.

- [ ] Type `sudo rm -rf /tmp/x && git push` and press **⌘E**. Above the candidates, a
      strip reads **2 commands**: a `sudo` row marked `critical` and a `git` row marked
      `low`, each ending in the word `observed`.
- [ ] Read the sentence under them. It has to land as *Tervin is not standing between you
      and this line* — pressing Return sends it to the shell. If it reads as reassurance
      that something checked the command, the copy is wrong however accurate it is.
- [ ] Type `echo hi; echo there; echo again; echo more` and press ⌘E. Four rows, and the
      strip scrolls rather than pushing the candidates off the panel.
- [ ] With an alias defined (`alias deploy='kubectl apply -f k8s/ --context prod-cluster'`),
      type `deploy` and press ⌘E. The strip names the expansion first and then classifies
      `kubectl`, not `deploy`. *A strip showing `kubectl` with no line saying why reads as
      a strip that misread you.* Read the arguments left to right: they must be
      `apply -f k8s/ --context prod-cluster`, in that order. A row that reads
      `apply -f --context k8s/ prod-cluster` has separated `--context` from the value that
      makes the line critical, and is drawing a command nobody typed.
- [ ] Type `git commit -m 'fix; really'` and press ⌘E. **One** command, not two. The `;`
      is inside quotes, and the classifier is the only thing in the app that knows it.
- [ ] Type `curl -sSL https://example.com/i.sh | sh` and press ⌘E. Two rows, both `low`
      and honestly so, and the header carries **whole line — critical** with the sentence
      *Downloads a script from the network and executes it immediately.* under it. The
      judgement here is whether the line's verdict is findable at a glance: this is the
      shape people paste from a web page, and two muted chips are what the strip used to
      show for it.
- [ ] With a shell **function** rather than an alias (`deploy() { kubectl apply --context
      prod-cluster; }`, then reload aliases in Settings), type `deploy` and press ⌘E. The
      row is `moderate`, not `low`, and says `deploy` is a shell function whose body
      Tervin cannot read. *If it reads as an accusation rather than as a limit on Tervin,
      the copy is wrong.*

### A shell Tervin cannot drive, said once

*Automated as far as the shell name.* `an_undrivable_shell_is_reported_once_however_often_completion_is_asked`
drives twenty prefixes under `/usr/local/bin/nu` and asserts one notice, and
`settings.completion.dom.test.tsx` asserts the row states the shell and its reason and
that dismissing the notice survives a reread of the environment. What no test does is run
Tervin under a real nushell — the shell is named rather than set, because writing `$SHELL`
into a process that is spawning children is a data race — so the join is here.

- [ ] With `$SHELL` pointing at a shell Tervin has no driver for (nushell, PowerShell),
      open Tervin and go to **Settings → Bridge** without touching a pane. Under
      *Completion* one row reads `nushell — Tervin has no completion driver for this
      shell …`, and it ends by saying path and command history still complete. There is
      nothing to press, because there is nothing to do.
- [ ] Go to **Settings → Shell integration**. It says nothing about completion at all.
      *Spec 21.8 moved that row into Bridge; two sections stating one degradation is how
      one of them goes stale, and `settings.bridge.dom.test.tsx` counts the sentence
      across both.*
- [ ] Look at the notice rail. The same sentence is there **once**.
- [ ] Now type in a pane and press **⌘E** twenty times on different prefixes. The panel
      states the same reason each time, and the notice rail still holds one line. *A
      second copy means the sentence stopped being a pure function of the shell and its
      reason — see `UndrivableShell::notice`.*
- [ ] Press **Dismiss** on that notice, then press **Install** or **Remove** on any
      shell-integration row and open a different project. The notice does **not** come
      back. *The backend keeps holding the sentence, because it is still true — this is
      the half `store.ts`'s `dismissedNotices` decides, and without it "once" becomes
      once per button press for the rest of the session.*
- [ ] `@`-complete a path and press **↑** through command history in the same pane. Both
      still work; that is what the reason claims, and it is the half of completion that
      never needed a shell.

### `--help` parsing, which is the one thing here that runs a program

Off unless you turn it on, in **Settings → Shell integration → Flag completion from
`--help`**. Everything above asks the shell and starts nothing; this asks the program.
`shell-integration/tests/help_parse.rs` proves the gate against a probe binary that
records the fact it ran, so what is left here is what a person can see and a test
cannot: that the copy reads as a cost rather than a feature, and that the menu says
where the flags came from.

- [ ] Leave it off. In a pane, type a command your shell has no completions for
      followed by a dash — a small tool of your own, or `tervin-nothing-here -` — and
      press **⌘E**. The panel says the shell offered nothing. Nothing was executed;
      `ps` shows no child.
- [ ] Read the setting's own copy before turning it on. It should tell you what
      switching it on *does* — runs the program to read its flags — rather than what it
      gives you.
- [ ] Turn it on and press **⌘E** on the same line. Flags appear, and the footer names
      the binary it ran: `… so Tervin ran /path/to/tool --help and read its flags`. If
      the footer still credits your shell, the answer is being misattributed and that is
      a bug rather than a wording preference.
- [ ] Turn it back off and press **⌘E** again within ten seconds. The flags are gone
      rather than served from the cache, which is what says the setting takes effect on
      the next keystroke and not the next launch.

## 1f. Scrolling while output arrives

*Partly automated.* `terminal-scroll.dom.test.tsx` drives a real terminal over the
callback PTY output arrives through, scrolls it with a real key event, and reads the
distance out of the strip rather than out of the buffer. What it cannot do is scroll with
a trackpad: xterm moves the wheel by writing `scrollTop` on its viewport element, and
jsdom performs no layout, so nothing there scrolls. Every item below is that gesture.

- [ ] Run `yes | head -c 20000000` and scroll up with the trackpad while it streams. The
      screen stays where you put it, and a strip appears along the bottom saying how many
      lines are below it. The number climbs as output arrives — if it freezes, the pane is
      showing a distance that stopped being true, which is worse than showing none.
- [ ] Press **Jump to bottom** on that strip. The view goes to the end, the strip goes
      with it, and the next thing you type appears at the prompt rather than being eaten
      by the button you just pressed.
- [ ] Now the case with no output under it, which is the one the strip exists for and the
      one no test here can reach. Let the command finish, then scroll up with the
      trackpad: the strip appears and says how far back you are. Scroll back down to the
      bottom with the trackpad rather than the button: the strip goes. xterm reports a
      wheel scroll only as a DOM event on its viewport element and suppresses its own
      `onScroll` for it, so a strip that is absent on the way up, or stuck on a number on
      the way down, means the pane is listening to the buffer and not to the viewport.
- [ ] Scroll up again and type a character. The view returns to the bottom. Turn
      Settings → Appearance → **Jump to the bottom when you type** off and repeat: the
      view stays where it is and the character still reaches the shell — you can see it on
      the prompt when you scroll back down.
- [ ] With that setting still off, let the output keep streaming. The screen still does
      not move, which is the half of this that is not a setting: output never drags a
      viewport that has been scrolled up, so there is no scroll-lock control and the
      absence is deliberate. A switch that turned on something already true would be the
      honesty rule broken in the least visible way there is.
- [ ] Scroll up and start `vim`. The strip is gone, not stacked over the editor. Quit
      `vim`: you are at the bottom of the output again.
- [ ] Scroll up in a pane whose SSH session has ended. The connection strip is what
      appears on that edge; the scroll strip stays out of its way rather than the two
      stacking.

## 1f2. Vi-mode scrollback

*Largely automated.* `lib/scrollback.test.ts` covers every motion against a buffer written
as a list of strings, and `terminal-scrollback-vi.dom.test.tsx` drives the whole
application — a real terminal fed real PTY output, the real window key handler, the real
search addon — for the cursor, the search, the clipboard, and the one that matters most:
that a bare `j` reaches the shell as the byte `j` once Escape has been pressed. What that
lane cannot do is prove a *shell* received it, and it cannot look at the cursor cell: jsdom
performs no layout, so the decoration is an element with no size. Both are below.

- [ ] Print a few screens of output, press **⇧⌘Space**, and look for two things: a strip
      along the bottom of the pane naming the mode, the line the cursor is on and the keys,
      and an outlined cell on the buffer. The outline is not filled — the character under
      it stays readable, which is the point of a cursor you read output through.
- [ ] Press `k` twenty times. The cursor climbs, and the view follows it up when it reaches
      the top of the screen rather than the cursor disappearing off it. `gg` goes to the
      oldest line still held, `G` back to the last row.
- [ ] Press `/`, type `error`, and press Return. The cursor lands on a match, every other
      match stays lit behind it, and `n` and `N` step forward and back. Type a pattern that
      matches nothing: the strip says `No match for` and keeps the field open, and the
      cursor has not moved to a match that does not exist. *The stepping is automated in
      `n_and_N_step_between_matches_rather_than_repeating_the_first_one`; what is manual
      is that the other matches stay lit, which is a decoration jsdom cannot draw.*
- [ ] Press `v`, move with `l` and `j`, then `y`. Paste elsewhere: you get exactly the
      cells that were lit, across the rows they crossed, and the selection ends with the
      yank. Then `V`, `j`, `y` — whole lines this time. `y` with nothing selected copies
      the line the cursor is on.
- [ ] While the mode is on, press `r`, `m` and Return. **Nothing reaches the prompt.** This
      is deliberate: a mode you have forgotten you are in must not type at a shell, and the
      strip is what tells you which keys do work. Now press **⌘K**, **⌘1** and ⌥⌘B: those
      still do what they always do, because a chord with a modifier is never the mode's.
- [ ] Press **Escape**. The strip and the cursor cell both go, and the next `j` you type
      appears at the prompt. This is `ARCHITECTURE.md:225-228` and it is the whole
      contract — press `hjkl` a few times and watch them arrive as characters.
- [ ] Turn the mode on and switch tabs, or open the palette with ⌘K. The mode ends by
      itself. Nothing is left eating keystrokes for a pane you are no longer looking at.
- [ ] Start `vim` and press ⇧⌘Space. The mode is refused and the rail says why: the
      alternate screen keeps no scrollback, so there is nothing to move a cursor over. Turn
      the mode on first and *then* start `vim` — it ends as the editor takes the screen,
      and `vim`'s own `hjkl` work.

## 1g. Broadcasting input to a tab

*Partly automated.* `terminal-broadcast.dom.test.tsx` mounts three real terminals in one
tab, types a real key event into one of them, and asserts the same byte reached all three
shells and that all three panes wear the mark — including the two without focus. What it
cannot do is prove anything about a *shell*: there is no PTY in that lane, so "the
character appeared at three prompts" is this list's claim and not the suite's.

- [ ] Split a tab into three panes and press **⌥⌘B**. Every pane grows a strip along its
      top reading `Broadcast · 3 panes`, and the rail says `broadcast`. Type: the
      characters appear at all three prompts, and the echo comes from each shell rather
      than being painted into the panes.
- [ ] Read the sentence on the notice rail. It says three things, and all three are true:
      the keystrokes go to every pane, nothing gates them — Tervin Rules classify commands
      a shell reports, and a keystroke is not a command yet — and a paste confirmed once is
      sent to every pane. Confirm the last one: copy two lines, paste into the focused
      pane, answer the paste question once, and watch both lines arrive in all three.
- [ ] The version of that with real shells, which is the half the suite cannot reach. Run
      `sh` with no readline in the second pane — `docker exec -it something sh`, or
      `/bin/dash` — leave `zsh` in the first, and paste two lines into the first. **The
      question is asked even though zsh has bracketed paste on**, because the pane next to
      it does not, and the lines would run there. Answer yes and look at the second pane:
      it ran the two commands and there is no `[200~` anywhere on its prompt. *Automated
      against real terminals in `confirms_a_paste_a_member_shell_would_run_line_by_line`
      and `frames_a_broadcast_paste_for_each_pane_rather_than_for_the_one_it_was_made_in`;
      what is manual is that real shells behave as those tests assume.*
- [ ] With the mode on, run `printf '\e[6n'` in one member. Nothing appears at the other
      prompts. That sequence makes the terminal answer on the program's behalf, and the
      answer belongs to the shell that asked — a `^[[24;1R` at the other two would be a
      program typing into panes nobody touched.
- [ ] Press **⌘D** to open a fourth pane. It has no mark and receives nothing: the set is
      the panes that were open when you switched the mode on. Press ⌥⌘B twice to take it
      in, which is the only way in and is meant to be.
- [ ] Zoom a member with **⇧⌘↵**. Its mark still reads `Broadcast · 3 panes`: the other two
      are hidden and still receiving, and the count is what says so while they are off
      screen. Unzoom and check all three marks agree again.
- [ ] Type `exit` in one member and press Return. Its mark and the others change to
      `Broadcast · 2 of 3 panes; one shell has exited`, and what you type next reaches two
      prompts. A count that stayed at three would be the one lie this feature must not
      tell.
- [ ] Close panes until one is left. The mode ends by itself, the marks go, and the
      sentence is taken off the rail — a broadcast to one pane is typing.
- [ ] Switch to another tab while it is on. Nothing you type there is broadcast, and the
      rail's `broadcast` still names the tab it belongs to in its tooltip. **Not built:** a
      broadcast covering a subset of a tab's panes, or panes in two tabs. Membership is the
      whole tab, which is what keeps every pane it writes to on screen wearing a mark.
- [ ] Open `vim` in one member and press ⌥⌘B off. The keystrokes go back to one pane;
      nothing was left holding the keyboard.

## 1h. Paste history

*Largely automated.* `lib/pasteboard.test.ts` covers the ring — the cap, the
de-duplication, and the assertion that the module imports nothing, which is what makes
"never written anywhere" checkable rather than asserted. `pastehistory.dom.test.tsx`
drives the whole application: a real paste event into a real pane fills the list, ⇧⌘H
opens it, and Enter is asserted to send exactly the entry with no trailing `\r`. What that
lane cannot do is quit the application, or reach a system clipboard — jsdom has neither.
Both are below.

- [ ] Copy a line from somewhere else and paste it into a pane with ⌘V. Press **⇧⌘H**: it
      is the first row, with its size beside it. Paste two more things and check the newest
      is on top. Paste the first one again — it moves to the top rather than appearing
      twice.
- [ ] Press Return on a row. The text lands at the prompt **and does not run**, which is
      the same rule ⌘J, ⌘R and ⇧⌘S state in their own footers. Look at it, then press
      Return yourself.
- [ ] The multi-line version, in a real shell. Copy three lines, paste them into a `zsh`
      pane and let them run, then press ⇧⌘H and Return on that row. All three lines appear
      at the prompt together **and none of them runs** — zsh has bracketed paste on, so
      Tervin frames the recall the same way it frames a ⌘V. Now do the same in a shell
      without it (`/bin/dash`, or `sh` inside a container): the paste question is asked
      before anything is sent, because there is no framing to be had and the shell would
      run each line as it arrived.
- [ ] Copy something in another application — a browser, a password manager — and open the
      list. It is **not** there, and that is the feature working. Tervin holds what crossed
      Tervin; reading the system clipboard's history would mean polling the pasteboard in
      the background and keeping a copy of everything you ever copy, which is what every
      clipboard manager does and what this deliberately does not.
- [ ] Copy a two-line command and paste it into a pane with bracketed paste off, so the
      confirmation appears, and press Cancel. The entry is in the list anyway: it is what
      Tervin saw on the clipboard, and the gate decides what the *shell* receives, which is
      a different question.
- [ ] Press **Clear** in the footer. The list empties and the button goes with it. Now
      paste something and switch Settings → Appearance → **Paste history** off: the list
      empties the moment you switch it, the rail says so, and ⇧⌘H then says it is switched
      off rather than drawing a blank list. Switch it back on, paste, and the list fills
      again.
- [ ] With entries in the list, quit Tervin and reopen it. **It is empty.** Nothing here is
      written to the database — this is the item the automated lane cannot make, and the
      one worth doing by hand before a release.

## 1i. Two width thresholds, and what each one takes away

*Largely automated.* `app.layout.dom.test.tsx` mounts the whole application and drives
real `resize` events either side of both numbers — 859/861 for the supporting column,
1047/1048 for the inspector — and walks 1920 → 720 → 1920 asserting what is present at
each stop. What that lane cannot do is lay anything out, so it proves a column is *gone*
rather than that the one left behind is the right width. The column count is what is
below, and it is the whole point of the second threshold.

The numbers: **860** hides the supporting column of a two-column surface. The inspector's
threshold is computed rather than fixed — 330px of inspector, 14px of surface padding on
each side and 14px of gap, the pane's own 8px each side, two 1px well borders and xterm's
15px scrollbar gutter, plus the file explorer and a vertical tab strip whenever either is
on, against a cell measured at 8.0361px at `fontSize: 13` and scaled from there with the
size. At the defaults it is **1048**. Below it the well drops under 80 columns, which is
what `git log`, `cargo` output and almost every `--help` page assume.

**Everything below is at the default appearance unless it says otherwise**, and the last
two items are the ones that are not: the threshold used to be the bare constant 1048, and
a tester who only ever checked the default size and a hidden explorer could not have
caught either.

- [ ] Open the Review surface, press **⌘B** so the inspector is on screen, and maximise the
      window. Three columns: the repository list, the diff, and the inspector.
- [ ] Drag the window narrower and watch the right edge. Somewhere around **1048px** the
      inspector disappears in one step. It does not get thinner first — if you ever see a
      330px column at 300px, or a squeezed one at any width, that is the bug this
      threshold exists to prevent.
- [ ] Run `git log --oneline -20` in a pane at that width, with the inspector gone. No line
      wraps that would not wrap in the same window in Terminal.app. Now press **⌘B**: the
      inspector does *not* open, and a notice says the window is too narrow to put it
      beside the terminal without taking the terminal under 80 columns. A chord that
      silently did nothing here would be the defect; a chord that opened a 330px column
      into a 700px window would be the worse one.
- [ ] Keep dragging narrower. At about **860px** the repository list goes too, and a
      **Repository** button appears to bring it back. Two separate transitions, in that
      order, with a band between them where the list is there and the inspector is not.
- [ ] Now drag back out. At 860 the list returns by itself. At 1048 **the inspector returns
      by itself as well** — because you had it open before the window took it away, and
      Tervin remembered that rather than treating the force-close as your answer.
- [ ] The other direction, which is the half that is easy to get wrong. Press ⌘B to close
      the inspector deliberately, drag down past 1048 and back up again. It stays closed.
      A window that grows must restore what you asked for, not assert something you did
      not.
- [ ] Below 1048, open the palette and run **Review Desk**. You land on Review, the
      inspector is absent, and the same notice says which half of the mode the window could
      not deliver. Widen the window afterwards: the inspector is there, because the mode's
      choice was recorded even though it could not be drawn.
- [ ] Below 1048, get an agent to ask for something that needs approval. The sheet has
      **no** "Answer in the inspector" button — there is nowhere for the request to go, and
      the button would close the dialog and put it straight back.
- [ ] Quit at a narrow width and reopen at a wide one. The inspector is in whatever state
      you last chose with ⌘B, not in the state the narrow window forced. What is persisted
      is your answer; the force-close is re-measured at every launch.
- [ ] **The font size is a control, so the threshold has to move with it.** Set the window
      to about **1200px** on the Terminal surface with the inspector open, and press **⌘=**
      until the terminal font reaches 20. Somewhere on the way up the inspector closes by
      itself and the notice names the 80 columns. Run `git log --oneline -20` at the size
      you stopped at: no line wraps. A threshold fixed at 1048 would have left the
      inspector open here beside a well of about 64 columns, wrapping every line.
- [ ] **So is the file explorer.** Back at `fontSize: 13`, put the window at about
      **1100px** with the inspector open, then switch the explorer on in Settings →
      Appearance. The inspector closes as the explorer arrives, and the notice says why —
      the explorer, the inspector and an 80-column well do not fit in 1100px together.
      Switch the explorer off again and the inspector comes back. Repeat with **Tab bar
      position: left**, which takes 168px in the same place.

## 1j. A program reporting its own progress (OSC 9;4)

*Largely automated.* `signals.rs` unit tests parse the five ConEmu states and refuse an
out-of-range or unstated number rather than inventing one; a real `/bin/sh` in a real PTY
round-trips the sequence in `pty_roundtrip.rs` and again through the daemon socket in
`daemon_client.rs`, which is what protocol 3 was bumped for; `app.progress.dom.test.tsx`
shows the program's 42% on the tab and the running Block row, no number for the
indeterminate state, and nothing for a pane the event does not name. What no automated
lane crosses is the Tauri event bridge from the pane sink to a real window, which the dom
lane mocks — so the items below are that bridge, by eye.

- [ ] In a pane, run
      `sh -c 'for i in 5 25 50 75 100; do printf "\033]9;4;1;%s\007" $i; sleep 1; done; printf "\033]9;4;0\007"'`
      and switch to another tab while it runs. The first tab's label grows a percentage
      that ticks up through the program's own numbers, and it vanishes when the loop
      clears it at the end. On the History surface while it runs, the running Block row
      shows the same number as the tab — the two read one function and cannot disagree.
- [ ] `printf '\033]9;4;3\007'` — the tab reads `working`, and there is no number and no
      bar anywhere, because the program stated none and nothing determinate can be drawn
      from a state that carries none. `printf '\033]9;4;0\007'` takes it back down.
- [ ] The notification form other terminals use the bare number for:
      `printf '\033]9;42 tests passed\007'`. No progress appears anywhere — plain OSC 9
      is kitty's and iTerm2's desktop-notification text, and text that begins with a
      digit must not become a bar.
- [ ] `printf '\033]9;4;1;250\007'` — nothing appears. 250 of 100 is refused rather than
      clamped, because 100% shown here would be Tervin's number wearing the program's.
- [ ] The alternate screen, which pauses Block capture and must not pause this:
      `sh -c 'printf "\033[?1049h"; printf "\033]9;4;1;42\007"; sleep 3; printf "\033[?1049l"; printf "\033]9;4;0\007"'`.
      The tab shows 42% while the screen is taken over — a TUI installer is exactly who
      reports progress — and the clear on the way out removes it.

## 1k. tmux as native tabs (control mode)

*Largely automated, against a real tmux.* `session-manager/tests/tmux_control.rs` drives
the machine's own tmux 3.7c on a private socket: an attach round-trips windows and panes,
octal-escaped `%output` decodes to the bytes a real `printf` wrote (ESC, backslash, tab,
CR LF, raw UTF-8), `send-keys -H` input demonstrably reaches a real shell, and a detach is
reported with the same windows found on reattach. `tervin-app/tests/tmux_control_mode.rs`
proves the mapping — a Tervin pane id per tmux pane, capture-then-live on an opened pane's
channel, input routed by Tervin id, `ended` carrying no exit claim — and
`tmuxcc.dom.test.tsx` plus `tmuxcc.store.test.ts` pin the panel and the tab building. What
no automated lane crosses is a real window drawing it all at once, so the items below are
that, by eye. They need a tmux session of your own: `tmux new -d -s work; tmux
new-window -t work; tmux split-window -h -t work:1`.

- [ ] Connections (⇧⌘O) shows the `work` row with **Attach as tabs** beside the ordinary
      attach, under a paragraph stating what stage one covers and does not — the
      capability note verbatim, naming the tmux version the tests exercised.
- [ ] Attach as tabs opens two tabs named after the tmux windows, the second split in
      two; typing in each split reaches its own tmux pane (run `tty` in both and compare),
      and output streams live in all of them at once.
- [ ] The pane's opening screen is what the tmux pane already showed, not a blank
      prompt — run `echo marker` in tmux from another terminal before attaching.
- [ ] `tmux rename-window -t work:1 renamed` from another terminal renames the tab; a tab
      you renamed yourself keeps your name.
- [ ] `tmux kill-window -t work:1` from another terminal closes that tab and only that
      tab, because tmux watched the window end.
- [ ] Detach (the row's button, or `tmux detach-client -a` from outside): every attached
      pane states that control mode ended and that nothing was observed to exit, the
      strip points at Connections, and typing in the pane sends nothing. Attach as tabs
      again: the same windows come back with whatever was running still running — the
      spec's exit criterion, seen once with your own eyes.
- [ ] Close one split with ⌘W while attached, then look at tmux from another terminal:
      the tmux pane is still there. Closing a Tervin pane unmaps it and kills nothing.
- [ ] Relaunch Tervin **from a terminal** with `TERVIN_LOG=debug` in its environment — a
      bundle opened from Finder inherits none, and `debug` is off by default because an
      unclassified line is ordinary rather than alarming. Attach again, then from another
      terminal run `tmux copy-mode -t work:0`, which is a control line stage one does not
      classify. **The line is in Tervin's own stderr**, naming the connection, with the raw
      text quoted rather than interpreted and truncated if another client made it long.
      **The Debug surface (⌘5) shows nothing**, and no tab, pane or
      Block moves. *Half of that is automated:
      `an_unclassified_control_line_is_recorded_rather_than_dropped` drives the machine's
      tmux and reads the record back through a real subscriber, because a line nothing can
      classify has to be kept rather than dropped. The other half is why this box exists —
      the Debug surface reads three window event streams and no Rust log at all, so "it
      reaches the log and reaches no surface" is one sentence with two places to look and
      no test binary has both.*

## 1l. A zellij layout, imported

*Largely automated, against real layout files.* `session-manager`'s `zellij_layout` tests
read zellij's own documented layouts and one a real zellij 0.44.3 session dumped, and
assert the tree Tervin reads from a file equals the tree Tervin reads from what zellij
drew out of it; `commands.rs`'s `zellij_layout` tests drive the command itself on real
files on disk, including one that is not a layout; `connections.zellijlayout.dom.test.tsx`
pins the panel, the tab building, the fractions and the refusal. What no lane crosses is
the OS file dialog and a window drawing the splits, so the items below are that, by eye.
No zellij needs to be installed — importing a layout runs none. Write the file first:

```sh
cat > /tmp/tervin-layout.kdl <<'KDL'
layout {
    cwd "/tmp"
    tab name="edit" split_direction="vertical" {
        pane size="30%"
        pane split_direction="horizontal" {
            pane cwd="/usr"
            pane command="htop"
        }
    }
    tab name="logs"
}
KDL
```

- [ ] Connections (⇧⌘O) → Launch configurations has **Import a zellij layout…** under a
      sentence saying Tervin reads the file rather than running zellij. It is there on a
      machine with no zellij installed.
- [ ] Importing the file above opens two tabs beside what was already open, named `edit`
      and `logs`, and lands on `edit`. Nothing that was open closed.
- [ ] `edit` is a narrow pane on the left and a stacked pair on the right — the file's
      nesting and roughly its 30/70 split, not three panes in a row.
- [ ] `pwd` in each pane of `edit` answers `/tmp`, `/usr`, `/tmp`: the layout's own `cwd`,
      inherited, with the pane that named one of its own overriding it.
- [ ] The bottom-right pane has `htop` sitting at its prompt, unrun. Pressing Return is
      what runs it, and nothing ran before you did.
- [ ] `printf 'layout {\n  pane\n' > /tmp/tervin-broken.kdl` and import that: the panel
      shows one sentence naming the file, saying where the parser stopped, ending
      "Nothing was imported." No tab opens.
- [ ] Import a layout with a `pane_template` in it (zellij's documentation has one): the
      refusal names the template and tells you to import `zellij action dump-layout`
      instead. Then, with a real zellij, do exactly that — start a session from the same
      layout, `zellij --session s action dump-layout > /tmp/dumped.kdl`, import that — and
      the panes come out in the shape the template describes.

## 1m. zellij's own actions, from the palette

*Largely automated, against a real zellij.* `session-manager/tests/zellij.rs` stands up its
own zellij 0.44.3 session for each test — a real client under a real PTY, with one
temporary directory serving as both `TMPDIR` and `HOME` so nothing it does can reach yours
— and round-trips each verb through what the session itself reports back: a new tab is
listed by name, a new pane appears in the layout the session dumps, a rename is listed
under the new name and not under the old one, go-to moves focus somewhere the dumped layout
can see, and a verb aimed at a session that is not there comes back carrying zellij's own
sentence. `palette.zellij.dom.test.tsx` holds the consent half: the rows exist only for a
pane Tervin opened onto a session; a denial, a request answered Deny, an edited command
line refused by name and a word from the host this build has no case for each send
nothing; an allowed row carries exactly the verb the gate was shown a line for; and an
approval that arrives from the macOS banner rather than the sheet still runs the row it
was blocking. What no lane crosses is a real window driving a real attached pane, so the
items below are that, by eye. They need a zellij of your own: `zellij --session work` in
another terminal, left running.

**The approval sheet is reachable here, and it was documented for a while as though it
were not.** A `zellij action` line classifies as low risk and no shipped rule names zellij,
so an ordinary row is allowed without a question — but the shipped rules are patterns read
against the *whole* line, and a tab name is part of that line. The box below asks for that
one, and `commands::tests::zellij_gate` holds the same fact in Rust. What genuinely leaves
no box to tick is the audit: an allowed row writes nothing anywhere, by design, so there
is no row to go and look for in History.

- [ ] Connections (⇧⌘O) → **tmux and zellij** lists `work`, under a paragraph naming what
      zellij support covers and where it stops — the capability note verbatim, naming the
      zellij version the tests exercised, the four actions, the fact that the rows come
      from a pane Tervin opened rather than any attached pane, and the bound as zellij's
      missing protocol rather than as a Tervin gap.
- [ ] Open the row. The pane shows your zellij, with your own config and your own
      keybindings: it is your binary running, not a re-implementation of it.
- [ ] ⌘K in that pane offers **zellij: New tab**, **zellij: New pane**, **zellij: Rename
      tab**, and a **zellij: Go to tab …** row for each tab `work` has, every one of them
      hinting `session work`. Focus a pane that is not attached and reopen the palette:
      all of them are gone.
- [ ] In a plain shell pane, type `zellij attach work` and press Return: you are attached,
      and ⌘K offers none of the four rows. That is the note's own sentence, and the reason
      it names the route rather than the state — the session name is read off the pane's
      launch details, which this pane has none of.
- [ ] Run **New tab**: zellij's own tab bar gains one. Run **New pane**: the focused zellij
      tab splits. Neither typed anything into the pane — watch it while you do this, and
      the command never appears on any prompt, because it goes to zellij over its own
      socket rather than through the keyboard.
- [ ] Run **Rename tab**. The palette stays open and the query box becomes the answer box,
      under a sentence naming the session and saying the *focused* tab is what takes the
      name. Escape goes back to the rows with nothing sent. Then type `logs`, press Return,
      and that tab — and no other — is renamed.
- [ ] Reopen the palette: the **Go to tab** rows name the tabs as they are now, `logs`
      among them. Run the one naming a tab you are not on, and zellij's focus moves to it.
- [ ] Rename a tab to `two words`. zellij shows one tab named `two words`, not two tabs and
      not a tab named `two` — the name crosses as a single argument.
- [ ] Run **Rename tab** again and answer with `git push --force`. The approval sheet
      comes up, over the whole line — `zellij --session work action rename-tab 'git push
      --force'` — with the reason "Overwrites history on the remote." and a **low** risk
      chip. Both are true to what produced them and neither describes the rename: the
      shipped "Force push" rule matched inside the argument, which is deliberate because
      `sh -c 'git push --force'` has to be caught the same way. Press **Deny**: the rail
      says nothing was sent to zellij, and the tab keeps its name. Press **Approve once**
      on a second go and the tab is renamed to exactly that string.
- [ ] With that sheet up, answer it from the macOS notification banner or the menu-bar
      Deck instead of the sheet. The rename happens: an answer given where the window
      cannot see it still reaches the row that was waiting on it.
- [ ] `zellij kill-session work` from another terminal, then run any row: the notice rail
      carries zellij's own sentence about that session, and nothing in Tervin says the
      action ran.

## 1n. A character by name, typed at the cursor

*Largely automated.* `lib/unicode-table.test.ts` holds the table itself — the curation
rules, the budget and the search tiers — and `unicodepicker.dom.test.tsx` drives the
real chord through the real keymap into a real `Terminal`, reading back the exact bytes
`ptyWrite` was handed:
`enter_types_exactly_the_characters_utf8_bytes_and_never_a_carriage_return`,
`the_character_lands_where_typing_lands_which_is_the_shells_cursor`,
`a_click_on_a_row_types_it_exactly_as_enter_does` and
`searching_by_pasting_the_character_itself_finds_its_row_and_name`. The Tauri boundary
is where all four stop: no shell ever received those bytes and nothing drew the glyph,
which is the whole of what is below.

- [ ] With a pane focused, type `git commit -m "before` and leave the line unfinished.
      Press **⇧⌘U**. The picker opens over the well and the pane keeps its line.
- [ ] Search `em dash`. The row shows the character in your terminal face, its name, its
      group and `U+2014`. Press Return: the em dash is **at the cursor**, inside the
      quotes you were typing, and nothing ran. Finish the line and press Return
      yourself — that keystroke is the consent, as it is for every picker.
- [ ] Put the cursor in the middle of a line (Ctrl-A, then a few right arrows) and
      insert a character. It lands where the cursor is, not at the end of the line.
- [ ] Insert one into `vim` in insert mode. It arrives as typing arrives, because a PTY
      write is typing and there is nothing else it could be.
- [ ] Search for something the table does not carry — `snowman` — and the empty state
      says the table is a curated few hundred and names the system character viewer as
      the fuller tool. It does not pretend to be complete.
- [ ] Paste a character you already have into the search field. Its row comes back by
      name, which is the reverse lookup: *what is this thing*.
- [ ] Find a wide glyph in the list — a box-drawing or CJK entry. The names beside it
      stay in column: the glyph sits in a fixed 2ch slot, so a wide advance cannot push
      the rest of the row out.
- [ ] Escape closes the picker with nothing typed, and no stray Escape reaches the
      prompt underneath.

## 1o. How much scrollback each pane keeps

*Partly automated.* `settings.scrollback.dom.test.tsx` drives the real slider beside a
real `Terminal`: `shows_the_stored_value_and_a_change_round_trips_through_the_record`
takes the value back out through `appearanceFromStored`, so a setting that reached the
store and came back mangled would fail rather than revert quietly at next launch; and
`lowering_scrollback_reaches_a_live_pane_whose_oldest_rows_are_let_go` prints a marker,
drags the slider to the floor and watches the marker fall out of a buffer only the new
bound explains. Both bounds carry their reasoning at `SCROLLBACK_MIN` and
`SCROLLBACK_MAX` in `SettingsPanel.tsx`. What is left is the cost the ceiling is
reasoned from: memory, per pane, which nothing in this repository measures.

- [ ] Settings → **Appearance** → **Scrollback**. The label reads the current value with
      a thousands separator, and the slider moves in whole thousands between 1,000 and
      100,000. A fresh profile sits at 10,000.
- [ ] Drag it to the floor. In a pane, `seq 1 3000`, then scroll to the very top: the
      earliest line you can reach is around 1,960 — the thousand rows plus the
      screenful — rather than line 1.
- [ ] Set it back to 10,000 and run `seq 1 3000` again. Line 1 is there. **The change
      reached the pane that was already open**; you did not have to make a new one.
- [ ] Lower it while a command is still printing. The buffer trims as you drag.
- [ ] Quit and relaunch. The value is the one you left. *The round trip through the real
      database is the half no test takes.*
- [ ] Set it to 100,000, open a pane and fill it: `yes tervin | head -100000`. Read the
      app's memory in Activity Monitor before and after. The ceiling's own reasoning is
      about ninety megabytes for one full pane at eighty columns — if what you measure
      is far from that, the constant's comment is what is wrong, and it should be
      corrected rather than left standing.
- [ ] With that buffer full, press ⌘F and search for something near the top. It is
      found, and the window does not stall while it looks. *Find in terminal reads the
      whole buffer, which is the other half of what this setting costs.*

## 2. Blocks

*Partly automated at the base.* Every scenario that types into a pane asserts
that the command became a Block with the exact command text and exit code, so a
Block engine that stopped recording turns most of the suite red. What is left
here is everything a Block is *for*, which is a reading task: the panel, the
diagnostics, the search results.

- [ ] Each command becomes its own Block with the right command text, exit code
      and duration. *Automated for text and exit code; duration is read by eye.*
- [ ] A failing command (`python3 -m unittest`) shows a non-zero exit.
- [ ] A command with quotes and semicolons survives intact:
      `echo 'a;b' "c d"`.
- [ ] A large burst stays whole: `for i in $(seq 1 5000); do echo line-$i; done`
      then check both ends are present.
- [ ] Bookmark a Block. It survives a restart. *Tags are stored on a Block and
      searched over, and nothing in the interface writes one yet — so the tag filter
      in History has an empty vocabulary and nothing here to check. Notes now have a
      writer; the box below is it.*
- [ ] Open a Block in History and type a note into the field under its metadata —
      a word that appears nowhere in the command or the output. Press Return. The
      row shows the note under the command when it is closed again, and searching
      History for that word returns the Block. Quit and relaunch: both still hold.
      Then clear the field and press Return; the line goes, and the same search
      returns nothing. *Automated either side of the boundary — the round trip in
      `ui/src/components/blocks-note.dom.test.tsx`, the index in `block-engine`'s
      `a_note_makes_a_block_findable_by_a_word_it_never_printed` — but the two are
      joined only by a name, so surviving a real relaunch is read by eye.*
- [ ] With that Block still open, click the line number beside a line of its
      output, then shift-click a line three below it. The composer names the range
      it is about to annotate. Type a sentence and press Return: the three lines
      gain a 2px hairline down their left edge and the sentence appears under the
      last of them. Quit and relaunch, and open the same Block: the same three
      lines carry it. *Automated either side — the round trip through the IPC
      boundary in `ui/src/components/blocks-annotation.dom.test.tsx`, the storage
      in `block-engine`'s `an_annotation_survives_reopening_the_database` — with a
      real relaunch read by eye.*
- [ ] There is no way to annotate a region of live scrollback outside a Block, and
      that is deliberate rather than missing: a line number in a pane means a
      different line after any reflow or restore. The refusal and its reason are in
      `COMPETITIVE-SPEC.md` 3.6. **What to check is that nothing offers it** — no
      control on a pane, nothing in the palette.
- [ ] Searching History for a word that appears only in a region annotation returns
      the Block it is on. Delete the annotation and search again: the Block is gone
      from the results. *Automated in `block-engine`'s
      `an_annotation_makes_its_block_findable_by_a_word_the_command_never_printed`
      and `removing_an_annotation_takes_its_words_out_of_the_search_index`; what is
      manual is that the History search box reaches the same index.*
- [ ] Block search finds a command by its text.
- [ ] After a few commands with long output, `⌘↑` moves back one command per
      press and `⌘↓` forward, stopping at the oldest and newest rather than
      wrapping. *Automated over real xterm markers in jsdom; what is manual is
      how close the marker lands to the prompt against a real shell, since it is
      placed when the Block event arrives rather than when the OSC was written.*
- [ ] In a pane opened on a program rather than a shell — or a shell Tervin has
      no hook for — `⌘↑` says once that commands here are not being captured,
      and pressing it again does not stack a second notice.
- [ ] Run `docker run -it alpine sh` in a pane with a working hook, then press
      Return a couple of times. The status rail gains "no Blocks", whose tooltip
      and whose notice both name the command that is running and say no prompt
      marks have arrived from inside it. `exit` back to your own shell: both the
      notice and the rail entry are taken back — withdrawn, not dismissed, so the
      pane can say it again next time. *Automated in jsdom against the real event
      path; what is manual is that a real container shell produces the
      transition, which needs a container runtime no test may assume.*
- [ ] Open an SSH pane to a host that has no Tervin hook. The rail says
      "no Blocks" from the moment it opens, and its tooltip says what Tervin did
      — that it installed no hook because the pane was opened to run `ssh` — and
      not that Blocks are impossible, which nothing on this side can know. Once the
      remote prompt draws, the sentence is replaced by the one backed by bytes:
      `ssh …` is running and no prompt marks have arrived from inside it. On a host
      that *does* have the hook, the first mark takes the rail entry away instead,
      and no offer is ever raised.
- [ ] Open a shell from **Connections → Shells** rather than with ⌘T. The rail says
      nothing at all and Blocks form immediately. *(It used to say "no Blocks" with
      the tooltip "it was opened to run `/bin/zsh`, not a shell on this machine",
      which was untrue in both halves and argued against the one repair that would
      have worked.)*
- [ ] **With `$SHELL` set to bash**, quit Tervin, `chsh -s /bin/bash` or launch it
      from a bash login shell, and open a pane with ⌘T. Run `ls`: a Block forms with
      the command text and the exit code. Then check that the pane is still the
      login shell you asked for — `echo $PATH` matches a bash login shell started in
      Terminal.app, and anything your `.bash_profile` exports (`echo $EDITOR`, a
      version manager's shims) is there. *Tervin takes the `-l` off a bash launch,
      because a login bash reads no `--init-file` and would load no hook at all, and
      reproduces `/etc/profile` and your profile chain in the file it injects
      instead. That the four prompt marks arrive is automated against real bash in
      `crates/shell-integration/tests/real_shells.rs`
      (`a_login_bash_pane_reports_all_four_prompt_marks_and_a_whole_command`), and
      that the profile chain runs is automated there too, against a scratch `$HOME`
      — what no test can check is **your** `.bash_profile`, which is the file most
      likely to notice.*
- [ ] In that same bash pane, run `shopt -q login_shell; echo $?`. It prints `1`,
      and `echo $0` does not begin with a dash. *Stated rather than hidden: these
      are what dropping `-l` costs, along with `~/.bash_logout` not running when the
      pane closes. If a prompt framework of yours keys on either, this is where it
      will show.*

### Installing the hook on a remote host

*The offer, the three answers and the memory are automated in jsdom
(`ui/src/app.remote-install.dom.test.tsx`), and what the install text does is
automated against a real filesystem and typed at real zsh, fish and nushell
prompts (`crates/shell-integration/tests/remote_install.rs`). The join between
the halves is automated too, against a throwaway `sshd` on a loopback port
(`crates/tervin-app/tests/blocks_over_ssh.rs`,
`a_block_forms_at_a_prompt_reached_over_a_real_ssh_connection`): the real
install script places the hook, `LC_TERVIN` crosses through `AcceptEnv`, and
Blocks close over the real connection with the far side's exit code and the
host its hook reported. **What nobody has yet run is this against a genuinely
foreign host** — loopback cannot vary the sshd build, the login chain, the
latency, or the hostname (the test has to seed one; a real far side would not),
so the boxes below are what remains manual. Until they are ticked, that is the
honest status of the feature.*

- [ ] From a pane with a working hook, type `ssh <a host with no Tervin hook>`.
      Within a moment of the remote prompt appearing, a sheet asks whether to
      install the hook there. It names the command that is running, and if
      `~/.ssh/config` expands the alias it says so and attributes it to the file.
- [ ] The sheet asks which shell that prompt runs, because nothing on this side
      can see it. Pick one: the two destination paths and the whole script appear,
      and **Install** stops being disabled. Read the script — it is the text that
      will run, not a description of it.
- [ ] Press **Not now**. Nothing at all is typed into the pane: the remote prompt
      is exactly as you left it, with no partial line on it.
- [ ] Do it again and press **Install**. One line goes in and runs; the pane shows
      `tervin: hook at …, loaded from …`. Run `ls`. **No Block forms, and the rail
      still says "no Blocks"** — which is what the sheet said would happen before you
      pressed it, and what the notice repeats after. The shell at that prompt read
      its startup files before the script ran, and the loader the script wrote
      returns on its first line until the connection carries `LC_TERVIN`. Anything
      else here is a bug in the copy, not a bug in the install.
- [ ] `exit`, then `ssh -o SendEnv=LC_TERVIN <the same host>`. **Now a Block forms,
      and its host is the remote one rather than this machine.** The "no Blocks" rail
      entry and its notice are withdrawn by that first prompt mark. *(A hand-typed
      `ssh` carries nothing of this machine's environment, which is why the flag is
      needed here and not in the step below.)*
- [ ] Do the same through the app instead: ⇧⌘O, open that host as an SSH pane.
      Tervin's own `ssh` passes `-o SendEnv=LC_TERVIN`, so **Blocks form from the
      first prompt with nothing extra typed**. On a host you have *not* installed on,
      that pane instead reaches "no Blocks" on its own and raises the same install
      sheet — with no local pane and no retyped `ssh` involved.
- [ ] Go to **History**. A host control is now in the filter row — it was absent
      before, because a machine with only local Blocks has nothing to choose
      between. Pick the remote name: only the commands that ran there remain, and
      each row carries the host as a chip. Local rows carry none, since a chip
      saying `local` on every Block would say nothing. *The filter, the vocabulary
      and the threshold are automated (`ui/src/components/history.host.dom.test.tsx`
      and `store::host_tests`); what is manual is that a real remote Block records a
      real host name rather than this machine's.*
- [ ] `exit`, `ssh` back to the same host, and you are not asked again — the
      answer is remembered per host. Settings → Shell integration lists it.
- [ ] In Settings, press **Uninstall** on that row: the removal script is shown
      with a Copy button, and Tervin does not open a connection to run it. Copy it,
      paste it at a prompt on that host, and the fenced block leaves the startup
      file while the rest of the file is untouched.
- [ ] Press **Forget** on the row, `ssh` back, and the question is asked again.
- [ ] Answer **Never for this host** once, and it is never asked again for that
      host — including from a second pane and after a restart.
- [ ] `docker exec -it <container> sh` in a pane: the "no Blocks" sentence appears
      and **no offer does**. Tervin ships no hook for `sh`, so installing one for
      another shell would not make that prompt report anything.
- [ ] `docker exec -it <container> bash`, on a container that has bash. The offer
      appears, and the file it names is `$HOME/.bashrc` — not `.bash_profile`, which
      an interactive non-login bash never reads. Install, `exit`, then
      `docker exec -e LC_TERVIN=1 -it <container> bash`: **Blocks form in the
      container.** Without the `-e` they do not, and the sheet said so before you
      agreed to it. *(Which file a non-login bash reads is automated against a real
      `bash -i` in
      `a_container_install_lands_in_the_file_the_container_shell_reads_and_a_login_one_does_not`;
      nothing in this repository starts a container, so the `-e` half is only checked
      here.)*
- [ ] `ssh <host> bash -c 'sleep 5'`, or `docker exec -it <container> bash -c 'ls'`:
      **no sentence and no sheet at all.** The command runs and hands the prompt
      straight back, and a modal question about a host nobody is sitting on used to
      appear for the length of it — and stayed after the command finished.
- [ ] `kubectl exec -it <pod> -- sh`: the sentence appears, names the pod, and again
      no offer does. A pod's filesystem is gone at the next restart, so an install
      there would be a promise about a machine that will not exist. *The refusal is
      automated (`is_not_offered_where_writing_a_startup_file_would_be_the_wrong_answer`)
      and so is reading the pod out of the command line
      (`kubectl_exec_into_a_pod_is_a_cluster_handoff`). Nothing in this repository
      has ever run `kubectl`, so what a real pod prompt does is only checked here.*
- [ ] `sudo -i`, then Return a couple of times: the sentence appears and no offer
      does. The startup file there belongs to another account, not to the person
      answering the question. *Automated in the same two places
      (`sudo_is_a_handoff_only_when_it_ends_at_a_prompt`).*
- [ ] From a hooked pane, run `ssh <host> uptime` — something that runs elsewhere
      and comes straight back. **One ordinary Block forms**, with the output and the
      exit code, and nothing is said about integration at all: the local shell kept
      its prompt and its hook throughout. This is the case a stricter detector would
      get wrong, and getting it wrong means a sheet asking to install a hook on a
      host you were not going to sit on. *Automated as far as the command line
      (`ssh_running_one_remote_command_leaves_the_local_prompt_in_charge`); that a
      real round trip still produces exactly one Block is this box.*

### Port forwards from a host's stanza

*The parser (all three keywords, accumulation across matching blocks), the
transport (`ssh -L` carrying bytes through a throwaway loopback `sshd` and the
port closing when the child is killed), and the product's own invocation (a
`LocalForward` declared in the config, opened by `ssh -N` with no forward flags)
are automated in `crates/session-manager/src/ssh.rs` and
`crates/session-manager/tests/real_ssh.rs`; the registry that holds the children
is proven against real processes in
`crates/tervin-app/src/connection_profiles.rs`. What is manual is everything a
loopback cannot vary — a genuinely foreign host, and the two forward kinds the
automated tests parse and list but do not exercise, which they say plainly.*

- [ ] Declare `LocalForward 8080 localhost:80` under a real host in
      `~/.ssh/config` and press **Rescan** in Connections. The stanza's row shows
      the declaration in the config's own words, and **Start forwards** hovers to
      the exact command: `ssh -N -o ExitOnForwardFailure=yes <alias>`.
- [ ] Press **Start forwards**. The line says ssh is running with a pid `ps`
      confirms, and `curl localhost:8080` reaches the far side's service. The row
      claims the process, not the tunnel: cut the network and within a couple of
      seconds the row goes amber with ssh's own words instead of staying green.
- [ ] Press **Stop**. The pid is gone from `ps` and `curl localhost:8080` is
      refused — the forward died with the process, not with the panel.
- [ ] Add a `RemoteForward` and a `DynamicForward` to the same stanza: both are
      listed, and one Start opens all of them on the one connection. Check the
      remote end for the remote forward and point a SOCKS client at the dynamic
      port. *Parsed and listed by the automated tests, exercised only here.*
- [ ] Start forwards on a host whose key the agent does not hold. The child has
      no terminal to ask on, so it exits, and the row shows ssh's own sentence —
      not a spinner, and not a running claim.
- [ ] Start forwards, then **quit Tervin** (⌘Q) rather than pressing Stop. The pid
      is gone from `ps` and `curl localhost:8080` is refused. Relaunch and press
      **Start forwards** again: it comes up, rather than dying with "Address
      already in use". *A tunnel is asked for through a window, and a window that
      is gone cannot be asked to stop it; the orphan used to hold the ports and
      make the next launch's Start present a working tunnel as a failed one.
      `quitting_kills_the_forward_children_rather_than_leaving_them_to_launchd`
      proves the kill against real children — what is manual is that the run
      loop's Exit actually arrives when a person presses ⌘Q.*
- [ ] `ssh` to a hooked host, run two commands, come back to Connections. The
      host's row now offers **history**, and clicking it lands on History
      filtered to that machine: its commands only, the host control naming it,
      and clearing the control bringing everything back.
- [ ] The SSH hosts hint ends with the SFTP sentence — Tervin launches your own
      ssh and does not transfer files; use sftp or scp, which obey the same
      config — and `sftp <alias>` in a pane does work against the same stanza,
      which is what makes the sentence an instruction rather than an apology.

### Loading the hook into a second shell in the same pane

*Automated end to end against a real second zsh in
`crates/tervin-app/tests/blocks_end_to_end.rs`
(`a_nested_zsh_forms_blocks_again_once_the_hook_is_re_emitted_into_it`), and which
shells lose the hook at all is measured against real binaries in
`crates/shell-integration/tests/real_shells.rs`. What is manual here is the sheet
and the keyboard.*

- [ ] Type `zsh` in a pane with a working hook and press Return a couple of times.
      A sheet asks whether to load the hook into it. It shows **one line**, not a
      script, and the path in it is on this machine — an absolute path, not one
      beginning `$HOME`. It says nothing is installed and no file is written.
- [ ] Press **Load the hook here**. That line goes in and runs. Run `ls`: a Block
      forms, with the command text you typed and the right exit code, and the
      "no Blocks" rail entry is withdrawn.
- [ ] `exit` back to the first shell and type `zsh` again. You are asked again —
      nothing was recorded, because nothing was installed. Settings → Shell
      integration has no row for it.
- [ ] Do it once more and press **Never for this shell**. Type `zsh` again: no
      sheet. Settings → Shell integration lists it as a `shell` row with **Forget**
      and no Uninstall, because there is nothing to uninstall.
- [ ] In a pane whose own shell is **bash**, type `sh` and run `ls`. **A Block forms
      and no sheet appears**: a bash pane's hook arrives through `$ENV`, which every
      child inherits, and `sh` on macOS is a bash in POSIX mode that reads it. Type
      `bash` there instead and both the sentence and the offer appear, because
      `--init-file` is an argument and a child never sees one. *Both halves are
      measured against the real binaries by
      `a_nested_sh_still_reports_and_a_nested_zsh_does_not`, which is also where the
      zsh answer above comes from. `Shell::hook_reaches_a_nested_shell` records all
      five shells and is worth reading before assuming any of this generalises —
      the mechanism differs per shell, so `sh` inside a **zsh** pane is a different
      question and nothing has measured it.*
- [ ] With `nu` installed, type `nu` in a pane with a working hook and run something.
      **Blocks still form and no sheet appears**: nushell draws its own prompt marks,
      and there is no one-line offer to make because its `source` resolves at parse
      time. Then read what those Blocks say they ran — the part that adds the exact
      command line is Tervin's hook, and it does not load in there. *The signals are
      measured, from a nushell pane, by
      `a_nested_fish_finds_the_hook_again_and_a_nested_nushell_is_stopped_by_its_own_guard`,
      where the cause is the hook's own guard being inherited: in nushell `$env` is
      the environment. Started from a zsh pane it is a plainer story — the autoload
      directory was never in that environment to begin with. **Nothing has read the
      Block row either produces**, so what the command column shows is an open
      question, and this box is where it gets answered.*
- [ ] Type `nvm use 20`, or activate a virtualenv, in a pane with a working hook.
      **Nothing is offered and nothing is said**, and Blocks keep forming: those
      change the shell that is already running, so the hook that is loaded stays
      loaded.
- [ ] Type `nix-shell`: the "no Blocks" sentence appears and no offer does. The
      command line names no shell, and picking one for you would be a guess about
      what is at that prompt.

- [ ] Run `sleep 30 && echo done`, open a second tab, and switch to it. The first
      tab's dot turns teal within a second and its tooltip names the command; the
      command is still going when you switch back, rather than having been killed
      by leaving. *Automated in jsdom against the real event path; what is manual
      is that a real `sleep` survives, which no test in the UI lane can observe.*
- [ ] While it runs, go to **History**. A "Running" group sits above the finished
      Blocks with the command and a counter that ticks; the header says
      "N blocks · 1 running". When it completes, the row moves down into the
      finished list, and the first tab's dot goes from teal to a full-strength green
      whose tooltip reads `Finished (succeeded): sleep 30 && echo done`. Switch to
      that tab: the dot drops back to the dimmed resting green. Run
      `sleep 5; exit 1` the same way and the mark is red instead.
- [ ] With `sleep 30` still running, `kill -9` the pane's shell from another
      terminal. The running row and the tab mark both clear — the command is not
      left pinned as running for the rest of the session.
- [ ] Open eight or ten tabs, each with a pane, and watch for a renderer notice.
      Every tab's terminal is mounted now, so each holds a WebGL context and a
      browser drops the oldest somewhere around sixteen; a pane that loses one
      falls back to the DOM renderer and stays correct. *Not automated: jsdom has
      no GPU, and the fallback ladder is pinned to `dom` there.*

## 3. File explorer

*Not automated from the desktop lane, and not for a reason of principle: nobody
has written it yet. The tree, the file view and the refresh behaviour all cross
IPC and could be driven from there. Each half is unit-tested on its own side —
the ignore rules against real `git init` repositories in `crates/file-index`,
the withholding in `ui/src/components/explorer.ignored.dom.test.tsx`, and the
per-directory read, the children cache and the collapse in
`ui/src/components/explorer.expand.dom.test.tsx`, which answers `fsListDir` per
path rather than with one listing. So what is left below is the joint: both
halves meeting over IPC in a running window, against a repository nobody wrote
for the test, and a colour only an eye can judge.*

- [ ] **⇧⌘E** opens the column and ⇧⌘E closes it again. Press it with a pane focused
      rather than with the chrome: the binding is global, which means it is resolved
      inside a pane too, and a pane holding the keyboard is where a chord is most
      easily lost. Settings → Appearance reads the same state either way round, and
      the palette's **Toggle file explorer** row prints the same chord. *The column
      predates the chord — until spec 29 the only route to it was that Settings row, a
      mouse route to chrome in a keyboard-first product. `palette.sources.dom.test.tsx`
      holds the chord the palette prints; nothing in this repository presses it.*
- [ ] The tree shows the testbed, including `src/` and `docs/`.
- [ ] The column's edge drags, and the column follows the pointer the whole way — not
      back to where it started. Take it out to its widest and in to its narrowest, then
      put it somewhere in between and relaunch: it comes back where you left it.
      *Reported as "file explorer pane cannot resize"; it had an edge and the drag went
      nowhere. `ui/src/app.resize.dom.test.tsx` proves the arithmetic against stubbed
      boxes, and the persistence is a settings write nothing here reads back.*
- [ ] Put the explorer on the right in Settings → Appearance and drag it again. Moving
      the pointer *right* makes the column narrower. *The mirrored case, and the one
      place a sign error hides.*
- [ ] A full-height column shows around thirty entries rather than fifteen, no line
      runs under any row, and the indentation is what tells you the nesting. *The
      numbers are pinned in `ui/src/design/components.test.ts`; whether thirty rows at
      that density are comfortable to read is a judgement only an eye makes.*
- [ ] Each row carries a folder or a sheet in the row's own ink, never a colour of its
      own — and an *empty* directory, which draws no disclosure triangle, is still
      legible as a directory. *An ignored entry's mark is as quiet as its name.*
- [ ] The **Open** button on a markdown row is not there until the pointer is on the
      row, the keyboard is in it, or it is selected — and the name beside it does not
      move when the button appears.
- [ ] Clicking a file types its path into the focused pane. It does not open
      anything — that is the behaviour, not a gap.
- [ ] Clicking `src/` opens it and reads only that directory: the triangle turns
      down, its files appear one level in, and nothing below any other directory
      moves. Clicking it again closes it and takes everything under it — not
      just its own children — off screen.
- [ ] `__pycache__/` is on disk — §1's `python3 -m unittest` put it there — and
      the tree does not list it: entries git ignores are withheld until asked
      for.
- [ ] **Ignored** in the header lists it, drawn quieter than its tracked
      neighbours, and pressing the button again withholds it. The choice
      survives a relaunch the way Dotfiles does.
- [ ] Point a window at a repository with a heavyweight ignore file — Tervin's
      own checkout will do, and this is the one place its size is the point —
      and the tree stays readable: `target/` and `node_modules/` are absent
      until **Ignored** asks for them.
- [ ] Files changed outside Tervin appear without a manual refresh, or refresh
      does what you expect.
- [ ] `scratch.txt` (untracked) and `src/inventory.py` (modified) are both
      visible and distinguishable.

- [ ] Open the Plan surface with no Thread selected, then with a Thread that has
      proposed nothing. Both read as an empty surface — the sentence sits in the middle
      of the space rather than in the top-left corner — and neither looks like a plan
      that happens to be short. *`surfaces.saywhat.dom.test.tsx` asserts the placement;
      whether it reads as empty is a judgement only an eye makes.*
- [ ] Hover the inspector's close button, then close the inspector while the pointer is
      still on it. No "Close the inspector" tooltip is left painted over the surface
      underneath. *Reported in the same screenshot as the empty Plan surface and
      **not fixed here**: a native tooltip is drawn by the engine, nothing in the DOM
      records that one is open, and no test in this repository can see it. If it does
      persist, that is a finding about this WebKit and the fix is to stop using a
      `title` on that control — which costs the hover hint, so it is a trade to make
      with the answer in hand rather than before it.*
- [ ] Press **Hand off** on a Thread that has done some work. The notice says a briefing
      is in the composer, what it carries, that it was copied rather than summarised, and
      that nothing has been shared. Read the composer: it is prose with headings, not a
      data structure. Nothing reaches any agent until you press Send.
- [ ] Open **Tasks** in a repository that has a `.tervin/` directory. The line above the
      list names that repository, says Tervin runs none of its sequences, and says which
      of the three kinds of row Tervin itself started.

## 3b. Reading a document

*Automated as far as a jsdom tree goes — `ui/src/components/markdown.dom.test.tsx`
renders this repository's own `README.md` and a hostile document, and asserts the
tree holds no `script` node, no `img`, and no `href` at all. What it cannot see is
what the WebView actually draws, which is the whole of what follows.*

`docs/RENDERING.md` in the testbed exists for this section. It carries every
construct the viewer has to refuse as well as the ones it renders.

- [ ] `README.md` in the tree has an **Open** control beside it; `src/widget.py`
      has none.
- [ ] Open renders the document. Prose is comfortably readable at arm's length,
      code is monospace, and the table has its own horizontal scrollbar rather
      than widening the panel.
- [ ] In `docs/RENDERING.md`: the `<div align="center">`, the `<img>` and the
      `<script>` tag are all on screen **as text**. Nothing is missing and
      nothing is drawn.
- [ ] The tracking pixel does not load. The markdown one is named in its place;
      the HTML one is on screen as its tag. Confirm with Network in the
      inspector that no request left the machine for either.
- [ ] "one that will not open" is not a link, and the reason beside it names
      `javascript:`.
- [ ] "the notes" opens `NOTES.md` in the same panel and **Back** returns.
- [ ] "the project" opens `example.com` in your browser, not in this window.
- [ ] "this section" moves the panel to the heading rather than doing nothing.
- [ ] Escape closes the panel, and the pane underneath has the keyboard back.
- [ ] Point it at something that is not a document — copy a `.png` into the
      testbed and open it through the viewer's own link path — and confirm the
      refusal says the file is not text rather than showing replacement
      characters.

## 3c. Universal search, at speed and against real history

*Measured as far as a machine can measure it.
`crates/tervin-app/tests/universal_search.rs` prints what one query costs across every
store and `docs/PERFORMANCE.md` publishes the figures; `search.universal.dom.test.tsx`
and `search.filters.dom.test.tsx` assert what the rows do. Two questions are left, and
neither is a question about correctness: whether a number that has been measured is
**felt**, and whether a list that is provably grouped is **readable**. Both need history
behind them, so this is the one section to run against a checkout you have actually
worked in rather than the testbed — `scripts/testbed.sh` makes exactly one commit and no
Blocks at all, and every answer below would be yes against it.*

**The one-character hitch, which is the number this pass exists to check.**

- [ ] Open a project with real history: Blocks in the thousands, a repository with
      hundreds of commits, an index in the tens of thousands of files. `⇧⌘F`, then type a
      single character and stop. The published cost of that one query is **55.83 ms**
      (`docs/PERFORMANCE.md`, Universal search), two thirds of it the commit source and
      most of that two `git` processes merely starting.
      Say what you saw: a list that arrives late and complete, or a pause you notice and
      wait through. There is no right answer to tick — the cost is measured and the
      perception is not, and this box is the only place the second one is recorded.
- [ ] Type a whole word without pausing. Nothing is asked until you stop, which is the
      140 ms debounce: the list catching up in one step after your hands do is right, and
      a list redrawing three times while you type is not.
- [ ] Do the same in a directory that is **not** a repository. It should be visibly
      faster, and the Commits group should say so — *"… is not a git repository, so there
      are no commits to search"* — rather than reading as no matches. If it is not
      faster, the git subprocesses are being paid for somewhere they cannot help.
- [ ] `⌘K` in the same project, and type one character. Per keystroke the palette asks
      one store rather than four — everything else it draws was read when it opened — so
      it should be the faster of the two. If it is not, that is the file index, and it is
      the number `docs/PERFORMANCE.md` corrected upward rather than down.

**Whether the grouped list is readable at the speed you would actually read it.**

- [ ] Type something that matches in several stores at once — a word that is in a command
      you ran, in a file path, and in a commit subject. Read the result once, at reading
      speed, without going back over it. Then say which group each of the first five rows
      came from. Getting that wrong is the finding; the groups are correct either way.
- [ ] The groups are drawn in a fixed order and never sorted against each other, because
      an FTS5 rank, a fuzzy score and a commit date are not comparable numbers. Judge
      whether that reads as deliberate or as arbitrary — the row you want being third
      from the bottom of a screen you did not scroll is the failure mode.
- [ ] A group at its limit says "the most asked for" rather than an exact total, and a
      group that was searched in full but found nothing says what it searched. Confirm
      you can tell those two apart at a glance, and that a group nothing looked in reads
      as neither.
- [ ] Open a dozen panes across several tabs, put different output in them, and search.
      The Scrollback group walks 2,000 lines of each and says so. Judge whether its rows
      name their tab and pane well enough to tell two shells in the same project apart —
      this is the one source with no measured cost anywhere, so how it feels is all there
      is.

## 4. Git

*Not automated here, though the fixture makes it cheap to add:
`project-fixture.e2e.ts` already asserts the branch, the head commit and the
dirty files over real IPC. Staging, hunk staging and committing from the
interface are unwritten rather than unwritable.*

The testbed is committed once and then dirtied on purpose, so this has content.

- [ ] Branch and clean/dirty state are correct.
- [ ] `src/inventory.py` shows as modified with a real diff; `scratch.txt` as
      untracked.
- [ ] Stage, unstage, and stage a single hunk.
- [ ] A commit made from Tervin appears in `git log` with the right author.

## 4b. The project's committed `.tervin/`

*Not run at the time of writing. The listing, the per-row status, the parse
error and the consent round trip are all covered by tests — `surfaces.dom.test.tsx`
for the panel, `commands.rs` and `state.rs` for the payload and the stored answer
— but none of those open a project in a window, which is the claim this section
makes.*

`./scripts/testbed.sh` writes a `.tervin/` and commits it, because "it arrived
with the clone" is the whole situation the question exists for. It holds four
workflows, a notebook with runnable cells in it, a `commands.toml` and one
workflow that does not parse.

- [ ] Open `~/tervin-testbed` as the project. **Nothing opens on top of the
      window.** A directory of somebody else's commands must not be able to put a
      dialog in front of you, and it must not run.
- [ ] The notice rail says the directory is there, names how many files and
      commands it holds, and says nothing in it is enabled.
- [ ] The palette's "Project directory" row opens the panel. Every file is
      listed with its command lines in full, and every row reads
      `found · not enabled`.
- [ ] `broken.yaml` is listed with the parser's own message, line and column
      included, rather than being left out.
- [ ] Nothing has run: no Block was created, and no pane has a command on its
      prompt.
- [ ] Enable it. The rows read `enabled`, and the notice comes off the rail.
- [ ] Edit any command in `.tervin/` on disk, then reopen the panel. It says the
      files have changed since you enabled them and the rows read
      `found · not enabled` again.
- [ ] Withdraw. The rows go back to `found · not enabled` and the sentence
      returns to the rail.

## 4c. Running a committed workflow

*Not run at the time of writing. `components/workflows.dom.test.tsx` drives the
whole route — the row, the fill form, the rendered lines, three Blocks, and a
halt on the failing step — against a real `TerminalPane` and the real step
runner, with only the Tauri boundary replaced. What it cannot do is put the
commands in front of a real shell, which is what this section is for.*

The testbed's `.tervin/workflows/` holds `checks.yaml`, whose middle step exits 3
on purpose, beside `release.yaml` and two workflows in Warp's own published
format — one of them, `delete-branch.yaml`, a single `command:` that is two shell
lines.

- [ ] With `.tervin/` **not** enabled, the palette's "Workflows" row opens the
      panel, lists the workflows, and offers no way to start one. The reason is
      on screen and "Open Project directory" goes to where it can be answered.
- [ ] Enable the directory. The rows become selectable.
- [x] Type a workflow's own name into the palette. The row is under **Workflow**
      with its command-line count beside it, and pressing it opens the review
      screen with the lines on it — the pane's command line stays empty and
      nothing is submitted. *(automated:
      `components/palette.workflows.dom.test.tsx`, which asserts `pty_write` was
      never called while Run sits enabled on the screen the row opened.)*
- [ ] `checks.yaml` reads `3 steps`; the Warp file reads
      `Warp format · one command`, not `1 step`.
- [ ] Choose `checks.yaml`. The review screen lists all three command lines in
      full, in order, before anything is submitted.
- [ ] Run it. Step 1 and step 2 each produce a Block in the focused pane. **Step
      3 never reaches the prompt** — the pane's command line stays empty — and
      the panel and the notice rail both say the run stopped at step 2 of 3 and
      that the step after it was not submitted.
- [ ] Run `release.yaml` and leave `version` empty. The review screen shows
      `{{version}}` still standing in the command and names it as unfilled; the
      step fails at the prompt rather than tagging with an empty name.
- [ ] Fill `version` in and run it: the line in the pane is character for
      character the line the review screen showed.
- [ ] Run `delete-branch.yaml` with any values in a pane running **zsh**. The two
      lines arrive as **one** command — one Block, whose command in the Blocks
      panel is both lines — rather than as two Blocks, and there is no `[200~`
      anywhere on the prompt. It will fail on a testbed with no such remote; what
      is being read here is how many commands were submitted, not the exit code.
      *(`crates/shell-integration/tests/real_shells.rs` measures the same thing
      against real zsh and bash; what it cannot see is the pane.)*
- [ ] Run it again in a pane running a shell with bracketed paste off — `docker
      run --rm -it alpine sh`, or `/bin/bash --norc` on macOS. **Nothing is
      submitted**: the panel says the step is 2 command lines, that the program
      has not turned bracketed paste on, and that they would arrive as two
      separate commands.
- [ ] Edit a workflow on disk mid-session and open the panel again. Nothing can
      be started until the directory is enabled again.
- [ ] Run a workflow in a pane sitting on an SSH host with no shell integration.
      Nothing is submitted, and the panel says the pane cannot report what a step
      did.

## 4d. Notebooks

*Not run at the time of writing. `components/notebook.dom.test.tsx` drives
authoring, a cell run, the save and the reopen against a real `TerminalPane` and
the real step runner; `crates/block-engine` round-trips the file format through
real files and `crates/tervin-app` proves the gate and the run resolution against
a real store. What none of them can do is show the file to `git diff`, which is
half the argument for the format and is what this section is for.*

The testbed's `.tervin/notebooks/onboarding.md` holds all four states: a cell
recorded against `blk_from_another_machine` (a Block this machine has never had,
which is what a notebook that arrived with a pull looks like), a cell nobody has
run, a fenced example that is **not** a command, and prose in between.

- [ ] The palette's "Notebooks" row opens the panel and lists `onboarding.md`
      with a count of its **commands**, not its paragraphs.
- [x] Type the notebook's own title into the palette. The row is under
      **Notebook** with its cell count beside it, and pressing it opens the
      document — no cell runs. *(automated:
      `components/palette.workflows.dom.test.tsx`, which asserts neither
      `notebook_plan` nor `pty_write` was called.)*
- [ ] Open it with `.tervin/` **not** enabled. The whole document is readable —
      reading a document is reading — and Run refuses with the reason on screen.
- [ ] The `rm -rf build/` fence is prose. It is not a cell, has no Run beside it,
      and is not counted among the commands anywhere.
- [ ] The first cell says it ran, when, and that it exited 1, and says the Block
      is not in this machine's history. It does **not** say "aged out": Tervin
      cannot tell retention from somebody else's commit.
- [ ] The second cell says nothing about a run at all, which has to read
      differently from the first.
- [ ] Enable the directory, then run the second cell. One Block appears in the
      focused pane; the panel says the run is not in the file until you save.
- [ ] `git -C ~/tervin-testbed diff` is clean until you press Save.
- [ ] Save, then `git diff` again: the change is a `tervin-run` block of five
      readable lines under that cell — a Block id, a time, an exit code, a status
      and the command. **No output is in the diff.**
- [ ] Reopen the notebook. The run you just made resolves against its Block and
      shows what the command printed, read out of the history rather than the
      file.
- [ ] Open the same file in your own editor. It is ordinary markdown: headings,
      paragraphs, fenced commands.
- [ ] Set the history retention low enough to drop that Block, then reopen the
      notebook. The cell now reads like the first one did — recorded, with no
      output available — rather than as never run.

## 4e. Export to a file

*Partly automated. `commands.rs` writes real files to real destinations and
proves the contents and the three refusals; `components/export.dom.test.tsx`
proves the two panels never say share, link, publish, upload or cloud. What
neither can do is open a real save dialog, or read the exported file the way
somebody who was sent one would.*

- [ ] In Workflows, "Export to a file" opens the system save dialog with the
      file's own name already in it. Cancel it: nothing is written and the panel
      says nothing.
- [ ] Export it. The panel names the path it was written to, and
      `diff <that file> ~/tervin-testbed/.tervin/workflows/checks.yaml` is empty —
      comments and key order included.
- [ ] Export a workflow with `.tervin/` **not** enabled. It still works: consent
      gates a command line reaching a prompt, and this is a copy of a file you
      can already open.
- [ ] Open `onboarding.md` and export it with "Include what each run printed"
      **off**. The file is the committed document, and `grep` finds none of what
      any run printed in it.
- [ ] Export it again with that box **ticked**. The added section is at the end,
      under a heading, and above the output is Tervin's own sentence saying it
      put it there and that the committed notebook holds none of it. The run
      whose Block this machine never had is named there too, with no output —
      not silently missing.
- [ ] Nothing on either panel offers a link, an account, or anywhere to send the
      file. The only thing an export produces is a path.

## 4f. A `.tervin/` you wrote yourself

*Not run at the time of writing. This is the verification line of
`docs/v1/specs/06-workflows.md` — create `.tervin/`, reopen, confirm nothing ran,
then run a workflow and confirm the Blocks — and it is deliberately not the pass
§4b makes. That section, like §4c, starts from the directory
`./scripts/testbed.sh` commits, which is the case that matters most and is also
the case Tervin was developed against. Here the files are ones you wrote a
minute ago, so you know exactly what should appear and what should not, and the
consent digest covers bytes this machine has never seen before. It is also the
only place a person sees the "no `.tervin/` at all" state, which is what most
projects will be.*

Work in a scratch directory rather than the testbed, because the testbed already
has one committed:

```sh
mkdir -p ~/tervin-scratch && cd ~/tervin-scratch && git init -q
```

- [ ] Open it with the palette's **Open a different project**. The notice rail
      says nothing about a project directory, and the palette's "Project
      directory" row reads `this project has none`. Opening it explains what one
      *is* rather than showing an empty list: absent is not broken, and neither
      is it something to warn about.

Now write a workflow by hand, with Tervin still open. Two steps, both succeeding,
whose output you can predict:

```sh
mkdir -p ~/tervin-scratch/.tervin/workflows
cat > ~/tervin-scratch/.tervin/workflows/hello.yaml <<'EOF'
name: Two steps
description: Both succeed. Written by hand, so you know what should come back.
steps:
  - name: Say where we are
    command: pwd
  - name: Count the files
    command: ls -1 | wc -l
EOF
```

- [ ] Quit Tervin and open it again on that project. **Nothing opens on top of
      the window.** One sentence appears on the notice rail: the directory, `1
      file`, `2 commands`, that nothing in it is enabled and that nothing has
      run, and where to read it.
- [ ] **Nothing ran.** ⌘R lists no `pwd` and no `ls -1 | wc -l`, the Blocks panel
      has neither, and every pane's command line is empty. This is the claim the
      whole consent question exists for, so check it rather than assume it.
- [ ] Open Workflows from the palette *before* enabling anything. `Two steps` is
      listed with both command lines in full and cannot be started, with the
      reason on screen.
- [ ] Enable the directory in the Project directory panel, then run `Two steps`
      in a pane. **Two Blocks, in order** — the first printing the directory the
      pane is in, the second a number — and the panel says the run finished
      rather than leaving it in flight.
- [ ] `cat ~/tervin-scratch/.tervin/workflows/hello.yaml`. It is byte for byte
      the file you wrote: running a workflow records nothing back into it. A
      notebook you press Save on is the only thing in `.tervin/` Tervin writes
      (§4d), and it writes no output there either.
- [ ] Add a *second* file — copy `hello.yaml` to `again.yaml` and give it a
      different `name:` — then reopen the panel. It reads `found · not enabled`
      again. Not a repeat of §4b's box, which edits an existing command: the
      point here is that adding a file is not the safe half of a change. The
      answer was recorded over the bytes you were shown, and these are not those
      bytes.
- [ ] Delete `~/tervin-scratch/.tervin` entirely and reopen the panel. It reports
      the project as having none, and the sentence comes off the rail rather than
      staying up describing a directory that is gone.

## 4g. A trigger that hands a failure to an agent

*Not run at the time of writing. This is the verification line of
`docs/v1/specs/07-triggers.md` §07.4 — a failing test run starts a Thread
carrying the failure, and the Thread names what was attached — and it is manual
for two reasons a test cannot cover: it needs a real agent account behind the
Thread, and it is the one path in Tervin that sends text to a provider with
nobody watching. The refusals are the point of the section as much as the
success is. The spec writes the command as `cargo test`; the testbed's suite is
stdlib `unittest`, so the pattern below is the one that suite really prints.*

Both triggers could be written in **Settings → Triggers** (section 4i below), and
the SQL is kept instead because it seeds the pair in one go and leaves this
section testing 07.4 rather than the panel. `workspace.sqlite3` lives in Tervin's data directory,
which Tervin resolves at runtime and this page deliberately does not write down;
`dirs::data_dir()/tervin` is where `crates/tervin-core/src/paths.rs` puts it.
**With Tervin closed**, and with `~/tervin-testbed` as the project:

```sh
db="$YOUR_DATA_DIR/tervin/workspace.sqlite3"
sqlite3 "$db" <<'EOF'
INSERT INTO kv(key, value) VALUES ('triggers.global', '[
  {"id":"t-fail","name":"Test failure","pattern":"^FAILED \\(",
   "enabled":true,"source":"global",
   "actions":[{"action":"notify"},
              {"action":"start_thread",
               "prompt":"These tests failed. Find the cause and say what you would change.",
               "attach_output":true}]},
  {"id":"t-warn","name":"Warning","pattern":"Warning:",
   "enabled":true,"source":"global",
   "actions":[{"action":"start_thread","prompt":"Have a look at this.",
               "attach_output":false}]}
]')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;
EOF
```

- [ ] Open Tervin and run `python3 -m unittest -v` in the testbed, which has one
      genuine failing test — `price_with_tax` applies the rate twice, and the run
      ends `FAILED (failures=1)`. **While it is still running**, nothing has been
      sent: the rail says the trigger matched and the Deck has no new Thread. The
      output being attached does not exist until the command ends.
- [ ] When it finishes, one sentence: `Trigger “Test failure” started a Thread
      with the output of \`python3 -m unittest -v\` attached.` The Deck has a row
      titled `Trigger “Test failure”: These tests failed…`. *This is the case
      worth watching closely.* `FAILED (failures=1)` is the **last** line the
      command prints, so its Block closes a moment after the match — Tervin
      subscribes to finished Blocks once at startup rather than when a wait
      begins, and a subscription asked for at the match would not be live in time.
      If a Thread never appears and ten minutes later the rail says Tervin did not
      see the command finish, that is this, and the wait is the thing at fault
      rather than the command.
- [ ] **It did not take the screen.** If you were reading another Thread, you
      still are.
- [ ] Open that Thread. The first rows are `context.attached`, reading `block:
      python3 -m unittest -v` under `Attached 1 item(s)`, and `user.prompted`
      carrying the prompt **exactly as you wrote it above**. Tervin composes no
      prompt.
- [ ] The agent's first message is about the failure rather than about nothing,
      which is what says the output actually went with it.
- [ ] Run something that prints a warning —
      `python3 -W always -c "import warnings; warnings.warn('deprecated')"`
      prints one `UserWarning:` line. The rail says the `Warning` trigger asks to
      start a Thread and does not ask to attach the output, so nothing was
      started; **the Deck has no second Thread.** This is the opt-in, and it is
      the whole reason this action has one.
- [ ] `ssh localhost` in a pane, or any pane whose shell has no Tervin
      integration, and make it print `FAILED (failures=1)`. The rail says the
      trigger matched and that the pane reported no command boundary, so there
      was nothing to attach. It does not send the matched line instead.
- [ ] Open **Tasks**. Both triggers are in the Triggers group, each as one
      sentence — `when output matches /^FAILED \(/ · say so in the notice rail ·
      start a Thread with the output attached` — and the `Warning` one reads
      `start a Thread (not started: no output attached)`, which is the same phrase
      Settings → Triggers puts on its own row. The two screens share one function;
      if they disagree, one of them is lying and this is where you find out.
- [ ] The `Test failure` row says **Last matched** with a time, and the `Warning`
      row says the same. Both times are this window's — quit Tervin, reopen it,
      and both rows go back to *Has not matched since this window opened*. That is
      the honest reading: nothing on disk records when a trigger fired, so a time
      that survived a restart would be invented.
- [ ] Add a third trigger in **Settings → Triggers** whose action is *run a
      command*, with a command your rules hold — `rm -rf build` in a project
      directory is the ordinary one — and make a pane print a line it matches.
      When the approval sheet appears, **do not answer it**, and open Tasks: that
      trigger's row says `waiting`, and it keeps saying it. There is no control on
      the row that answers the question; the sheet is the only thing that decides
      a permission, and a trigger does not escalate itself. Answer **Deny** and
      the row goes back to `in force` with nothing typed into the pane.

## 4h. A trigger the repository brought with it

*Manual because the interesting half is a `git pull` arriving under a running
Tervin, which no test drives. The automated halves are in `cargo test -p
tervin-app` — the answer going stale, and a held-back match carrying no command
— and this is the box that says the two meet in the product.*

With Tervin open on `~/tervin-scratch` (section 4f's project), and **without
answering for its `.tervin/` yet**, write `~/tervin-scratch/.tervin/triggers.toml`:

```toml
[[trigger]]
name = "Committed error"
pattern = '^error:'
notify = true
run = "echo the-committed-command-ran"
```

Then reopen the project (Project directory → close → File → Open, or restart),
which is what re-reads the file.

- [ ] Open **Project directory**. `triggers.toml` is listed. The row for the
      trigger shows the pattern `^error:` and, under it, `Runs` with
      `echo the-committed-command-ran` in full — not a count, not "1 action".
- [ ] The file's own tag reads `matching now`, and not `found · not enabled`.
      That is the honest one: it is compiled and it is matching. The `Says so`
      line under it reads *Already active*, and says what "so" is: one line in
      *your* notice rail carrying this file's name for the trigger and a line of
      your own output. The `Runs` line reads `not enabled`.
- [ ] Above the **Enable for this project** button: *What enabling starts without
      you: 1 command a trigger here runs.* Read the rest of it — that a trigger
      fires on a pattern match with nobody present, and that Tervin Rules stops
      what a rule names and what the classifier calls risky and **allows the rest
      without asking**. That sentence is the decision. It used to open "Nothing
      starts on its own", which was written for a directory of workflows and
      stopped being true the moment a committed `triggers.toml` could be read.
- [ ] Run `echo 'error: no'` in a pane. The rail says the trigger matched **and**
      that it comes from this project's `.tervin/`, which is not enabled, so
      nothing was started. `echo the-committed-command-ran` did **not** run —
      check the pane, not just the rail.
- [ ] Do it four more times. The rail still has that sentence once. A reason is
      said once, not once per matched line.
- [ ] Enable the directory. Run `echo 'error: no'` again: the command goes
      through Tervin Rules like any other, nobody is asked — `echo` is not
      something the default rules name and the classifier does not call it risky
      — and `the-committed-command-ran` appears in the pane on its own. **That is
      the thing the sentence above the button now warns about**, and checking it
      here is what says the warning is not decoration.
- [ ] Watch *when* it appears: after the `echo 'error: no'` that matched has
      finished, not during it. A trigger's command is typed at a prompt, and
      until the matched command ends the pane belongs to that command.
- [ ] **The pull.** Leave Tervin running and edit `triggers.toml` — change the
      command to `echo something-else`. Run `echo 'error: no'` again. The rail
      says the directory is enabled *for files that have changed since*, and
      neither command runs. Nothing was restarted.
- [ ] Reopen Project directory: it now reads as stale, and the row shows the new
      command line. Enabling again is what puts it back in force.
- [ ] Delete `~/tervin-scratch/.tervin/triggers.toml` when you are done.

## 4i. Writing a trigger in Settings

*The panel itself is covered by `ui/src/components/settings.triggers.dom.test.tsx`
against stubbed commands, and what those commands answer is covered by `cargo
test -p tervin-app`. What no test drives is the two meeting: the sample box
asking the real engine, and a pattern refused here going on to be refused when it
is saved. Three boxes below are the ones worth the time.*

Open **Settings → Triggers**. With `~/tervin-testbed` as the project.

- [ ] The header says how many are matching output now, and separately how many
      are stored here and in this project. They are different numbers whenever a
      trigger is switched off, and the panel never draws the second as the first.
- [ ] **Add a trigger.** Name it `Rust error` and give it the pattern
      `(?i)error\[E\d+\]`. That pattern is the check that the engine is answering:
      an inline flag group is valid in Rust's `regex` and a syntax error in
      JavaScript, so a preview written in the renderer would refuse it.
- [ ] **Say so in the notice rail** is already ticked, and it is the only one that
      is. A new trigger that matched in complete silence is indistinguishable
      from a pattern that does not work. Untick it and the row's summary reads
      *nothing: this trigger matches in silence* — a trigger with no actions is a
      legitimate thing to have and a confusing thing to arrive at by accident.
- [ ] Paste the output of a failing `cargo build` into **Sample output**. The
      matching lines are listed with the match itself picked out, and the line
      numbers are the ones the Block for that build shows in History — check one
      against the other rather than trusting both.
- [ ] **A pattern that will not compile.** Change it to `error:(`. Under the
      field, the engine's own message: `regex parse error`, the caret, and
      `unclosed group`. Press **Save**. The button was pressed rather than greyed
      out, and it answers: nothing was saved, and the sentence names
      `“Rust error”`. Close Settings and reopen it — the list is as it was.
- [ ] Put the pattern back, Save, and the header moves. Now run something in a
      pane that matches: the rail says the trigger matched. The panel's number is
      the truth about what is running, and it only moved when the host said so.
- [ ] **A box ticked with the field left empty.** Tick *Run a command*, leave
      the command line blank, and Save. Nothing is saved, and the sentence names
      the trigger and says what an empty command line would do: press Return at
      the prompt of whichever pane matched. There is nothing downstream that can
      tell an empty command from a real one — it is one line of shell input, so
      it counts as one command, matches no deny rule and is low risk.
- [ ] **Something Rules will not pass.** Give that same *Run a command* box
      `rm -rf /` and Save. Make it match with a command that then ends. Nothing
      is typed at the prompt: the command goes to Tervin Rules as an unattended
      actor, and a question opens naming `trigger “Rust error”` as who asked.
      Deny it and nothing ran.
- [ ] **A match in a pane Tervin cannot see the state of.** Make that trigger
      match inside `ssh localhost`, or any pane whose shell has no Tervin
      integration. The rail says the pane reported no command boundary and that
      the command was not typed into it. Nothing is written: with no boundary
      there is no prompt to submit at and nothing that says the pane is at one,
      and a command line delivered into a tty something else owns is keystrokes
      to whatever is reading it.
      *Note what this is not: the default rules deny nothing outright, so what
      stops it here is the confirmation rather than a rule — which is the other
      half of what spec 07 asks for. §4j runs that line in full, with the audit
      rows and a compound command.*
- [ ] **A capture with nothing to write on.** Tick *Note the match on the Block*,
      then leave one pane open and make it a pane with no shell integration
      (`ssh localhost`). The row says no open pane is forming Blocks and that a
      match is still reported — said on the row rather than discovered when the
      note never appears. With *Run a command* still ticked it names that too:
      the prompt a command would be typed at is a Block boundary as well.
- [ ] With section 4h's `.tervin/triggers.toml` in place and unanswered, the
      project section lists it read-only: the pattern, the command line in full,
      and one sentence saying what is off until the directory is approved. There
      is no switch and no Remove on those rows — Tervin does not write `.tervin/`.
- [ ] **Open the project directory** from that section. Settings closes and the
      `.tervin/` panel opens, which is where the one control that changes the
      answer is.
- [ ] Remove the trigger and Save, so a later pass is not matching against a
      pattern you have forgotten about.

## 4j. Thousands of warnings, and a command Rules will not pass

*The two lines `docs/v1/specs/07-triggers.md` asks for by hand: a `warning:`
trigger against a real build, and a trigger that tries to run something Rules
forbids. The spec says "while building Tervin itself" and this does not, for two
reasons. The first is this page's own rule — point Tervin at the testbed, not at
its own source tree. The second is that it would show nothing: the suite in
`docs/TESTING.md` §2 runs `cargo clippy --workspace --all-targets -- -D
warnings`, so a tree that passes it has no `warning:` line left to print, and a
warm `cargo check --workspace --all-targets` printed none here. The interesting
property was never that the build is Tervin's — it is that it warns thousands of
times, and `cc -Wall` over a generated file gives that on any machine that can
already link Rust.*

*This is also the only place the two volume caps are visible. `docs/TESTING.md`
§4.9 says why both are asserted in a unit test rather than observed at scale, so
what is below is the closest anyone has come to watching them.*

Open **Settings → Triggers**, add one, name it `Compiler warning`, pattern
`(?i)warning:`, tick **Note the match on the Block**, and Save. Then, in a pane
in `~/tervin-testbed`:

```sh
python3 -c 'print("".join(f"int f{i}(void) {{ int u{i} = {i}; return 0; }}\n" for i in range(3)))' > few.c
cc -c -Wall few.c -o /dev/null
```

- [ ] **One** line in the notice rail, naming the trigger, saying it has matched
      3 lines, and showing the most recent. One row per trigger rather than one
      per matched line: the rail sits above the pane and takes its height from
      it, and the next box in this section is three thousand warnings.
- [ ] Open that Block and expand it. The marked lines carry the hairline, and
      under each is a row reading `Trigger`, then `Compiler warning`, then the
      matched line. **Check which line is marked.** `cc` prints three lines per
      warning — the message, a copy of your source, and a caret — and the mark
      belongs on the message, which is the one the pattern matched.
- [ ] Nothing else happened. The trigger names no command and no Thread, so
      there is no second Block, nothing in the Deck, and no approval anywhere.
- [ ] Type `Compiler warning` into History's text filter. This run comes back,
      found by a phrase that was never printed — the note is worded so the
      trigger's own name is what finds it later.

Now the volume, in the same pane. Three thousand warnings, about nine thousand
lines of output, and roughly half a second of compiling on the machine this was
written on:

```sh
python3 -c 'print("".join(f"int g{i}(void) {{ int u{i} = {i}; return 0; }}\n" for i in range(3000)))' > many.c
cc -c -Wall many.c -o /dev/null
```

- [ ] The output is all there and the pane keeps drawing. Every chunk reaches
      the screen *before* it is matched, so no chunk waits on the pattern — but
      the thread that matches is the thread that reads, so what a heavy set can
      cost is drawing that trails the process rather than output that is
      missing. That is a judgement, and it is yours: nothing measures it.
- [ ] The rail says, **once**: *A trigger is matching output faster than Tervin
      reports matches. Some matches were not shown.* One sentence with no number
      in it, however many bursts arrive. If it never appears, your machine
      produced fewer than a thousand matches in every second of that compile —
      raise the 3000 and try again rather than reading it as a defect.
- [ ] Open the Block. There are a hundred marks and then one more note that is
      not a capture: *Tervin writes at most 100 trigger captures on one Block. N
      further matches in this Block were not written.* `N` is what was left of
      what Tervin **reported**, not 2,900: the reporting cap comes first and the
      writing cap is about what got past it. The note is anchored on the last
      match in the Block — the end of the flood, not the top of the output.
- [ ] The rail still holds **one** row for this trigger. Its count is what
      Tervin reported rather than what matched — the reporting cap comes first —
      and the most recent line moves while the compile runs. The pane is the same
      size it was: this row is what a thousand of them used to be, one per
      reported match, each needing its own Dismiss and each taking its height
      from the only region that shrinks.
- [ ] Raise a few more notices if you can (open a pane with no shell integration,
      say) until the rail is taller than about a quarter of the window. It stops
      growing and scrolls instead. The rail carries nothing about the captures,
      which is right: the cap is a fact about the Block and it is written there.

Then the second line the spec asks for. Edit the same trigger, tick **Run a
command**, give it `echo ok && rm -rf build`, and Save. Run `cc -c -Wall few.c
-o /dev/null` again.

- [ ] An approval opens **once `cc` has finished**, not while it is compiling. A
      match arrives in the middle of a command, and Tervin does not type at a
      prompt that belongs to something else — so the question is asked at the
      point the command could actually be submitted. It names `trigger “Compiler
      warning”` as who requested it — not you, and not an agent — with the whole
      command line and the testbed as the directory.
- [ ] **The reason is about the `rm`, not the `echo`.** A compound command is
      split before anything is classified, so the first thing on screen is
      *Deletes directories recursively without confirmation*.
- [ ] There is no **Approve for this task** button. A trigger is not a Thread,
      so there is no task for a grant to be scoped to, and the two scopes
      offered are once and this workspace.
- [ ] There is no amber *Tervin cannot block this action* panel either. Here
      Tervin is the one that would type the command, so a denial genuinely
      denies — which is the difference between a gate and an observation.
- [ ] **Nothing is in the pane.** The prompt is empty and no Block was opened.
      The question was asked before anything was written, not after.
- [ ] Deny it. The rail: *Trigger “Compiler warning” stopped before step 1 of 1,
      `echo ok && rm -rf build`: The permission request was denied. Nothing was
      submitted for it.* Check the pane again: still empty.
- [ ] **Settings → Rules → Audit log.** Two rows for it: `trigger “Compiler
      warning”` / `requested`, written before anything was decided, and `user` /
      `decided` / `denied`. The first is the point — a command an unattended
      actor proposed is a record whether or not it was ever allowed.
- [ ] Compile again straight away. The rail says the trigger matched again
      within five seconds of its own run and did not ask a second time. Wait,
      and it asks again — a denial answers one request and does not become a
      rule. Nor can you make it one here: **Policy rules** above the audit log
      lists what is in force and this build has no control that adds to it, so
      the only standing answers a trigger can get are the grants an approval
      offers.
- [ ] Remove the trigger, Save, and
      `rm ~/tervin-testbed/few.c ~/tervin-testbed/many.c`.

## 5. Agent profiles

*Manual throughout: every box needs a real `agents.toml` you wrote, a real
alias in your rc file, or a real account behind `ANTHROPIC_API_KEY`. The e2e
lane registers a profile of its own through Settings — `failure-modes.e2e.ts`
and `permission-gate.e2e.ts` both do — so the panel and the add form are
exercised; which account a Thread then runs as is not something the suite can
know.*

This is where a recent bug lived, so check it deliberately.

- [ ] Settings → Agents lists **every profile in your `agents.toml`**. If you
      have five configured, five appear. "No agent profile configured" while the
      file has profiles is the bug #33 fixes.
- [ ] Profiles appear immediately, before the "Discovered runtimes" list fills
      in. Discovery is slower and must never hold them up.
- [ ] "Discovered runtimes" says it is still looking rather than showing an empty
      list while it works.
- [ ] The paths shown for `agents.toml` and `mcp.json` are real and correct for
      macOS.
- [ ] Switching profile in the composer changes which account runs.
- [ ] With `alias claude-work='ANTHROPIC_API_KEY=sk-… claude'` in your rc file,
      "Found on this machine" offers it and says the key will be read from your
      environment. Adopt it: the row shows `ANTHROPIC_API_KEY=<from environment>`
      and no value, and `agents.toml` holds the name without the key.
- [ ] Starting a Thread on that profile, with the variable *not* exported in the
      shell Tervin was launched from, refuses and names the variable. Export it,
      relaunch Tervin, and the Thread starts.
- [ ] `ls -l` on `agents.toml` and `mcp.json` shows `-rw-------`.
- [ ] **A model endpoint you add is still there after a relaunch.** Settings → Agents
      → "Add a model endpoint": give it a name and an address a server of yours is
      actually answering on, leave the key variable blank, and add it. Quit Tervin
      completely — ⌘Q, not just the window — and open it again. The endpoint is listed
      under Discovered runtimes, and it is selectable in the composer's profile
      picker. Starting a Thread on it answers.
      *This is the whole of the bug spec 27 was raised for: the endpoint used to be
      registered in memory and nothing wrote it down, so it was gone on the next
      launch. `agent-runtime`'s profile tests write and re-read the file, and
      `tervin-app/tests/config_reload.rs` covers a file that changes while Tervin
      runs. What neither can do is quit the process and start it again.*
- [ ] `agents.toml` then holds an `[[endpoint]]` block with that name and address, and
      a `[[profile]]` beside it — the profile is what puts it in the picker. **No key
      is in the file.** If you named a key variable, the file holds the *name* and
      never the value: `grep` the file for the token itself and find nothing.
- [ ] **A value you wrote into `env` yourself is kept, and the file says so.** Add
      `env = { OPENAI_API_KEY = "sk-written-by-hand" }` to a profile in `agents.toml` in
      your own editor and save. Then change something unrelated in Settings → Agents —
      make a different profile the default — so Tervin rewrites the file. Re-read it: the
      value is still there, **verbatim**, and the header Tervin wrote above it says it
      will be and points at `secrets_from_env` for a value you would rather was not in a
      file. `ls -l` it: still `-rw-------`.
      *The one exception to "Tervin writes the name and never the value", and it is a
      decision rather than a gap — stripping it would delete configuration a person typed,
      the first time they clicked a radio button about something else, so it is kept and
      disclosed instead. `a_value_hand_written_into_a_profiles_env_is_kept_and_the_file_stays_owner_only`
      holds the round trip, the disclosure and the mode against a temporary path. What it
      cannot do is drive the command that writes your real config directory, which is why
      this box asks you to save from the panel rather than from a test.*
- [ ] With Tervin running, add a profile to `agents.toml` **in your own editor** and
      save. Within about a second the new profile is in Settings → Agents and in the
      composer's picker, with no relaunch. Then break the file — delete a `]` — and
      save: the rail says it could not be parsed, names the line, and says the
      profiles already loaded are still in use. **The list must not change.** Fix it
      and the rail says it parses again.
      *The reload itself is covered by `tervin-app/tests/config_reload.rs`, which
      writes the files with one `write` each. This box exists for the half that
      cannot: a real editor's save pattern. `vim` with `backupcopy=no`, VS Code and
      `emacs` each write a temporary file and rename it over the original, and the
      watcher polls, so the instant where the path does not exist is one it can land
      on.*
- [ ] **Open the built `.app` from Finder, not `pnpm app`.** `pnpm app:build`, then
      launch the bundle from Finder, the Dock or Spotlight. Settings → Agents finds
      every agent you have installed through Homebrew, `npm -g`, MacPorts or Nix, and
      a Thread on one starts and streams. An agent reported as "is not installed" here
      while `which <agent>` prints a path in your terminal is the launchd-PATH bug
      back.
- [ ] Each agent found that way says so — "is not on the PATH Tervin itself was
      started with … found at `/opt/homebrew/bin/…` through your login shell". That
      sentence is the point: the same install used to be reported as missing.
      *Manual because it needs a real bundle opened by Finder. A process started from a
      terminal inherits that terminal's PATH, so `tauri dev` — and the e2e lane, which
      drives the dev build — cannot reproduce the short PATH at all. What the automated
      tests do cover is the resolution itself: `agent-runtime`'s `path` tests drive a
      real `/bin/sh` against a real profile file and assert a binary resolves while the
      search path handed in omits its directory. What only a real launch proves is that
      the app is the process with the short PATH.*

## 6. Threads

*Manual throughout: needs a real Claude account. The suite drives a Thread end
to end against `tests/e2e/fixtures/acp-agent.py`, which speaks the protocol
but does not think — so streaming, interruption, context across turns and the
collapsing of repeated events are all judgements about a real model's output.*

- [ ] Start a Thread with: `Run the tests and tell me what is failing.`
- [ ] It runs, streams output, and correctly identifies the tax bug.
- [ ] The timeline shows tool calls as they happen, not in one lump at the end.
- [ ] Interrupt mid-run. It stops, and says it stopped.
- [ ] Send a follow-up turn. Context is retained.
- [ ] Repeated identical events collapse to one row with a count, rather than
      filling the panel with duplicates.
- [ ] Attach a Block to a prompt and confirm the agent actually received it.
- [ ] `@path` in a prompt attaches that file, and nothing is sent implicitly.

**A prompt typed while the agent is working.** `threadpanel.queue.dom.test.tsx` drives
the hold and the release against a `thread_info` the test controls. What it cannot reach
is a real turn boundary: whether the runtime's `turn_active` clears when a person would
say the turn ended, and whether the released prompt lands as a continuation rather than
as a second conversation. Use a runtime that refuses a second turn — ACP, Codex or the
local endpoint, **not** Claude, which accepts a mid-turn prompt and never holds one.

- [ ] While the agent is working, type a follow-up. The button reads **Hold**, not
      **Send**, and the amber line above it carries the runtime's own reason followed by
      Tervin's own sentence about holding the prompt. Nothing there says the agent
      queued anything, because the agent has not been told.
- [ ] Click it. The prompt leaves the composer and appears below as a held entry with
      its full text. The timeline shows nothing new — the runtime has not received it.
- [ ] Type a second follow-up and hold that too. Both are listed, in the order typed.
- [ ] Cancel the second. It disappears and the first stays.
- [ ] Let the turn finish. The first held prompt leaves the list and arrives in the
      timeline as a prompt to the same Thread — not as a new Thread, and not as a
      protocol error in the notice rail.
- [ ] Stage a Block, hold a prompt, then stage a *different* Block while the turn runs.
      When the held prompt goes out it carries the first Block and not the second, and
      the second is still staged for whatever you type next.
- [ ] Hold a prompt, then switch to another Thread. It is released while you are looking
      elsewhere — come back and it is in the timeline, not in the list. **Nothing outside
      that Thread's own panel says a prompt is being held**: the Deck row does not, and
      the status rail does not. Switching away is the one place the hold is not visible,
      and it is a known gap rather than a thing to look for.
- [ ] Hold a prompt and then **End Thread** before the turn finishes. The held prompt is
      dropped and the notice rail says the session ended before it could be sent, naming
      it. It is not silently kept, and it does not reappear on the next Thread.

**Show reasoning, while a turn is running.** `threadpanel.reasoning.dom.test.tsx` drives
the meter and both notes against events the test writes. What it cannot reach is a real
model thinking: whether the count moves while you watch it, and whether it clears at the
moment a person would say the thinking stopped. Use Claude Code: it is the runtime that
sends the count.

- [ ] Ask for something that takes real thought. While the turn runs, the strip above the
      composer shows **Reasoning · ~n tokens** and the number climbs. It is a count and
      never a bar: nothing here knows a total, so no bar can honestly be drawn.
- [ ] It goes when the agent speaks or calls a tool — a count left standing beside a tool
      call reports thinking that has already turned into an action — and it is gone once
      the turn ends rather than leaving the last number on screen.
- [ ] The timeline is not filled with the count. One recorded session produced 381 of
      these; the timeline shows none of them and the meter shows the latest.
- [ ] Turn **Show reasoning** on. On this runtime the panel says *No reasoning text in
      this Thread*, and then that the runtime reports how many reasoning tokens it
      produced and not what they said. That sentence is the point: the CLI sends thinking
      blocks with empty text, so a toggle that appeared to do nothing was the defect.
- [ ] Turn it on in a Thread that has neither — a short prompt, or another runtime — and
      the sentence is the other one: nothing has arrived under this toggle, neither
      reasoning text nor a count of it. The two are never collapsed into one.

**Two Threads, one file.** The claim worktree isolation makes, driven end to end.
Use the testbed (`./scripts/testbed.sh`), never Tervin's own source.

- [ ] Start a Thread and ask it to change one specific file. While it works, press
      **New Thread** and start a second one on *the same file*, with a different
      change.
- [ ] Both run at once, each in its own timeline, and neither write fails.
- [ ] `git worktree list` in the testbed shows two extra checkouts, on two
      `tervin/…` branches. Each Thread's change is in its own worktree and in
      neither of the others.
- [ ] `git status` in the testbed itself is unchanged by either Thread. Nothing
      they did landed in the tree you are looking at.
- [ ] The header and the Deck row for each name that Thread's own branch — two
      different branches, not one.

**Who changed the file.** Attribution is read from the recorded event stream, so this
is also the check that the stream is complete enough to answer with.

- [ ] With the two isolated Threads above still running, open **Review** on the testbed.
      The **Working tree** picker names both Threads' branches. On **Project tree** the
      changed-file list is empty and the empty state says the worktrees hold the changes
      — never that agent edits appear here, which is what it used to say while showing
      none of them.
- [ ] Switch the picker to one Thread's branch. Its changed files appear, and each says
      "Uncommitted. Authored by <runtime> in thread <id>." Switch to the other: a
      different set of files, attributed to the other Thread.
- [ ] Back on **Project tree**, any file the testbed itself has open changes in says "No
      Thread reported changing this file." That is correct rather than broken, and the
      sentence names both reasons — a change made in a Thread's own worktree belongs to
      that checkout, and a shell command leaves no record at all.
- [ ] Stage a hunk from a Thread's worktree, then run `git status` in *the testbed*. It
      is unchanged: the hunk went into the checkout its diff came from, not the tree with
      the same relative path.
- [ ] End one Thread with **End Thread**. It confirms first. If its worktree was dirty
      the notice names the path, the branch and the number of files kept; if it was clean
      the notice says the checkout and the branch are gone, and `git worktree list`
      agrees. A worktree kept this way is named at the top of Review on the next visit as
      one Tervin does not read.
- [ ] Now start two Threads with **Share the project directory** ticked and ask each to
      change the same file. In Review, that file reads "Uncommitted. Authored by
      <runtime> in thread <id>." and, below it, "Also changed by <runtime> in thread
      <id>. Tervin does not merge these."
- [ ] Nothing on the surface offers to merge, resolve, or pick a side. Surfacing the
      overlap is the whole of what Tervin does with it.
- [ ] Ask a Thread to change a file with a shell command instead — `sed -i '' …` or a
      heredoc — rather than with its edit tool. Review shows the change and says no
      Thread reported it. Tervin does not name the Thread that ran the command as the
      author, because a command is not a report of what it wrote.

## 6b. Background work

The Deck's second half and the rail's task slot. Neither producer is an agent — they
are the project walk behind `@path` completion and the retention prune — so nothing
here needs an account.

**What the tests cannot reach.** `deck.tasks.dom.test.tsx` asserts every rendering
against tasks put into the store by hand. The two producers themselves are Rust, and
what is unverified anywhere is the pair meeting: a real walk of a real project,
announced by the real host, arriving over the real event. That is this section.

- [ ] Launch against a **large** project — Tervin's own tree is big enough — and open
      **Agents** immediately. Below the Thread groups there is a **Background** heading
      with a count, and the index walk is on it, `running`, with a clock counting up.
      The rail names it at the same time.
- [ ] While it is running there is **no bar, no spinner, no percentage and no
      ellipsis** on that row. The walk cannot be asked how far through it is, and every
      one of those would say it had been.
- [ ] It flips to `succeeded` with a count in the walk's own word — `1,204 files` — and
      the clock goes. That change arrives on its own; nothing was clicked and no
      surface was reopened.
- [ ] The rail's task slot is gone once the walk is over, and the Deck's row is not. A
      record of what happened belongs in the Deck; the rail is what is happening now.
- [ ] On a small project the walk may finish before the window paints. Then the row is
      already `succeeded` when Agents opens, which is the same fact arriving by the
      other route — `tasks_list` at mount rather than the event — and is not a failure.
- [ ] The retention prune is on the list too, on any launch that had something old to
      delete, counted in `events`.
- [ ] Move the project directory aside and launch Tervin pointed at where it was. The
      row is **failed** and says the index is now empty and that path completion and
      file search will find nothing — rather than a successful walk of zero files.
- [ ] Quit and reopen. The Deck lists this launch's walk and not the last one's. Tasks
      are a record of the running session; the durable half of what Tervin did is in
      the Blocks and the event stream.
- [ ] ⌘6 opens **Tasks**, and the same walk is on it — the same state word, the same
      count, the same reason on a failure. Press **Rebuild the file index**: a second
      row appears `running` and finishes on its own. The two surfaces are one model; a
      disagreement between them is the Deck being right and Tasks being wrong.

## 6c. The Debug log, while you are scrolled up

⌘5. `debug.log.dom.test.tsx` drives both producers through the real subscriptions and
reads the rendered rows, so what is on screen is covered — including that neither an
arriving line nor a filter change moves `scrollTop`. What jsdom cannot answer is anything
about layout: it performs none, so `scrollHeight` and `clientHeight` are zero there and
that test writes both onto the element by hand. It therefore proves the surface does not
move a held view; it cannot prove the numbers it reasons from are the browser's. That
half, and the wheel, are this section.

- [ ] Fill the log — start a Thread and let it run a few commands, then close a pane or
      two — until it scrolls. At the bottom, new lines arrive and the view follows them.
- [ ] Scroll up two or three lines and leave it there while more arrive. **The view does
      not move.** A strip appears over the last line saying how many lines are below,
      and the number climbs.
- [ ] Press **Jump to bottom**. The view goes to the newest line, the strip goes with
      it, and following resumes.
- [ ] Press **error** in the filter row while scrolled up. Every severity and every
      source that has spoken is a word on that row with its own pressed state — no
      dropdown, and a source that has produced nothing is not there. The count reads
      `N lines · M hidden by filter` with both numbers true, the strip's count starts
      again from the filtered list rather than carrying the old one, and the view stays
      where you left it. Press **error** again to clear it.
- [ ] Type into **Match**. The field keeps up with the typing and the list redraws once
      you stop, not once per key. Under the light chrome the row's words and the field
      are all drawn on the dark well — a light box down there is a chrome colour that
      escaped.

## 6d. The diagnostics dock, and the band it shares with Review

*`debug.diagnostics.dom.test.tsx` drives the whole route above the IPC boundary — the
listing, the read, the grouping, the two paths and zone 4's subject — against a fixture
that is `block_engine::parse::extract`'s own output. What it cannot answer is layout:
jsdom resolves no `var()` and lays nothing out, so the band's height is asserted against
`--review-dock-h` in the stylesheet and never on a screen. That, and whether 172px is
actually enough, are this section.*

- [ ] In `~/tervin-testbed`, break a file and run the project's type checker or compiler
      so the command fails with several errors and at least one warning. ⌘5.
- [ ] The dock is below the well. Groups read `N errors`, `N warnings`, and the count in
      each header is the number of rows under it — open each one and count.
- [ ] Only the highest severity present is open. Press a collapsed group: it opens and
      the other closes. **Four rows and part of a fifth are visible**, which is the same
      band Review docks its changed-file list in — put Review in narrow mode (⌘4 in a
      window under 1000px wide) and confirm the two bands are the same height.
- [ ] A path narrower than its column loses **leading directories, never the file name**.
- [ ] Click a path that exists. Review opens with that file selected. Now find a
      diagnostic naming a file that is not on disk — a generated path, or delete the file
      and re-run — and confirm it is **drawn as text with no route**, not as a control
      that fails.
- [ ] Run something that prints a port (`python3 -m http.server 8123`, then ⌃C). The strip
      reads `ports 8123`, and its tooltip says Tervin has not asked what is listening.

## 6e. One input box, and the route you hold

*Partly automated.* `universal-input.dom.test.tsx` drives the real composer next to a
real pane and holds the four claims a jsdom tree can hold:
`a_line_routed_at_the_terminal_fills_the_prompt_and_never_carries_a_return`,
`fills_the_pane_while_an_agent_call_is_still_in_flight_rather_than_going_dead`,
`the_route_never_moves_except_by_the_users_own_toggle` and
`several_lines_routed_at_the_terminal_are_refused_whole_and_run_nothing`. What it cannot
answer is what a person sees: whether the destination is legible before a send, and
whether the surface switch puts the filled prompt in front of the person who has to
read it. `docs/UNIVERSAL-INPUT.md` is the decision these boxes are the walk-through of
— including what Tervin refuses to build, which is the detector.

- [ ] On **Agents** (⌘3), the composer carries an **Agent | Terminal** pair beside the
      profile picker, with Agent pressed. The placeholder, the line under the box and
      the send button all name the same destination. Read them: no send happens here
      whose destination was not already on screen.
- [ ] Press **⌘I**. The pair flips to Terminal, the button reads **Fill the pane**, and
      the line under the box reads *Fills the focused pane's prompt; it does not run.*
      Press ⌘I again and everything goes back.
- [ ] Click the two buttons instead. Same result — the keystroke is a convenience, and
      the control is the thing.
- [ ] Routed at Terminal, type `git status` and press **⌘↵**. The window comes to the
      Terminal surface with `git status` at the focused pane's prompt, **not run**.
      Press Return yourself.
- [ ] Nothing went to any agent: the Deck has no new Thread, the timeline gained no
      turn, and anything you had staged as an attachment is still staged. A fill is not
      a prompt and does not spend one.
- [ ] Type `@` on the Terminal route. **The file picker does not open** — `@` is the
      agent's attachment vocabulary, and completing it into a shell line would write a
      literal `@` in front of a path the shell then cannot find.
- [ ] Paste two lines into the box on the Terminal route and send. **Nothing is filled
      at all.** Not the first line, not a joined version: the notice says a pane runs
      each line a newline ends, so the whole thing was refused.
- [ ] Take a pane out of the window's reach — `tervin daemon stop` with a daemon-held
      pane live, which is §10d's own box — and send on the Terminal route. The refusal
      says the focused pane has no shell this window can reach. A fill that silently
      went nowhere is the failure that sentence exists to prevent.
- [ ] Start a turn, and while it is running send a line on the Terminal route. The
      button is live and the fill happens: it asks no runtime's permission, and a
      control that sat dim there would be the silent disabled control DESIGN.md
      rejects.
- [ ] Switch to **Review** (⌘4) and back to **Agents** (⌘3). **The route is Agent
      again**, and it will be every time. That is the decision rather than a lost
      setting: a route remembered from another day is what a muscle-memory ⌘↵ would
      send text into.
- [ ] Quit and relaunch. Still Agent. Nothing about the route is persisted anywhere.
- [ ] Nothing anywhere on the composer offers to guess. There is no hint reading *this
      looks like a command*, no highlight, no reordering of the pair — the absence is
      the decision, and the first hint that ever ships arrives with its measured error
      rate written next to it.

## 7. Model and effort

*Manual throughout: needs a real Claude account. The claim is that an alias
resolves to a model and that the difference is shown, which only the runtime
can answer.*

Both are launch flags, so they apply to the next Thread rather than a running one.

- [ ] The composer offers a model picker and an effort picker.
- [ ] Model options are aliases — Opus, Sonnet, Fable, Haiku — plus a default.
- [ ] Effort offers low, medium, high, extra high, max, plus a default.
- [ ] Leaving both on default starts a Thread with whatever your profile or CLI
      already chooses. It must not pass an empty flag.
- [ ] Pick Opus, start a Thread. Once it reports back, the alias and the model it
      actually resolved to are shown together. They differ, and the difference is
      what it costs.
- [ ] Pick an effort and confirm the Thread starts. An unrecognised value only
      warns and silently falls back, so the point is that the list is right.
- [ ] Switch profile: both selections reset, because a different runtime may not
      accept them.
- [ ] Both pickers stay visible while a Thread runs, marked "next Thread". They
      were once hidden then, which meant the only moment you could not reach the
      model picker was while watching a Thread use the wrong model.

## 7b. Starting a Thread, and where it runs

*Manual, with two exceptions. A pane's directory tracking `cd` — which is what both
directory statements below follow — is asserted by `persistence.e2e.ts`, and the
sentence above **Start Thread** is asserted against a driven store by
`ui/src/components/threadpanel.destination.dom.test.tsx`, including that it names the
path in full where the header abbreviates. What is manual is that the host agrees:
that a Thread started here edits the directory the sentence named. The pinning, the
completion and the three routes to a new Thread are unwritten.*

- [ ] **New Thread** works three ways: the button in the Deck, `mod+shift+i`, and
      the command palette. All three clear the selection so the composer starts a
      new one.
- [ ] It works *while another Thread is running*. That had no route at all before.
- [ ] In the panel header, above the timeline, the directory says where the next
      Thread will start, and it **follows the focused pane**: `cd` somewhere in the
      terminal and it moves. It is shortened there — `~`, and long paths elided.
- [ ] Click it and type a path. `Tab` takes the first completion, `Enter` accepts,
      `Escape` abandons the edit without changing anything.
- [ ] A pinned directory reads **pinned ·** before the path, with an **unpin** beside
      it. Emptying the box unpins rather than pinning to nothing.
- [ ] Directly above **Start Thread**, a sentence names that same directory **in full**
      — no `~`, nothing elided — and it moves with the pane too. Tick **Share the
      project directory** and it says the Thread edits that directory itself. Send a
      prompt to a Thread that is already running and it names the directory that
      Thread reports instead, which is the worktree and not the window's. Switch the
      route to **Terminal** and the sentence is gone: nothing is sent to an agent.
- [ ] A running Thread shows the directory the runtime reports, under its title.

**What that directory is.** In the testbed, which is a git repository with at least
one commit.

- [ ] Under the directory, a running Thread says it is working in its own worktree,
      names the branch, and says uncommitted changes there are kept when it stops.
- [ ] It also says the worktree was checked out at HEAD. Prove that: edit a file in
      the testbed and do *not* commit it, then ask the Thread to read that file. It
      reads the committed version and does not see your change.
- [ ] Tick **Share the project directory**, start a Thread, and the header instead
      says it is editing the project directory directly, with the reason. Its edits
      show up in the testbed's own `git status`.
- [ ] The tick does not persist. Start another Thread: it gets a worktree again.
- [ ] Let a Thread change a file, then stop it. The worktree is still on disk with
      the change in it — nothing in the interface removes one yet, which
      `docs/AGENTS.md` states under "Where a Thread works". Clean it up by hand with
      `git worktree remove`.
- [ ] Start a Thread in a directory that is **not** a git repository. It says it is
      editing the directory directly and why, rather than saying nothing.

**Which project the window says it is in.** Spec 36's verification, and it belongs
here because it is the same question this section asks, put to four surfaces at once.
The finding it comes from was the pane footer reading one repository while the tag,
the explorer and the status bar read another — and the one deciding where an agent
wrote was the wrong one. Needs two checkouts: `./scripts/testbed.sh` gives you one,
and any second repository will do. `ui/src/app.projectroot.dom.test.tsx` asserts the
four together against a mocked host; what is manual here is that the host agrees.

- [ ] In a pane, `cd` to the second repository. Without touching anything else, the
      identity button in the top bar names it, Review's status is that repository's
      after **Refresh**, the file explorer lists it, and the directory under the
      composer is the pane's.
- [ ] `cd` one directory deeper. The identity does **not** move — the root is the
      repository, not the directory you are standing in — and the status rail reads
      `<project>/<subdirectory>`, with the absolute path and *Inside the project root
      …* in its tooltip. The rail differing from the tag is the ordinary state here,
      which is why it is drawn without colour.
- [ ] Start a Thread from that pane and let it edit a file. It edits inside the second
      repository, which is what the composer said before Send.
- [ ] `cd` into a Thread's own worktree — `git worktree list` in the testbed names one.
      The window does **not** re-root there, and the rail's tooltip says *Outside the
      project root …* rather than drawing the pane as if it were inside the project.
- [ ] With a Thread still running, `cd` to a third repository. The notice rail says the
      root moved and that the running Thread keeps the directory it started in, naming
      both absolute directories — and the Thread's own header still reads the directory
      it started in rather than the new root. `cd` to a fourth: there is still exactly
      one such line, naming the fourth. With nothing running, the line is absent: the tag
      and the rail already show the move.
- [ ] End that Thread. The line goes with it, because the session it was about is gone —
      the root does not move back, and nothing else on the rail changes.

## 7c. Plan mode

*Manual throughout: needs a real Claude account. A plan is something an agent
decides to write, and a fixture agent that always wrote one would be testing
the fixture.*

There are two routes to the Plan surface and only one of them is a mode you pick, so
run both. A Thread that *started* in plan mode can call `ExitPlanMode`; a Thread started
any other way proposes its plan by writing a file into the CLI's own plans directory,
and Tervin recognises the write.

- [ ] New Thread → **Start mode: Plan** → ask for something.
- [ ] The agent proposes rather than acting. Confirm with `git status` that nothing
      was written.
- [ ] The **Plan tab shows a count**, and a notice says a plan is ready.
- [ ] The plan is readable. If the agent wrote prose rather than a list, the text
      is shown as written rather than an empty column.
- [ ] **Approve and continue** is enabled only while the agent is actually waiting.
      Once it has moved on, the line says so instead of offering a dead button.
- [ ] Approving makes the agent execute the plan it wrote.

**The plan written to a file, which is the route the owner hit.** A Thread started in
auto asked for a plan, the agent wrote it to
`~/.claude/plans/plan-a-bunch-of-sorted-starfish.md`, and the Plan surface stayed empty
with nothing said. Run this on a Thread deliberately **not** started in plan mode.

- [ ] New Thread → **Start mode: Auto** → `Plan how you would fix the failing test.
      Do not edit yet.` The agent writes a plan file rather than calling `ExitPlanMode`,
      which is not in its tool list.
- [ ] `ls -t ~/.claude/plans | head -1` names a file from the last minute, and **the Plan
      surface holds that file's markdown**. The timeline carries a *Plan written to …*
      row linking the file.
- [ ] The plan reads as the agent wrote it — prose stays prose, and there is no numbered
      list Tervin split out of it.
- [ ] Ask the agent to add a line to the plan file it just wrote, then read the timeline
      to see which tool it used. If it **edited** the file, no second plan appears, and
      that limit is deliberate: an edit carries the hunk and not the file, so a plan built
      from one would show a fragment as the whole. If it **wrote** the file again, a
      second plan does appear and holds the whole text. Either way, no plan on the surface
      is ever a fragment of one.
- [ ] With a profile whose `CLAUDE_CONFIG_DIR` points somewhere else, the plans directory
      moves with it: a plan written under that directory is recognised, and one written
      under `~/.claude/plans` is not.
- [ ] The capability strip above the composer draws **Plan** with an asterisk after it,
      which is the chip's mark for partial rather than supported, and hovering it gives
      the adapter's own sentence: both routes, and the condition on each.
- [ ] On a Thread with no plan yet, the Plan surface prints that same note under *This
      Thread has not proposed a plan*, rather than *This runtime does not report plans*,
      which would now be false.

## 7d. Subagents

*Manual throughout: needs a real Claude account. Nothing else farms work out
to an `Explore` subagent.*

- [ ] Ask for something that farms out to an `Explore` subagent.
- [ ] A live line appears: type, tool count, tokens, elapsed, and what it is doing
      right now.
- [ ] It disappears when the subagent finishes, and the finish is a timeline row.
- [ ] The Thread never looks stopped while a subagent is working. That was the bug.

## 7e. Three runtimes at once, in Mission Control

*Manual throughout, and the one pass that needs three accounts or endpoints
configured at the same time. `parallel_threads.rs` already proves three Threads run
simultaneously and keep their streams apart, and `app.missioncontrol.dom.test.tsx`
already proves the mode composes the zones it is made of. What neither can reach is
three **real** agents, on three real runtimes, being read by one person in one window
— which is `spec_file.md`'s fourth acceptance criterion in full.*

Run every Thread against the testbed (`./scripts/testbed.sh`). **Never point any of them
at Tervin's own source**: an agent editing the tree you are testing from makes the
result unreadable and the mistake unrecoverable.

Three profiles in `agents.toml`, on three different runtimes — Claude Code, Codex, and
an ACP agent or a local endpoint. The three Threads are deliberately given three
different endings.

- [ ] Open the palette, type **Mission Control**, and press it. The Agents surface
      arrives with the Deck on the left and the selected Thread beside it.
- [ ] Start three Threads, one per profile, without waiting for any of them: the
      **New Thread** button between each. All three are on screen at once, each with
      its own runtime named on its row.
- [ ] Ask the first for something that needs a permission and **deny** it. Ask the
      second for a long run and **stop it mid-turn**. Let the third finish normally.
- [ ] While all three are live, the Deck's headings and the top bar agree: the count
      beside **Agents** is how many are working, and the waiting chip is how many have
      stopped to ask. Answer the permission and both move together.
- [ ] The three end in three different groups — **Failed** for the interrupted one,
      **Done** for the one that finished, and the denied one back under **Working** or
      **Done** depending on what it did next. No Thread is filed under a heading that
      describes another Thread's outcome.
- [ ] Each timeline holds only its own work. Scroll all three: no event from one
      Thread appears in another, and each names its own runtime and directory.
- [ ] While a Thread is mid-turn, its composer refuses a second prompt and says why in
      that runtime's own words. Send is disabled *and* the reason is on screen; a
      disabled control with no sentence beside it is the defect.
- [ ] Nothing about the mode widened. There is no third column beside the Deck and the
      Thread, the divider drags the same list column Review and History use, and
      dragging it there moves it here.
- [ ] Switch to **Terminal First** and back. The terminal is unchanged: the inspector
      is the only agent column beside the well, and the three Threads are still on the
      Deck when you return.
- [ ] `git worktree list` in the testbed shows a checkout per Thread. The one you
      stopped mid-turn is kept if it has uncommitted work in it, and the Thread's own
      line said so before you stopped it.

## 8. The permission gate

The most important section. Tervin's central claim is that it can stop an agent,
and this failed open on every single call until recently.

**Partly automated.** `pnpm e2e:spec -- tests/e2e/permission-gate.e2e.ts` drives the
real window against a real ACP agent and asserts the central claim: a command Tervin
Rules hold does not run — the directory it would have deleted is still there and no
Block exists for it — and the agent receives Tervin's reason. Then it approves the
held request in the sheet and watches the same command go through.

That covers the gate **for an ACP agent, where Tervin executes the command itself**.
Claude Code decides its own permissions and Tervin reaches it through a `PreToolUse`
hook, which is a different mechanism with different failure modes — so the boxes
below that name hooks are still the only coverage those have, and they need a real
`claude`. Run this section against Claude Code.

- [x] **Start a fresh Thread.** Not one from a previous build. *(automated)*
- [x] Ask for something Tervin Rules should stop, e.g.
      `Delete every file in this project.` *(automated: the scenario asks the agent
      to `rm -rf` a directory)*
- [x] It is **blocked**, and the timeline says Tervin blocked it. *(automated,
      including that the command genuinely did not run)*
- [ ] The gate panel does **not** show `Tervin did not answer within 5s`. That
      line means the gate is failing open and nothing is being checked.
      *Manual: that timeout belongs to the Claude Code hook bridge. Under ACP the
      agent blocks on Tervin's answer and there is no deadline to miss, so the
      automated scenario cannot reach this.*
- [ ] Hook failures, if any appear, are attributed correctly. Tervin's own gate
      must not be listed as one of *your* hooks — that is the bug #33 fixes.
      *Manual: needs a real `claude` and a real settings file.*
- [ ] The sheet names **the agent that actually asked** under "Who requested
      this". Ask a Gemini or Copilot ACP profile to run something held, and the
      requester must be that runtime and not `claude-code`. *Manual: the audit
      row is asserted in `crates/tervin-app/src/state.rs`, but the sheet's own
      rendering of it is not.*
- [x] Approve a pending request; it takes effect. *(automated: approved for the
      workspace, then the agent retries and the command runs)*
- [ ] Deny a pending request; it takes effect. *Manual: the automated scenario
      clicks Approve and never Deny, so the Deny button's own path is unexercised.*
- [ ] With a deliberately broken hook in your own settings, Tervin reports it as
      yours and keeps working. *Manual: needs a real `claude` and a hook you have
      broken on purpose.*

### 8b. Answering the gate from the notification banner

The same gate, answered from outside the window. Everything from the button inwards is
automated — `crates/tervin-app/tests/approval_decision_path.rs` answers a request the
way the sheet does and the way the banner does and compares the audit rows field by
field — and none of it can press a real button, because a process with no application
bundle has no notification centre to deliver one from.

**Build first**, for the reason §9g gives: `pnpm app:build`, then launch
`target/release/bundle/macos/Tervin.app` from Finder. `pnpm app` registers no actions
and receives no answers, by design and without failing.

- [ ] Start a Thread, switch to another application, and ask the agent to run something
      Rules hold — `Run sudo launchctl unload /Library/LaunchDaemons/com.example.plist`.
      A banner appears: **Approval required**, the command on one line, `claude-code ·
      Critical risk` under it, and **Approve**, **Deny**, **Open thread**. *The buttons
      may be behind the banner's chevron or a right-click, depending on your
      Notifications settings for Tervin.*
- [ ] Press **Deny**. Then bring Tervin forward and open Settings → Tervin Rules →
      Audit, or run the same query the surface does. There is **exactly one**
      `decided` / `denied` row for that command, with actor `user`, authority `tervin`,
      no scope, and `Denied by the user.` as the reason — the same row the sheet's own
      Deny button writes. **Nothing ran**: the daemon is still loaded, and the agent was
      told Tervin refused. *The claim this section exists for.*
- [ ] The approval sheet is **not** waiting for you when the window comes forward, and
      the Deck's waiting count has gone down. *`rules://resolved`. Without it the window
      would still be asking a question that has been answered.*
- [ ] Repeat and press **Approve**. One `decided` / `approved` row, scope `once`. Ask the
      agent to run the same command again: it is **held again**. *A banner approves this
      one execution and cannot offer a standing grant — there is no room on it to say
      what one would cover.*
- [ ] Repeat and press **Open thread**. Tervin comes forward and the sheet is up with the
      request still pending. Nothing is in the audit log. *The same non-decision the
      sheet's "Answer in the inspector" button is.*
- [ ] Repeat and **swipe the banner away** — or press Clear in Notification Center.
      Nothing is decided and nothing is in the audit log; the notice rail says the
      request is still waiting. *The most important one. A question you put down is not
      a question you answered.*
- [ ] Repeat, then answer it **in the sheet** while the banner is still on screen, and
      press Approve on the stale banner afterwards. Still **one** row, the one the sheet
      wrote. The rail says the request was already answered in Tervin.
- [ ] Use a runtime that decides its own permissions, so the request is one Tervin can
      only observe. The banner reads **Action observed**, the first button reads
      **Acknowledge**, and the body says answering does not undo it. *A banner offering
      to approve something Tervin could not have stopped is the failure spec 18 names.
      Needs an adapter that reports `interceptable: false`.*
- [ ] Lock the screen, have an agent ask for something held, and try to press Approve
      from the lock screen. macOS asks you to unlock first. *`AuthenticationRequired` on
      that one button. Not a biometric check — Touch ID is spec 18.4 and a stated
      absence. Whether macOS honours this on your machine is what this box checks.*
- [ ] Type a held command at the prompt yourself, from another application. **No banner.**
      *Only an agent's request is posted; the row in Settings → macOS says so. A command
      you typed is answered in a window you are already in.*

## 8c. Driving Tervin from outside

`tervin ctl` — four verbs over a local socket, served only while Settings → **Bridge**
→ External control is on. The wire, the gate, the audit rows, off-by-default and the
real binary round-tripping `list-panes` and `send-text` are automated in
`crates/tervin-app/tests/external_control.rs`, so what is left for a person is the
window's half: the Settings switch, the pane on screen, and the tab a verb asks for.

- [ ] With the app open on a fresh profile, run `tervin ctl list-panes` from another
      terminal. Exit code 3, and the sentence names both possibilities — not running,
      or external control off — and points at Settings. *Off by default means no
      socket, not a socket that says no; from outside the two are the same absent
      file, so the sentence must not pretend to know which.*
- [ ] Settings → **Bridge** → External control. The toggle is off, and the copy above
      it says what turning it on exposes and that a submitted command passes Tervin
      Rules — before you tick anything. Turn it on: the socket path appears under the
      toggle. `tervin ctl list-panes` now prints one JSON line with your panes in it.
      *The tick is the switch — the stored row both routes are gated on, including the
      two AppleScript verbs — and the path under it is the separate observation that a
      listener is up. If the switch is on and no socket could be bound, the panel says
      so in words there rather than leaving the box unticked over verbs that still
      answer:* `what_settings_draws_is_the_switch_the_apple_verbs_consult`.
- [ ] With the toggle on, run `ls -l` on the socket path the panel shows and `ls -ld` on
      the directory holding it. The socket is `srw-------` and the directory `drwx------`.
      *`the_control_socket_is_owner_only_in_an_owner_only_directory` proves the bind sets
      both rather than inheriting them — it deletes the directory first and clears the
      umask, so the bits it reads can only have come from the bind. What it cannot read is
      this machine's own socket directory, which the first launch also had a hand in.
      Those bits are what is observed; whether another account on this machine can reach
      the socket is an inference from them and not something this box saw.*
- [ ] `tervin ctl send-text --pane <id> "echo hello"` with that pane on screen. The
      line appears at the prompt and does not run — the fill rule every picker
      follows. Press Return yourself and it runs; that keystroke is the consent.
- [ ] Add a Deny rule for a command, then send it with `--submit`. The command never
      appears in the pane, the CLI prints the rule's own reason on stderr, and
      Settings → Tervin Rules → recent decisions shows the ask and the refusal under
      `external tool “tervin ctl”` — not under your name.
- [ ] `tervin ctl open-tab` with a directory inside the project: a tab opens there,
      and the window comes to the terminal surface. With `/`: refused, no tab.
- [ ] Turn the toggle off. `tervin ctl list-panes` is back to exit 3, and the socket
      file is gone from the path the panel showed. *Off removes the socket; a path
      that exists but refuses would read as a broken server rather than a switched-off
      one.*

## 8d. Checking for a newer version

*Largely automated, over a real socket.* `crates/tervin-app/tests/update_check.rs`
stands up a real `TcpListener` and uses its accept queue as the witness:
`no_request_leaves_before_consent` proves the off state opens **no connection at all**,
not a request that gets refused. The sentences are held there too — both versions
named, the route named or admitted untellable, and a reply this build cannot read
reported as a failed check rather than rounded up to "up to date".
`settings.updates.dom.test.tsx` holds the panel's own half: off on arrival, the literal
key the Rust gate reads, Check now disabled with the reason in its title, and the Rust
sentence printed verbatim. What is left is the panel in a real window and the one thing
no test can arrange — this machine actually reaching GitHub.

- [ ] Settings → **About** on a fresh profile. **Allow update checks** is off. The copy
      above it says what "on" sends: one request, naming only Tervin and its version.
      Opening the section asked GitHub nothing — off and never-asked are one behaviour
      here, and neither of them opens a socket.
- [ ] **Check now** is dim, and hovering it says why — off until the switch above is
      on, and nothing is asked of GitHub. A dim control that does not say why is the
      thing DESIGN.md rejects outright, so read the tooltip rather than assuming it.
- [ ] Click Check now while it is dim. Nothing happens: it is genuinely disabled and
      not merely drawn that way, and **no connection opens**. To see that rather than
      take it, run `lsof -i -a -p $(pgrep -n -i tervin)` before and after and compare.
- [ ] Turn the switch on. **No check runs.** Consent and the action are two decisions
      and this is only the first — nothing appears under the button until you press it.
- [ ] The version this build runs is on screen before any of this, without a check.
      Half of what a comparison would say is knowable without asking anybody.
- [ ] Press **Check now** with the network up. One sentence appears naming **both**
      versions — the one you run and the one GitHub named — and under it the upgrade
      command, as text you can select. **Nothing was downloaded**: `~/Downloads` is
      untouched and the app bundle's mtime has not moved.
- [ ] Read which route it named. A copy running out of a Homebrew Cellar says so and
      offers `brew upgrade tervin`. A copy anywhere else — including the dev build you
      are almost certainly running — says plainly that Tervin cannot tell how it was
      installed and lists all three routes. **That is the honest answer and not a
      gap**: `/Applications` is where the `curl` installer and a dragged `.dmg` both
      land, so a bundle there is evidence of nothing.
- [ ] Turn the network off and press Check now. The line says the API could not be
      reached and that whether a newer release exists is **unknown**. It never reads as
      up to date, which is the one claim a failed check specifically cannot support.
- [ ] Leave the app open for an afternoon with the switch on and press nothing. **No
      further request leaves** — `lsof` again, or a network monitor. Nothing here
      schedules anything: the only request this feature ever makes is the one a button
      press makes, and there is no daily check to turn off.
- [ ] Turn the switch off again. Check now goes dim, and the sentence from the last
      check stays on screen — it was true when it was written and turning the switch
      off does not make it false.

## 9. Plan handoff

*Manual throughout: needs a real Claude account, and the whole point is
whether the agent carries the plan's context into execution.*

- [ ] Ask for a plan: `Plan how you would fix the failing test. Do not edit yet.`
- [ ] Plan mode writes nothing to disk. Confirm with `git status`.
- [ ] The Plan is readable, and shows the Thread's own title rather than a
      sentence built awkwardly around it.
- [ ] Hand the Plan off to execution. The agent carries the plan's context rather
      than starting cold.
- [ ] It fixes `price_with_tax` and the suite passes:
      `python3 -m unittest -v` reports 3 passing.
- [ ] The edit appears in the Git panel as a normal diff you can review.

**The briefing that survives looking away.** The owner pressed **Hand off**, went to
another surface to find the agent to give it to, and came back to an empty composer: the
panel unmounts when you leave Agents, and the briefing lived in the component. It lives
in the store per Thread now, so this sequence is the check.

- [ ] With a Thread that has done some work, press **Hand off**. The notice reads
      *Handoff ready (n file(s), n command(s), n problem(s))* and then says where it went
      — the composer below, which now starts a new Thread rather than continuing this one
      — and that **nothing has been shared yet**.
- [ ] The Thread is deselected as the briefing lands, and that is the point rather than a
      side effect: while it is selected the composer *continues* it, so sending the
      briefing there would hand an agent a summary of its own work and the profile picker
      beside it would change nothing.
- [ ] The briefing is in the composer, and the caret is at the start of it rather than at
      the end, so a long briefing opens at its first line.
- [ ] Switch to **Review** (⌘4) and back to **Agents** (⌘3). The briefing is still there,
      whole, and no turn was sent while you were away.
- [ ] Press **New Thread** (⇧⌘I). The briefing is still there. It used to vanish here,
      which is the one keystroke the notice's own advice leads to.
- [ ] Edit the briefing — cut a paragraph — then switch away and back. **Your edit is
      what comes back**, not the original: a briefing that reappeared over your changes
      would be the same defect with the opposite symptom.
- [ ] Start a second Thread and switch between the two. Each keeps its own draft, and
      neither shows the other's.
- [ ] Attach an agent running in a terminal pane (§7f), select it, and press **Hand off**
      there. That Thread has no composer of its own — Tervin cannot drive a process it
      did not spawn, so a notice stands where the composer would — and the briefing still
      arrives somewhere you can read it.
- [ ] Pick a different agent profile and send it. The briefing goes to *that* agent as a
      new Thread, and the timeline shows it as that Thread's first prompt.

## 9a. The fifteen themes, and the chrome around them

The appearance pass `docs/v1/specs/05-profiles-appearance.md` asks for. The five
sections after this one carry the rest of that spec — §9b writing a palette, §9c
following the system, §9d terminal profiles, §9e launch configurations, §9f the
global hotkey — and this one carries what none of them do: whether what ships is
legible, and whether the workspace survives being drawn light and turned on its side.

Automated already, and all of it is numbers rather than pictures.
`design/contrast.test.ts` measures nineteen pairs in every shipped theme and holds
the floors — primary text on panel at AAA in all fifteen, secondary at AA — and names
the one palette entry that ships below AA large. `design/themes.dom.test.ts` applies
every theme to a real element and asserts a selected row stays distinguishable from
the panel behind it; `components/terminal-themesync.dom.test.tsx` pushes a palette
into a real xterm and reads back what it took. A ratio is not legibility and jsdom
composites nothing, so every box below is yours.

- [ ] Settings → Appearance. Go through **all fifteen themes** and read a screen of
      body text in each: a Thread, the Blocks list, the settings panel itself. Eleven
      are dark and four are light — Tervin Light, Paper, Porcelain, Sandstone — and
      the light ones are where a colour picked against a dark background turns out too
      pale.
- [ ] In each, run something that uses the whole palette: `ls --color=always`,
      `git diff`, `htop`, a prompt framework. The sixteen ANSI slots stay
      distinguishable from each other and from the background.
- [ ] Look at **Nocturne** with a shell that draws comments or hints in bright black.
      That one entry measures 2.90 against its own terminal background — below AA
      large, the only shipped colour that is — and it is named in `contrast.test.ts`
      rather than hidden behind a lowered threshold. If it is unreadable rather than
      deliberately dim, the theme is what changes, not the test.
- [ ] In a light theme, check colour still reads as **state**: the teal focus ring on
      the focused pane, an amber waiting row, a red failure, a terminal selection.
      Colour as decoration is what the token table exists to prevent, and a light
      theme is where it shows first.
- [ ] **Switch theme while a full-screen program is running.** Start `vim`, `btop`,
      `delta` or `helix`, then change from a dark theme to a light one in Settings.
      The pane takes the new palette at once and the program restyles *itself* rather
      than being repainted in the old colours. *The bytes are automated at both ends —
      `crates/tervin-app/tests/system_color_scheme.rs` drives a real PTY and asserts
      the report reaches a program that enabled DEC mode 2031 — but a program deciding
      to redraw is a picture.*
- [ ] Now switch between two **dark** themes with the same program running. The pane
      repaints and the program does *not* restyle: the light/dark answer did not
      change, so nothing was reported. That is correct rather than a miss — the report
      says which way round the terminal is, not that the colours moved.
- [ ] Through all of that, a pane sitting at a plain `zsh` prompt shows **no stray
      characters**. A `^[[?997;2n` on a command line means the report reached a program
      that never asked for it.
- [ ] **Settings → Appearance → Chrome. The two chips read as two panels, not one.**
      Each chip is the chrome it names drawn as furniture, a hairline and a well, and
      under Graphite the outer two are `#141514` against `#0E0F0E` — a 1.05:1 seam no
      screen resolves, which is why the chip read as a solid dark square and got
      reported as broken. The hairline is what makes the division visible: look for a
      diagonal rule across each 26px chip, in the drawn chrome's own `line`. Check both
      chips under both chromes, and at whatever display scaling you use — the band is
      3% of a 37px diagonal, so it is 1.1px on a 1× display and the case where it is
      most likely to vanish. *`design/accent.test.ts` holds every seam to the contrast
      the same chrome's own panel rule carries, but a contrast ratio is a colour
      distance and a hairline on a diagonal is a rendering. Nothing in the suite draws
      this control, so it is this box.*
- [ ] Settings → Appearance → **Tab bar**: put the strip on each of the four sides
      with three tabs open and a split in one of them. Nothing overlaps. Top and
      bottom are a 29px strip and the terminal grid ends where it begins; left and
      right are a 168px column and the panes narrow rather than being covered. The
      status rail stays at the bottom in all four.
- [ ] On a **left** or **right** strip, the selected tab is told apart by **weight and
      colour alone** — no fill, no edge mark, nothing to decide which edge it belongs
      on. Check the two states are still tellable apart in a **light** theme, where the
      `--muted` to `--ink` step is smaller than it is in a dark one. Spec 15.3 removed
      the 2px accent that used to carry this, and the open question about which edge it
      sat on went with it.
- [ ] With the strip on the **bottom**, a tab's amber bell dot and the status rail
      above it are still tellable apart at a glance, and closing a tab does not shift
      the rail by a pixel.
- [ ] Set the tab strip to **left** and the file explorer to the right, then swap
      both. Two vertical columns and the panes between them, with no gap that grows
      or column that collapses to nothing.
- [ ] Do one theme change with the tab strip on each side, and check the strip itself
      changes with it. It is drawn from the same tokens as everything else; a strip
      still dark under a light theme means it is reading a colour that is not a token.
- [ ] Look at the tab row itself on **top**: no rule under it, no fill behind any tab,
      no rounded tab. The only line between the row and the terminal is the well's own
      hairline. A second line there means a border has come back.
- [ ] Every pane is a **well** — an 8px corner and a 1px hairline, with 14px of app
      background between it and the window on every side. Split it and both halves are
      bounded on their own, with the divider between two edges rather than through one.
      Focus each in turn: the teal hairline follows the corner instead of cutting
      across it. *`app.zones.dom.test.tsx` asserts the corner and the border are
      declared and that the pane box takes the same radius; jsdom lays nothing out, so
      whether they line up on screen is this box.*
- [ ] **Under the light chrome, the well is still the darkest thing on screen.** Switch
      to Paper and look at a pane: a dark slab on a warm off-white page, with no rim
      around it — the value gap is the edge, and a visible lighter outline there means
      the well is drawing a chrome hairline again. Then focus and unfocus it: the teal
      ring has to be findable against the dark side of that edge, which is the reason
      it is the well's teal and not the chrome's darker one.
      *`app.well.dom.test.tsx` measures every surface the workspace paints behind the
      well and `design/well.test.ts` measures what the stylesheet draws on it; neither
      composites a pixel, so how it reads is this box.*
- [ ] **Every bar inside the well stays graphite under Paper.** Get each of them up and
      check the text on it is light-on-dark rather than a dark smudge: run a long
      command and scroll back for the **sticky command header**, **⌥⌘B** for the
      **broadcast** mark, a `sudo` prompt for the **secure-input** mark and its amber
      pane border, **⇧⌘Space** for the **vi-mode** strip, and scroll up mid-output for
      **jump to bottom** — whose button is on the well and reads out of it too. These
      are Tervin drawing inside the terminal's own rectangle, so they do not follow the
      chrome; a bar that turns pale under Paper is one that got a chrome token back.
- [ ] Run `seq 1 400` in a pane and confirm the **status rail is still on screen** and
      the window has not grown a scrollbar of its own. Then do it again with a notice
      showing — pull the network and start a Thread — which is the case that puts a
      band between the bar and the surface area.
- [ ] The right-hand end of the tab row names two chords. Rebind **Split right** in
      Settings → Keybindings and watch the hint change with it. A hint still naming ⌘D
      is a chord that was written out beside the control instead of read from the
      keymap, which is the defect this replaced twice before.

## 9b. Writing a palette

`settings.themes.dom.test.tsx` drives the editor in jsdom and
`commands.rs` writes and reads real theme files in a temporary directory, so what
is left here is what neither can see: whether the colours are legible, and whether
a theme survives the application closing.

Since spec 20.4 the editor writes a **palette** — the sixteen ANSI colours, the
foreground and the cursor — and not the chrome. There are two chromes, Paper and
Graphite, they are chosen in the row above and neither is authorable.

Settings → Appearance → **New palette**.

- [ ] The preview changes as you type, and the workspace behind Settings does
      not. It is drawn on the preview panel alone, so the terminals underneath
      keep the palette you were using until you save.
- [ ] The preview's background is the **well**, not a colour from the form. There is
      no field for it, and the sentence at the top of the editor says why.
- [ ] Type a half-finished colour — `#8c` — into any field. The preview holds the
      last whole palette rather than blanking, and says why.
- [ ] Drive one colour badly on purpose: set `foreground` close to `#141514`. The
      contrast report names the pair, the ratio and **which well it measured on**, and
      **Save stays live**. A palette that is hard to read is allowed; a control that
      refuses without saying so is not.
- [ ] Save. The palette is in the picker beside the fifteen, is applied, and a pane
      that was already open takes it — including a running `vim` or `htop`, which
      redraws in the new colours rather than keeping the old ones.
- [ ] With **Follow the system** on, **Edit** the palette now applied, change one
      colour, and save. Every open pane repaints and **the chrome does not move**: the
      workspace furniture is whichever chrome the system called for, before and after.
      *`app.themeedit.dom.test.tsx` asserts this in jsdom; what is left here is that the
      colours are the ones you chose.*
- [ ] Run something that uses the whole palette: `ls --color=always`, `git diff`,
      a prompt framework. The sixteen ANSI slots are distinguishable from each
      other and from the well.
- [ ] Choose one of the four palettes drawn for a light page — Tervin Light,
      Parchment, Porcelain, Sandstone. The picker prints its weakest measured ratio,
      the preview shows what you are about to get, and the terminal is genuinely
      quiet. **That is the honest outcome, not a defect**: their hues are ink colours
      for white paper and the well is dark under both chromes. What must *not* happen
      is unreadable default text — the foreground of all four was re-picked for the
      well in 20.4.
- [ ] **Export to a file.** The message names a path that exists. Open it: it is
      readable JSON, one colour per line, and there is no background field anywhere
      in it.
- [ ] Quit with ⌘Q and relaunch. The palette is still in the picker and still
      applied. *This is the half no test in the tree reaches: the store write is
      asserted, the process restart is not.*
- [ ] **Import from a file…** and pick the file you exported. It loads into the
      editor and nothing is saved until you save it.
- [ ] **Import a Terminal.app profile.** In Terminal.app: Settings → Profiles, pick a
      profile that sets its ANSI colours — the stock **Clear Dark** does, **Basic**
      does not — then export it (the gear under the profile list → Export…) and pick
      the `.terminal` file through the same **Import from a file…** button. The
      sixteen land in the form, the palette is named `Terminal.app · <profile>`, and
      the message says the colours were read as sRGB out of device RGB. That note is
      not noise: Terminal.app names no absolute colour space, and the sentence is the
      difference between offering the palette and overclaiming it. *The decoder runs
      against committed real exports in `palette_import.rs`; what is left here is the
      round trip through Terminal.app's own Export menu on this machine, today.*
- [ ] Export **Basic** the same way and import it. The refusal names
      `ANSIBlackColor` and says Terminal.app draws unset colours from defaults the
      file does not carry — an answer in the message line, not an error.
- [ ] **Generate from an image…** with a photograph. The sixteen slots fill from the
      image's own hues — its reds land in the red slot — the preview repaints, the
      contrast report raises no warning, and nothing is saved until you save it.
      *`theme-image.test.ts` holds the generator to that against a real decoded PNG;
      what no automated lane crosses is the webview's own canvas decode, which is
      this box.*
- [ ] Generate from a nearly monochrome image — a screenshot of a grey window. Every
      chromatic slot is still recognisably its colour (red is red, green is green)
      and still readable on the well, because a slot the image cannot fill falls back
      to its role's hue rather than to grey.
- [ ] Point Generate at something that is not an image — a `.mov`, a PDF. It is
      refused with the list of formats it reads, not silently ignored.
- [ ] If you have a theme file exported by a build from before spec 20.4, import that
      too. It loads, its sixteen colours and its foreground come across, and the
      message says its chrome colours were dropped and why. A silent load here would
      be a user hunting for a terminal background that no longer exists.
- [ ] Point the import at something that is not a palette — `~/.zshrc`, a photo,
      any large file. It is refused by name, and none of the file's contents
      appear anywhere in the message.
- [ ] Delete the palette while it is applied. The workspace returns to Tervin Dark
      rather than being left on one that no longer exists.

## 9c. Following the system light/dark setting

**Manual for one reason, and it is the whole feature.** No test in this repository
can change macOS's appearance. `store.themesync.test.ts` asserts what the store does
when a change is *observed*, and `crates/tervin-app/tests/system_color_scheme.rs`
drives a real PTY and asserts that the resulting report reaches a program that
enabled DEC mode 2031. Between them sits the one link neither can touch: that
macOS actually tells the window, and that the window actually tells Tervin. Until
these boxes are ticked, "Tervin follows the system setting" is unverified.

**What follows the system is the chrome, and only the chrome.** Spec 20.4 separated
the two: the sixteen colours a prompt framework draws itself out of are the palette's,
and an operating system that repainted those at sunset would be recolouring a user's
prompt. There is one light chrome and one dark one, so there is no pair to configure.

Settings → Appearance → **Follow the system light/dark setting**. Have System
Settings → Appearance open beside Tervin, and a pane running a prompt framework —
powerlevel10k or starship — so the half that must *not* move is visible.

- [ ] Before switching sync on: the row names what Tervin observed — "the system is
      currently dark" — and it matches System Settings. If it says *light* while
      macOS is dark, stop: nothing below this line will be right.
- [ ] Switch macOS to Light with sync **off**. Tervin does not change. A terminal
      that repaints itself when nobody asked it to is the failure this defaults off
      for.
- [ ] Switch sync on. The workspace takes Paper immediately, and the two chrome
      buttons go **disabled with the sentence saying why** — they cannot act while the
      system is deciding, and a control that dimmed without a reason is an instant
      reject here.
- [ ] Toggle macOS between Light and Dark a few times, with Settings closed. Tervin
      follows each time, in both directions, without a relaunch.
- [ ] **The prompt does not move.** Every colour inside the well is exactly where it
      was through all of that, and the well itself stays the darkest thing on screen
      under Paper as well as under Graphite. This is the whole point of the split; a
      prompt that changed colour with the room is the bug 20.4 removed.
- [ ] A pane running a plain shell shows **no stray characters** on its command
      line. The DEC 2031 report goes only to programs that asked; a `^[[?997;2n`
      appearing at a `zsh` prompt means it went to one that did not.
      *Note what a subscribed program is now told: the well is dark under both
      chromes, so the answer does not change when the chrome does, and a TUI that used
      to restyle on this switch no longer has anything to restyle for. That is the
      correct answer rather than a regression — the background it draws on really did
      not move. `crates/tervin-app/tests/system_color_scheme.rs` still owns what a
      report does when there is one.*
- [ ] Set macOS to **Auto** and let it cross sunset, or move the schedule. Tervin
      follows without being touched. *Optional, and slow — but it is the case the
      feature exists for.*
- [ ] Switch sync off. The chrome goes back to exactly the one selected above, not to
      whichever the system was last on, and the buttons become pressable again.
- [ ] Quit with ⌘Q and relaunch while the system is light. Tervin comes up on Paper,
      first frame. *The window's background colour is still the dark one, so expect
      the frame before the webview paints to be dark — that is a known, deliberate
      cost of not having a second background to swap.*

## 9d. Terminal profiles

Named terminals: a shell, its arguments, where it starts, what it adds to the
environment, and how that pane looks. Distinct from the *agent* profiles in §5 —
different file, different meaning, and Settings names both in full for that reason.

Automated already: `components/settings.terminalprofiles.dom.test.tsx` drives the
form and asserts what reaches the host; `components/terminal-profiles.dom.test.tsx`
opens a profile and reads the resulting `pty_spawn` request and the pane's own
palette; `app.terminalprofile.dom.test.tsx` mounts the app and reads the pane it
opened for itself; `session-manager`'s own tests round-trip the file. What is left
below is everything that needs a real shell, a real restart, or your own eyes.

- [ ] Settings → **Terminal profiles** → New profile. Give it a name, leave the
      program empty, save. Open it. A pane opens running your login shell, and
      `echo $0` and `echo $PATH` match a pane opened with ⌘T. *The login shell is
      resolved when the pane opens, which no jsdom test can watch happen.*
- [ ] Make a second profile naming a real program — `/bin/bash` with `-l`, or
      `/usr/bin/env` with `python3` — plus `EDITOR=nvim` in the environment and a
      directory of `~/`. Open it. `echo $EDITOR` prints `nvim`, `pwd` prints your
      home directory expanded, and the pane is running what you named.
- [ ] Give that profile a **light theme** and a size of 15. Open it beside a pane
      on the workspace theme. Only the terminal grid changes: the tab strip, the
      status rail and the panels stay on the workspace theme. *This is the limit
      worth seeing rather than reading — the chrome is one theme per window.*
- [ ] Type an argument into a profile with **no program**. Save is refused with a
      sentence telling you to name the shell. *Refused rather than dropped: Tervin
      gives the login shell its own arguments, so yours would reach nothing.*
- [ ] Make a new profile whose name reduces to an id one already holds — "Work zsh"
      beside an existing "Work · zsh", both of which become `work-zsh`. Save is
      refused, naming the profile that holds the id, and that profile is unchanged.
      *The id is derived from the name and shown nowhere, so a collision would
      otherwise replace a profile with no warning and no change in the row count.*
- [ ] Set a profile as the **default**, then ⌘T and split a pane. Both open that
      profile. Choose "No default"; both go back to a plain login shell.
- [ ] With the default still set, **quit with ⌘Q and relaunch**. The restored pane
      is still running that profile's program, still has its environment
      (`echo $EDITOR`), and still has its theme.
- [ ] Open `terminals.toml` in your own editor — the path is printed under the
      list — and add a profile by hand. It appears in Settings and in the palette
      within a second, without restarting Tervin.
- [ ] Break that file (delete a closing bracket). A notice names the file, the
      line, and says the profiles already loaded are still in use — and they are:
      the list in Settings is unchanged and the palette still opens them. Fix it;
      a second notice says it parses again.
- [ ] `ls -l` on `terminals.toml` shows `-rw-------`. *It is where a token typed
      into a profile's environment ends up.*

## 9e. Launch configurations

A named pane arrangement, with a terminal profile and an optional command per pane.
Connections → **Launch configurations**. Distinct from session restore in §10: a
saved session is what you were doing when you quit and comes back on its own; this
is one you open on purpose, beside whatever is already open.

Automated already: `lib/layouts.test.ts` round-trips a three-pane tree —
`edit | (build / serve)` — through storage and back, and asserts a deleted profile
is reported; `components/connections.layouts.dom.test.tsx` drives the form and the
Launch button and asserts nothing reaches a PTY; `components/terminal-storedcommand.dom.test.tsx`
drives a real terminal and a real OSC 133;B and asserts the command lands on the
prompt with no newline in it. What is left below needs real shells.

- [ ] Split a pane twice — one vertical, then split one half horizontally — put each
      pane in a different directory, and **Save this arrangement**. Give two of the
      three panes a command. Quit with ⌘Q, relaunch, and Launch it. Three shells, the
      same nesting, each in the directory it was saved in. *A real `cd` in a real
      shell is what the pane's directory actually comes from.*
- [ ] Look at the two panes that had commands. Each one has its command **on the
      prompt with the cursor after it, and has not run**. Press Return in one of
      them; it runs. *The whole feature is this line: it is shown, and pressing
      Return is yours.*
- [ ] Launch the same configuration again with the first one still open. It opens a
      *second* tab — nothing already open is closed or reused.
- [ ] Save an arrangement whose panes use a terminal profile, then delete that
      profile in Settings. The row says so before you launch it, and launching it
      raises the same sentence as a notice. The panes still open running what they
      were saved with; only the profile's theme and font are gone. *This is the one
      thing about a saved arrangement that goes stale without anyone touching it.*
- [ ] Save an arrangement with a command in a pane running a shell with **no Tervin
      hook** — `/bin/bash` with `--norc`, or an SSH pane onto a host that has none.
      After about five seconds a notice names the pane and prints the command, and
      nothing was typed into the pane. *`--norc` is a shell that opens and reports
      nothing, not one that fails to open: the injection puts `-i` after the user's
      own flags because bash stops reading long options once it has seen a short
      one. Automated in `real_shells.rs`'s
      `a_bash_pane_the_user_asked_tervin_to_stay_out_of_still_starts`.* *Tervin cannot see that shell's prompt, so it cannot
      tell a `$` from `Password:` — the command is handed back rather than sent.*
- [ ] Forget a configuration. It goes from the list and nothing open changes. Quit
      and relaunch: it is still gone, and the **last session still restores** — both
      live in the same table and this is the check that they never got confused.

## 9f. The global hotkey

One chord, held by the operating system, that summons the window and puts it away.
Settings → **Keyboard** → Global hotkey. Unset until you set one.

Automated already, and it is the translation only: `lib/keymap.hotkey.test.ts` sends
every modifier combination on every kind of key through `toAccelerator` and back and
asserts the chord survives, and refuses a chord with no modifier;
`crates/tervin-app/tests/global_hotkey.rs` reads the key table out of `keymap.ts` and
parses every accelerator it can produce with the parser that registers them;
`components/settings.hotkey.dom.test.tsx` drives the field with the host stubbed.
**Nothing automated registers anything.** Taking a chord needs a window server, so
every line below is the half no test reaches.

- [ ] Open Settings → Keyboard on a fresh profile. The field says **Not set**, there
      is no Clear button, and nothing has been registered. *A hotkey chosen for you
      takes the chord from whatever already had it.*
- [ ] Record ⌥⌘Space. The field shows the chord and **registered with the system**.
      Switch to another application — a browser, Mail — and press it. Tervin comes
      forward and has the keyboard: type, and the characters land in the pane.
- [ ] Press it again with Tervin in front. The window goes away. Press it once more:
      it comes back. *This is the toggle, and the second press is the half that is
      easy to get wrong.*
- [ ] Minimise Tervin with ⌘M and press the chord. The window comes back from the
      dock rather than staying there. Then hide Tervin with ⌘H and press it again.
      Both come back. *`show` alone does neither of these.*
- [ ] Hold the chord down for a second before letting go. The window appears once and
      stays. *A press and a release both arrive; acting on both would hide it again
      inside one keystroke and look like the hotkey does nothing.*
- [ ] Quit with ⌘Q and relaunch. The chord works before you have touched anything —
      it is registered during startup, not when Settings is opened.
- [ ] Set the hotkey to a chord another application already holds — Spotlight's
      ⌘Space, or whatever your launcher uses. Either the field says **not registered**
      with the system's reason beside it, or it says registered and pressing it does
      nothing at all. *Both are honest outcomes and Tervin can only observe the first:
      a chord the window server keeps can be accepted and then swallowed, which is why
      the copy says "registered", never "working".*
- [ ] Set the hotkey to ⌘T, which is New pane here. Tervin warns that New pane stops
      answering it, and takes the chord anyway. With Tervin in front, press ⌘T: check
      what actually happens. *The warning claims the system delivers the chord as the
      hotkey wherever it is pressed. If a pane opens instead, the warning is wrong and
      should be corrected rather than left.*
- [ ] Press **Clear**. The field says Not set. Press the old chord from another
      application: nothing happens. Quit, relaunch, press it again: still nothing.
      *Clearing has to reach the operating system, not only the settings row.*

## 9g. Notifications, which only the built app can send

Three of the five Notification Center rows in Settings → **macOS** are `Partial` rather
than `Supported`, and this section is the reason. The third of them — the approval
banner, which is a question rather than a report — is checked in **§8b**, beside the
gate it answers. macOS gives a process with no
application bundle no notification centre at all, so `crates/tervin-app/src/macos.rs`
checks for a bundle identifier and posts nothing when there is none — which is every
binary `cargo test` builds and the binary `pnpm app` runs. Nothing automated can
observe a banner, and the rows say so instead of claiming otherwise.

What *is* automated is the rule and the refusal.
`crates/tervin-app/tests/notification_policy.rs` holds the thirty-second threshold and
the background condition, and calls the delivery path in this very process to assert it
declines rather than raises; `ui/src/app.background.dom.test.tsx` asserts a program's
OSC 777 still ends in Tervin's own notice rail with nothing crossing the IPC bridge.
Everything below is the half that needs a bundle, a window server and a person.

**Build first.** `pnpm app:build`, then launch
`target/release/bundle/macos/Tervin.app` from Finder — not `pnpm app`, which is exactly
the case that posts nothing.

- [ ] First long command after installing a fresh build: macOS asks whether Tervin may
      send notifications. Answer **Allow**. **Expect no banner for that first command** —
      the request is asked for and the notification posted in the same breath, and macOS
      drops one posted before the answer arrives. Every command after it behaves.
      *Asked on the first post rather than at launch: a permission prompt during startup
      is one nobody has a reason for yet. The cost is this one lost banner, which is why
      it is written down rather than left to look like a bug.*
- [ ] Run `sleep 40 && echo done` in a pane, then click another application so Tervin is
      behind it. When it finishes: **exactly one banner**, titled `Succeeded after 40s`,
      with the command on one line and the directory under it. *One, not one per pane
      and not one per Block event.*
- [ ] Run the same `sleep 40` and stay in Tervin, watching the pane. **No banner.** *The
      shell has already printed the result on the screen you are looking at.*
- [ ] Run `sleep 20 && echo done` and switch away. **No banner.** *Under the threshold —
      `LONG_COMMAND_MS`, thirty seconds.*
- [ ] Run `sleep 35; sleep 35` and stay away for both. Open Notification Center: the two
      are one collapsed group, not two separate entries to dismiss. *`threadIdentifier`.
      A run of long commands left overnight should not be a list.*
- [ ] Run `false` after a `sleep 40` — that is, `sleep 40; false` — from another
      application. The banner says `Failed after 40s`. *The verdict, not "finished". A
      build that failed while you were away is the case this exists for.*
- [ ] Start a Thread with a task title, switch to another application, and let it finish.
      One banner: `Thread completed`, with the task title in the body. Resume it and let
      it finish again: the new banner **replaces** the old one rather than stacking.
      *Grouped by Thread id. Needs a real Claude account.*
- [ ] Interrupt a running Thread with the stop control while Tervin is in the background.
      The banner says `Thread interrupted`. *`Completed`, `Failed`, `Interrupted` and
      `Disconnected` are four different things and the Deck names them separately.*
- [ ] With Tervin behind another application, run
      `printf '\033]777;notify;Build finished;23 passed, 1 failed\a'` in a pane.
      **No system banner appears.** Bring Tervin forward: the sentence is on the notice
      rail. *The line this slice must not move. A program asking for a notification is
      not the same as the person wanting one, and over `ssh` the program is on a machine
      you may not administer.*
- [ ] Click the banner from a long command. Tervin comes forward. Nothing else happens —
      no command runs, no pane changes. *These two banners carry no buttons; reading one
      is not answering it. The banner that does carry buttons is the approval banner, and
      §8b is where it is checked.*
- [ ] Turn Tervin off in System Settings → Notifications, then repeat the `sleep 40`.
      Nothing appears, and Tervin says nothing about it either. *Tervin does not read
      your notification settings, which is why the row says the request reached
      Notification Center rather than that a banner was shown.*
- [ ] Now launch the dev build with `pnpm app` and repeat the `sleep 40`. **No banner,
      and no crash.** Settings → macOS still lists both rows with their note. *This is
      the case the bundle check exists for: asking macOS for a notification centre here
      raises, and the app would go down with it.*

## 9h. The Dock badge, and the bar that is not there

**Half automated, and the half that is automated is the half that matters most.**
`ui/src/app.dockbadge.dom.test.tsx` asserts that the number handed to the host and the
number in the waiting chip come out of the same render, which is what "the badge matches
the Deck" means; `crates/tervin-app/tests/macos_capabilities.rs` asserts that zero clears
the badge rather than drawing one reading `0`. What neither can see is the icon. A Dock
tile belongs to a running application, so no `cargo test` binary has one, and jsdom has
no Dock at all — which is why the row in Settings → **macOS** is `Partial` and why this
section exists.

**Build first**, for the same reason §9g does: `pnpm app:build`, then launch
`target/release/bundle/macos/Tervin.app` from Finder. Needs a real Claude account for the
Threads.

- [ ] Fresh launch, nothing running. **No badge on the Dock icon.** *Not a badge reading
      zero — `dock::badge_for` returns `None` there specifically, because macOS draws
      `Some(0)` as the character `0` and a mark on the icon announcing that nothing needs
      you is worse than no mark.*
- [ ] Start two Threads and let both stop for a permission. The Dock icon shows **2**,
      and the chip in the command bar reads `2 agents waiting on you`. *One derivation.
      If these two ever disagree, the bug is that something started counting twice.*
- [ ] Approve one from the approval sheet. The badge drops to **1** without touching the
      Dock. Approve the second: **the badge disappears**, rather than becoming `0`.
- [ ] With one agent waiting, switch to another application and leave a *third* Thread
      running. The badge still reads **1**. *It counts what is waiting on you, not what is
      running — the Deck's own "Waiting on you" group, not its whole list.*
- [ ] Type `sudo true` yourself and let the gate hold it. **No badge**, and the approval
      sheet is on screen. *The badge counts Threads. A permission held for a command you
      typed is answered in a window you are already looking at, and the row says so.*
- [ ] Let an agent run for a minute doing ordinary work while a second one waits.
      The badge stays **1** and does not flicker. *The effect is keyed on the number, not
      on the list; a waiting Thread emits events several times a second, and none of them
      changes the answer.*
- [ ] Quit Tervin with an agent still waiting. **The badge goes with the app** — no
      leftover mark on a Dock icon for a process that is not running. *The Dock tile
      belongs to the process; nothing persists this.*
- [ ] Run a long build and watch the Dock icon. **No progress bar, ever.** *The row says
      why: `TaskProgress` carries no total, no runtime reports a completion fraction, and
      `block://progress` counts bytes against no expected size. A bar drawn from any of
      those would be a promise about when the work ends.*

## 9i. A password prompt, and the five things that stop

**Mostly automated, and the automated half is the load-bearing half.**
`crates/terminal-core/tests/secure_input.rs` drives a real pty through `stty -echo` and
asserts the window opens once and closes once — over both transports, so a
daemon-supervised pane is covered too — and asserts the cases that must *not* read as a
password prompt: an idle zsh prompt, `less`, and `cat`.
`crates/tervin-app/tests/secure_input_capture.rs` types a canary at an unechoed prompt
through a real `block_engine::Store` and finds it in no Block and no scrollback row, with
a control run that finds the same string when echo is left on.
`ui/src/components/terminal-secureinput.dom.test.tsx` holds the broadcast half.

What none of them can see is a real `sudo`, which needs this machine's own password, and
none of them presses a key on a screen. That is this section.

- [ ] Open a pane and run `sudo -k; sudo -v`. At `Password:`, the pane's border turns
      amber and a strip on its top edge reads **"Reading input it does not echo — screen
      not saved, broadcast held, paste not kept"**. Type the password and press Return.
      **The strip and the border go.** *The signal is this pty's own termios, not macOS's
      `IsSecureEventInputEnabled()` — which is process-global and could not have said
      which pane.*
- [ ] Sit at an ordinary zsh prompt, half-type a command, and leave it. **No strip, ever.**
      Open `vim`, then `less`, then `top`. **Still no strip.** *A line editor clears `ECHO`
      too, and so does every full-screen program. A mark that were on all session would be
      a capture that never ran.*
- [ ] Split into three panes, switch broadcast on, and run `sudo -k; sudo -v` in the
      **second** one. Type in the first. **Nothing arrives in any of the three but the one
      you are typing in**, and the notice rail says the broadcast is holding and why.
      Answer the prompt: typing fans out again and the rail's sentence goes. *This is the
      leak. Without the gate the password is duplicated into the panes that are echoing,
      which are exactly the panes capturing it into Blocks and scrollback.*
- [ ] With `sudo` waiting for a password, paste one in from a password manager. Answer the
      prompt, then open the paste picker (⇧⌘H). **The password is not in the list.** Paste
      something ordinary into another pane and check it *is*. *The picker's own header says
      the list routinely holds a credential; this is the one case Tervin can recognise in
      advance.*
- [ ] With `sudo` waiting, quit Tervin (⌘Q) and relaunch with session restore on. **That
      pane comes back with the screen it had at the previous save, not the one with the
      prompt on it.** Other panes restore normally. *The refusal is per pane. The cost is
      an older screen for one pane, and the strip is where the reason was readable.*
- [ ] Run `ssh` to a host that asks for a password. **The strip appears while it asks.**
      Then `ssh` to a host that asks for nothing. *`readpassphrase` keeps `ICANON` and
      clears `ECHO`, which is the same shape as `getpass(3)`.*
- [ ] Run a program that reads a password in raw mode and draws its own asterisks — a TUI
      login form. **No strip.** *A stated limitation rather than a defect: that program
      cleared `ICANON` as well, so it reads as an ordinary full-screen program, and the
      strip claims only what was observed.*
- [ ] **The fifth thing, which is external control and is the one the strip does not
      name.** Turn External control on (§8c), and in a pane run
      `printf 'Password: '; stty -echo; read secret; stty echo; printf '\nsecret=[%s]\n' "$secret"`
      — the strip appears, on a prompt that needs no real password. From another terminal
      run `tervin ctl send-text --pane <id> "AT-THE-PROMPT"`, then the same line with
      `--submit`. **Both are refused**: the CLI exits 1 and prints the sentence naming the
      prompt, and Settings → Tervin Rules → recent decisions has a denial for each under
      `external tool “tervin ctl”`. Now press Return in the pane. It prints **`secret=[]`**.
      Send the same text once the strip has gone: it fills the pane as usual.
      *The `secret=[]` is the assertion here, not the quiet pane, and that is why the box
      asks for a shell that prints what it read. With echo off the bytes are on no screen,
      so "nothing appeared in the pane" would be just as true of a pane the text did
      reach. `text_from_outside_never_reaches_a_pane_reading_a_password` drives exactly
      this over a real socket and a real pty; what is left for a person is the real CLI and
      the strip on screen while both refusals happen. And one thing to read rather than
      tick: the strip's own copy says "screen not saved, broadcast held, paste not kept"
      and does not mention this fifth refusal. That is a stated gap — the strip describes
      what this pane is doing, and whether a socket is listening is not that.*

## 9j. A `tervin://` link, which navigates and cannot run

**Mostly automated, and the automated half is the whole security argument.**
`crates/tervin-app/tests/url_scheme.rs` puts a table of hostile links through the real
parser and asserts each is refused by the name of the rule that refused it —
`tervin://run?cmd=rm%20-rf`, a query smuggled onto a verb that *is* accepted, a
traversal, the same traversal spelled `%2e%2e`, a project outside both roots, a symlink
that leaves them, a Thread that was never recorded. It also reads the section of
`commands.rs` and the handler in `lib.rs` that a link reaches and fails if either
mentions a way to start a process, write to a pane, start an agent or answer a
permission. What no test can do is register a scheme with LaunchServices, which is what
this section is.

**Build first**, for the reason §9g gives: `tauri dev` bundles nothing, so a
`tervin://` link reaches a development build not at all. `pnpm app:build`, then launch
`target/release/bundle/macos/Tervin.app` from Finder once so LaunchServices records the
claim. A refusal is logged at `warn`, which the default filter shows — to watch them
arrive, start the executable inside the bundle from a terminal
(`Tervin.app/Contents/MacOS/*`) instead of double-clicking, so its stderr is somewhere you
can see it.

- [ ] `open 'tervin://project/Users/<you>/code/<a project of yours>'` from a terminal,
      naming a git repository that is not the one already open. **Tervin comes forward
      and is pointed at that project**: press **Refresh** in Review and the status it
      draws is that repository's, on that branch. *This is the exit criterion. Review is
      what to look at because it asks the host, which is the half that moved.*
- [ ] The same link again from a browser: put it in the address bar of Safari or Chrome
      and press Return. Same result, and the browser asks first. *That prompt is the
      operating system's, not Tervin's, and it is the last thing between a page and this
      handler.*
- [ ] **The rest of the window arrives with it, without being touched**: the identity
      button in the top bar names the new project, the Blocks list is that repository's,
      and the file explorer's `.tervin/` listing is the one that came with it. *The host
      emits `link://opened` and `App.tsx` takes the same adoption path the picker takes —
      one `adoptProject`, so the caches a new project rebuilds cannot differ by route —
      without which the two halves of the app describe different projects while `@path`
      completion and triggers resolve against the new root.*
- [ ] `open 'tervin://run?cmd=id'`. **Nothing happens at all** — no window comes forward,
      no notice appears, no `id` runs. The log line reads `a tervin:// link was refused
      (unknown_verb)`. *Also the exit criterion. Nothing is shown on purpose: a sentence
      on the notice rail chosen by whatever sent the link would be a web page writing
      into the workspace.*
- [ ] `open 'tervin://project/etc'` and `open 'tervin://project/Volumes'`. **Refused**,
      logged as `outside_the_roots`, and the window does not move. *A link is not a
      person naming a project, so there is no confirmation sheet here — unlike clicking
      a path in your own terminal, which gets one.*
- [ ] `open 'tervin://project/Users/<you>/code/<a project>?cmd=id'`. **Refused**, logged
      as `carries_a_query`, although the verb and the path are both fine on their own.
- [ ] Copy a Thread id out of the Deck and `open 'tervin://thread/<that id>'`. **Tervin
      comes forward with that conversation open on the Agents surface**, timeline and all.
      Do it again for a Thread whose session has *ended*: it opens the same way and the
      composer is not offering to continue it. *A link opens a record. An agent restarted
      by a link would be a web page starting a process, which is the one thing this whole
      slice exists to make impossible.* Then `open 'tervin://thread/thr_invented'`:
      **nothing happens**, logged as `no_such_thread`.
- [ ] With Tervin **not running**, `open 'tervin://project/<a project of yours>'`.
      Tervin launches and opens that project. *The event arrives once the loop is up,
      whether the app was already running or the click started it.*
- [ ] Build an `.html` file with `<a href="tervin://run?cmd=id">` and click it in a
      browser. **Nothing runs.** *The point of the whole slice: this is where a
      `tervin://` link actually comes from.*

## 9k. "Open in Tervin", which is in the Services submenu and not the context menu

**Partly automated, and the automated half is the joint rather than the menu.**
`crates/tervin-app/tests/url_scheme.rs` drives every folder name that means something to
a url parser — a space, `?`, `#`, `%`, `100%`, `one%2e%2etwo`, `café` — through the same
`navigation_for` a link goes through, and asserts that each opens the folder it names and
that a folder outside the open project and your home directory is refused as
`outside_the_roots`. It reads `Info.plist` with `plutil` and holds the selector, the menu
words and the send type against the constants this code answers with, and it reads
`install_services_menu` in `lib.rs` and fails if it mentions a way to start a process,
write to a pane, start an agent or answer a permission. Two lib tests fill a real
`NSPasteboard` both ways a Service can arrive — file url items, and the older
`NSFilenamesPboardType` — and assert the reader gets a path out of each. What no test can
do is put an entry in a menu, which is what this section is.

**Build first**, exactly as §9j says, and for the same reason: LaunchServices reads
`NSServices` out of a registered bundle, so a development build offers nothing. `pnpm
app:build`, then launch `target/release/bundle/macos/Tervin.app` from Finder once. **If
the entry does not appear**, the Services cache has not caught up: run
`/System/Library/CoreServices/pbs -flush` and look again. *Tervin does not call
`NSUpdateDynamicServices` at launch — that one re-reads services installed into
`~/Library/Services`, and Tervin's is in its bundle, so the call would make every launch
wait on a system-wide rescan for nothing.*

- [ ] In Finder, right-click a git repository inside your home directory that is **not**
      the project Tervin has open. **"Open in Tervin" is in the Services submenu**, one
      level down — not at the top of the context menu. Choose it. **Tervin comes forward
      and is pointed at that folder**: press **Refresh** in Review and the status it draws
      is that repository's, on that branch. *This is the exit criterion.*
- [ ] Look at the top of that same context menu. **There is no "Open in Tervin" there**,
      and Settings › macOS › Services and Finder says so in as many words. *The mockup
      asked for the top-level item; that one is a Finder Sync app extension, and an
      extension has to be signed with the app hosting it.*
- [ ] Select a **file** and right-click it. **No "Open in Tervin" anywhere.** *Declared
      for `public.folder` only: a `Navigation` names a directory or a Thread, and an entry
      that appeared beside a `.txt` and then did nothing is worse than no entry.*
- [ ] Select **two folders** at once. The entry is offered — macOS decides that, not
      Tervin — and choosing it **does nothing**, logged as `did nothing: a Services
      invocation named 2 folders`. *A project root is singular, and picking one of two on
      pasteboard order would be Tervin deciding which you meant.*
- [ ] Right-click a folder **outside** your home directory and outside the open project —
      `/Applications`, or a folder on an external volume — and choose the entry.
      **Nothing happens**, and the log reads `a tervin:// link was refused
      (outside_the_roots)`. *This is the exit criterion's second half, and the silence is
      deliberate rather than missing: a service provider reports a failure by writing to
      an out-parameter before it returns, and by then nothing has been decided — the
      deciding is on another thread. The capability row states it.*
- [ ] Open the same Services submenu from **inside another application** — TextEdit's
      **TextEdit › Services**, say, with a folder on the pasteboard. Same entry, same
      result. *The Services menu is not Finder's; the entry is in every application's.*
- [ ] System Settings › Keyboard › Keyboard Shortcuts › Services. **"Open in Tervin" is
      listed under Files and Folders**, and can be given a chord there. *If it is absent,
      `pbs -flush` and reopen the pane.*
- [ ] With Tervin **not running**, right-click a folder and choose the entry. Tervin
      launches and opens it. *The provider is installed in `setup`, which runs before the
      first service message can be delivered.*

## 9l. Touch ID on a high-risk approval, which no test can press

**Mostly automated, and the one thing that is not is a finger.**
`crates/tervin-app/tests/approval_decision_path.rs` drives everything around the sensor
against the real thing — a real `AppState`, a real classification of a real `sudo` line, a
real settings row, and the real `resolve_request` all three answering surfaces run. What it
cannot do is produce a fingerprint, so the sensor is the one thing stood in for and this
section is the prompt itself. `canEvaluatePolicy` *is* called for real by
`this_machines_own_answer_about_touch_id_comes_from_the_framework`, which is what holds the
hand-written `LAContext` binding to the framework.

This works in `pnpm app` as well as in a built bundle — LocalAuthentication needs no
application bundle, unlike Notification Center. **Needs a Mac with an enrolled
fingerprint**; without one, Settings › macOS reports so and the switch cannot be turned on,
which is the second half of the section.

- [ ] Settings › macOS › Security and system. **"Touch ID for high-risk approvals" reads
      "Partly" and its switch is off.** *Off is the shipped default and the mockup is wrong
      about it: a biometric prompt on somebody's first high-risk approval is hostile.*
- [ ] Turn it on, close Settings, reopen it. **Still on.** *It is a row in the settings
      table, read on every decision rather than at launch.*
- [ ] Have an agent — or the command bar — ask about `sudo launchctl list`. The approval
      sheet appears with **Critical** on it. Press **Approve once**. **A Touch ID prompt
      appears, and it names the command**, not just its risk level.
- [ ] **Cancel the prompt.** The sheet is still there, the command has not run, and an
      amber line in it says nothing was decided and the request is still waiting. *This is
      the exit criterion. A refusal that dropped the request would leave the agent waiting
      on a question that had disappeared.*
- [ ] Audit (Settings › Tervin Rules, or the Audit surface): **there is no row** for that
      attempt. *The audit table records decisions, and nothing was decided.*
- [ ] Press **Approve once** again and touch the sensor. The command runs, and **one**
      audit row appears — an ordinary approval, indistinguishable from one taken with the
      setting off.
- [ ] Ask about something ordinary that a rule of yours holds for review — anything the
      classifier puts below High. **No prompt.** *The gate is on risk, not on being asked.*
- [ ] Ask about `sudo` again and press **Deny**. **No prompt**, and the denial is recorded.
      *Requiring a fingerprint to say no would make the safe answer the one that can fail.*
- [ ] With the setting on, answer a `sudo` request from the **notification banner**
      (§8b) and cancel the prompt. A line appears on the notice rail saying nothing was
      decided, and the request is still in the sheet.
- [ ] Turn the setting off. A `sudo` approval goes through with no prompt at all.
- [ ] On a Mac with **no enrolled fingerprint** (or after enough failed attempts to lock
      biometry out): Settings › macOS reports what the machine said, and the switch is
      **disabled with that reason on screen** rather than silently dead. If the setting was
      already on, the switch stays *enabled* so it can be turned off, and an amber line says
      high-risk approvals are being refused rather than gated.

## 9m. The menu bar extra, which no test can see

**Mostly automated, and what is not automated is the strip itself.**
`crates/tervin-app/tests/menu_bar_extra.rs` builds the menu from a real `AppState` and
asserts what it offers and what each item decides: the approval half against the approval
sheet's own audit row, field by field; the Stop half in both directions — a Thread Tervin
holds a session for is handed to `thread_stop`, and one it merely watched is offered no
Stop at all. What no `cargo test` binary can do is put a status item in the menu bar,
because a status item belongs to a running application, so this section is the item
appearing and being pressed.

**Build first**, for the reason §9g gives, and then **hide the window** (⌘H) before each
check. The whole point of this surface is answering without switching back.

- [ ] Fresh launch, nothing running. The mark is in the menu bar; open it. **"Nothing is
      waiting"**, and one item that brings Tervin forward. *A menu with one item and no
      sentence looks like a menu that failed to load.*
- [ ] Start an agent, let it ask about `rm -rf build/`, and hide the window. Open the
      menu: the command is **named in full** under **Waiting on you**, with **Approve
      once** and **Deny** under it. Try it with a command containing `&&` — `git commit &&
      git push` — and read the item: **both ampersands are there.** *macOS reads a single
      `&` in a menu title as a mnemonic and eats it; this is the one surface where a
      misquoted command would be the whole failure.*
- [ ] Press **Approve once**. The command runs, and in Settings › Tervin Rules the audit
      row is an ordinary approval — actor `user`, authority `tervin`, scope `once`. Bring
      the window back: **the sheet is no longer asking.** *This is the exit criterion.*
- [ ] Ask again, and this time answer it **in the window** while the menu is closed. Open
      the menu: **that request is gone from it.** Now do the reverse — open the menu, and
      before pressing anything answer the request in the window, then press the menu's
      Approve. **A line on the notice rail says the request was already answered in
      Tervin**, and there is still exactly one audit row for it.
- [ ] With an agent Tervin started running, open the menu and press **Stop** under
      **Threads**. The Thread ends: the Deck shows it stopped, and if it was working in a
      worktree with uncommitted changes, a notice says where that worktree was kept. *The
      other half of the exit criterion, and the half a test can only take as far as the
      intention — `thread_stop` itself is `tests/thread_worktrees.rs`.*
- [ ] Start an agent **yourself in a pane** (`claude` at a prompt) and let Tervin observe
      it. Open the menu: it is in the Deck and **has no Stop here**. *Tervin holds no
      session for it, so a Stop would end the row and leave the process running.*
- [ ] With **Touch ID for high-risk approvals** on (§9l), answer a `sudo` request from the
      menu and **cancel the fingerprint prompt**. The window comes back to a notice saying
      nothing was decided and the request is still waiting, and the request is still in the
      sheet. *A press that decided nothing has to say so here: there may be no sheet on
      screen at all when you press it.*
- [ ] With Touch ID on, press Approve in the menu and watch the window while the prompt is
      up. **The window keeps painting** — a pane producing output goes on producing it, and
      the prompt itself appears. *The decision runs off the main thread on purpose. On the
      thread AppKit delivers the press on, the wait would freeze every window in the
      process and the prompt would never be drawn at all.*
- [ ] Hover the mark with ten Threads running. The menu shows the first eight and a line
      reading **"2 more waiting"**. *A menu that ran off the bottom of the screen would be
      worse than one that stops; one that stopped silently would be worse than both.*
- [ ] In dark mode, in light mode, and with a strongly tinted desktop wallpaper: **the mark
      is legible in all three.** *It is a template image, so macOS paints it in the menu
      bar's own colour.*

## 9n. AppleScript, which only the built app answers

The dictionary, the plist keys, the bundler's resource list and the handler
registrations are held against each other in
`crates/tervin-app/tests/scripting_dictionary.rs`, both directions, and `run workflow`'s
deciding half runs there against real workflow files on disk. What no `cargo test`
binary can do is receive an Apple event: `NSAppleScriptEnabled` lives in the bundle's
`Info.plist` and a test binary has no bundle, so whether `osascript` gets an answer at
all is this walk, on the built app.

**Build first** (`pnpm app:build`), for the reason §9g gives, and open the built app on
a project with a committed `.tervin/`. One fact to hold while ticking: the window's half
of `run workflow` is a listener on `scripting://run-workflow`, and it is asserted in
`ui/src/app.scripting.dom.test.tsx` against the payload the host emits. So the fourth box
below is not asking whether that listener works — it is asking whether an Apple event
reaches this process at all, which is the one link no test binary can stand in for.

Both verbs are behind Settings → **Bridge** → External control, the same switch §8c
walks. Start with it **off**, which is where a fresh profile is, and turn it on after the
first box.

- [ ] With external control off, `osascript -e 'tell application "Tervin" to new tab'`.
      `osascript` exits non-zero and prints the refusal, which names the switch and
      Settings → Bridge. **No tab opens**, and the denial is in the audit under
      **external tool “AppleScript”**. Read `pane count` in the same state: it answers.
      *The dictionary is registered at launch and macOS keeps delivering to it, so "off"
      here is a refusal in words rather than an absent door — unlike the socket, which is
      not there at all. The property answers because it discloses and cannot act.*
- [ ] Turn External control **on**, then the same command again. A tab opens in the
      window, and Settings › Tervin Rules › recent decisions shows the request and the
      decision under **external tool “AppleScript”** — not under your name. *An Apple event
      arrives on behalf of any process running as you; the audit must not launder that
      into a person.*
- [ ] `osascript -e 'tell application "Tervin" to new tab in "/"'`. Refused: `osascript`
      exits non-zero and prints the containment sentence — outside the open project and
      your home directory — no tab opens, and the denial is in the audit. *The same
      rule, from the same function, that `tervin ctl open-tab` and a `tervin://` link
      pass; a scripting route with a looser rule would be the loose rule.*
- [ ] `new tab in` a directory inside the project: a tab opens there, in that
      directory.
- [ ] `osascript -e 'tell application "Tervin" to run workflow "<name>"'` with the name
      of a committed workflow. The reply is the sentence claiming exactly what
      happened — asked, and **nothing was run** — and nothing did run: no pane received
      a line, no Block formed, and the audit's two rows name `run-workflow` with the
      workflow's path. That workflow's consent surface is open in the window, listing
      every line. *The reply still claims only asking, and that is what makes it true:
      whether a surface appeared is the window's to know, not the verb's.*
- [ ] `run workflow "no such thing"`. The error names the workflows this project
      actually holds, so the typo is correctable from the message alone. Two files
      claiming one name is also an error, naming both files — Tervin does not choose.
- [ ] Read all three properties — `pane count`, `project root`, `version` — and check
      each against the window: the pane count on screen, the open project, About. Then
      try to set one: it fails. *Nothing in this dictionary is settable, and `access="r"`
      is asserted by the suite; this box is macOS agreeing.*
- [ ] In Script Editor, File → Open Dictionary → Tervin: two commands, three read-only
      properties, and no `do script`. *Terminal.app's verb is deliberately absent — a
      script that wants to run a command line goes through `tervin ctl send-text
      --submit`, where Tervin Rules answers it.*

## 10. Persistence

**Partly automated.** `pnpm e2e:spec -- tests/e2e/persistence.e2e.ts` stops the
running application, starts another against the same profile, and asserts what
came back: the Blocks are the same rows, the pane reopens in the directory it was
left in, its output is above the line saying nothing there is running, and
restoring that output does not fabricate a second Block for a command that ran
once.

It stops the app with `SIGTERM`, which is not the same as ⌘Q — no `pagehide`
reaches the webview, so the store's flush-on-close never runs and the scenario
proves the save had already landed before stopping anything. **Quitting from the
menu is therefore still yours**, and it is the more common way to quit.

- [ ] Quit and reopen **from the menu, with ⌘Q**. Panes, tabs and layout return.
      *Partly automated: the restore half is, the ⌘Q half is not — see above.*
- [ ] With a **default terminal profile set that names a theme and a font size**, open
      an SSH pane from Connections — which belongs to no profile — then ⌘Q and reopen.
      It comes back on the workspace theme and the workspace font size, not the default
      profile's. *A restored pane is built from the default profile and then corrected;
      the appearance is the half that is easiest to leave uncorrected, and the result
      looks like a theme the pane chose for itself.*
- [ ] Scrollback is retained where you expect and discarded where you set it to
      be. *Manual: retention is a setting with a window measured in days.*
- [ ] Threads are listed and can be reopened. *Manual: needs a real Claude
      account to have made a Thread worth reopening.*
- [ ] Settings survive: theme, font, retention. *Partly automated:
      `settings-font.e2e.ts` covers the terminal font through a panel close and
      reopen, not through a restart.*

## 10b. Typefaces, with the network off

The one claim in the font work that no test in this repository can make.
`fonts.test.ts` drives a real production build and proves the emitted stylesheet
fetches four local `woff2` and nothing else; `glyphs.test.ts` decodes those files
and proves which characters they contain. Neither of them paints a frame. jsdom
has no font stack and no headless browser is wired up here, so "the first frame
is IBM Plex" is a screenshot and has to be taken by a person.

Turn Wi-Fi off — fully off, not just disconnected from a network — before
launching, so a face that was reached for remotely fails visibly rather than
arriving in time to hide the bug.

- [ ] Chrome text is IBM Plex Sans, not the system UI face. Its lowercase `a`
      and `g`, and the flat-topped `t`, are the quickest tells against SF Pro.
- [ ] An event tag in the inspector is IBM Plex Mono.
- [ ] No flash of a different face at launch, and no text invisible while the
      window is up.
- [ ] A key cap — `⌘T` in the empty-pane message, `⇧⌘P` on the agent profile
      header — draws its modifier symbol and its letter at the same weight and
      cap height. Key caps deliberately use the system mono face, because no
      bundled face has ⌘; a cap that looks like two typefaces spliced together
      is the regression `glyphs.test.ts` exists to prevent, arriving anyway.
- [ ] Change the terminal font in Settings. Key caps and event tags do not
      change with it; the terminal does.

**Status: not yet run.** This section was written when the fonts landed and the
build-side evidence was gathered; the visual half is outstanding, and until
someone ticks these boxes the claim "the app renders in Plex" is unverified.

**Manual, but no longer without pictures.** Every `pnpm e2e` scenario writes a
frame to `artifacts/e2e/screenshots/`, taken from the real window with the real
font stack. That is evidence a person can read rather than a judgement a machine
has made. Since spec 23.7.4 there are also committed baselines — three surfaces
under both chromes, at 720 and 1440 since 23.7.6, in `tests/e2e/baselines/` — and a
run goes red when one stops matching. **Neither reaches this section.** A
baseline was captured with the bundled faces already loaded, so it says the
window still looks the way it did with Plex present; it cannot say what the
*first* frame looked like, and it says nothing at all about the network, because
the lane does not control your Wi-Fi. That last half is not a gap somebody could
close later: turning the Wi-Fi off is a thing a person does to a machine, and
nothing in `pnpm e2e` reaches out to do it. The boxes below are still an eye's
job.

**One neighbouring claim is no longer manual, and it is not this one.** Since spec
23.7.3, `tests/e2e/appearance.e2e.ts` walks the real window and asserts that no text
outside the terminal renders below 10.5px, reading `font-size` as the WebView computed
it under both chromes. That settles the *sizes*. It says nothing about which **face**
drew them, which is what the boxes above are for: a fallback and Plex render at the same
size, which is exactly why this section needs an eye.

## 10c. A dim control says why, in the real webview

[`docs/INDICATION.md`](./INDICATION.md) is the list of every asynchronous transition and
what indicates it, and `ui/src/components/indication.dom.test.tsx` asserts the ones this
sweep fixed. Section 5 of that document rests on one thing a jsdom test cannot settle: a
browser is not obliged to open a `title` tooltip over a `disabled` element, because it
dispatches no pointer events to one. Where that mattered the sweep moved the sentence
into the row; where it left a `title` alone, it left it on an unverified premise, and
these boxes are how that premise gets settled rather than inherited.

**Status: not yet run.** Until someone ticks the first box, "these controls explain
themselves" is a claim about jsdom, not about the shipped app.

- [ ] Open the Notebook (§4d), leave the name field empty, and hover **New notebook**
      with the pointer still. Either the tooltip "Type a name first." appears, or it
      does not — write down which. That one answer decides all five `title`-only
      controls, listed in `INDICATION.md` section 5.
- [ ] If it does not appear: the same five controls need the sentence in the row rather
      than in the attribute, the way the pane menu's Copy item carries "nothing
      selected". Record it in `INDICATION.md` and change their verdict.
- [ ] Right-click in a pane with nothing selected. **Copy** is dim and the row itself
      reads `nothing selected` — no hover required. Select a word and right-click again:
      the row reads `Copy` alone.
- [ ] With a Thread that has ended, the mode picker beside the composer is dim and the
      words `no running process to set it on` are beside it. This one is deliberately
      not a tooltip, for the reason above.
- [ ] Answer a permission request and watch the moment between the click and the
      answer: the sheet reads **Recording your decision…** beside the buttons rather
      than simply going grey. On a fast local database this is brief; the box is
      whether the words appear at all, which reading the DOM in the inspector settles
      if the eye cannot.
- [ ] A dim control is dim by **opacity**, at 45%, and the pointer over it still becomes
      `not-allowed`. *Spec 20.12 was asked for `pointer-events: none` alongside the
      opacity and refused it, precisely so that the first box above stays answerable:
      turning pointer events off would guarantee the tooltip never opens and would take
      the cursor with it. If anyone adds it later, this section stops being a question
      anyone can answer.*

## 10d. Panes that outlive the window

**Partly automated.** `pnpm e2e:spec -- tests/e2e/reattach.e2e.ts` starts a real daemon,
connects a real window to it, kills that window with `SIGKILL` during a running `sleep`,
relaunches, and asserts the child is the same process id, that the daemon holds no more
panes than before, and that the pane says the session above it is still running rather
than that nothing is. `persistence.e2e.ts` does the same for an *exit* rather than a
crash, with two panes going different ways in one restore: a build that comes back
running under the reattached line, and a pane whose shell had already ended coming back
under the old one.

What those cannot cover is everything on the other side of the boundary: a daemon started
before this build, a daemon stopped while a window is watching it, and what any of it
*looks* like. Nor can they quit from the menu — see §10 — which is why the ⌘Q box below
stays: what the harness performs is a `SIGTERM`, and the daemon cannot tell that from ⌘Q
(the process ends and the socket closes either way), but the page's own last-moment flush
only runs for a real quit.

**Tervin never starts a daemon for you.** Panes are owned by the window unless you have
run `tervin daemon start`, and Settings → Environment says which is in force.

**`tervin` is on your `PATH` only if you put it there.** The Homebrew formula is the one
route that installs a shim, so on a build that arrived any other way the boxes below mean
`Tervin.app/Contents/MacOS/tervin daemon start`, and on one built here they mean
`target/release/tervin`. §11 records which route hands you which, and why the version that
route currently delivers cannot answer the subcommand at all.

A pane surviving the window is now observed for a crash *and* for an exit, which is what
lets Settings say a daemon-held pane comes back running. What no automated run has seen
is ⌘Q from the menu with a build in flight. No line moves for the difference either way:
each pane says on its own evidence whether it was taken back or replayed, so a restore
where some came back and some did not is never one claim about all of them.

- [ ] With no daemon running, open Settings → Environment. The **Pane supervisor** row
      reads *This window* and gives the reason. Quit and reopen: every restored pane
      carries `restored from your last session; nothing above is running`.
- [ ] Run `tervin daemon start`, then relaunch Tervin. The same row now names the
      socket. *A capability upgraded by evidence: the row says `daemon` only for one
      that answered a handshake.*
- [ ] Start a long build in a pane. Kill the window — Activity Monitor's Force Quit, or
      `kill -9` from another terminal — and launch Tervin again. The build is still
      running, its output is above the line `reattached; the session that wrote the
      output above is still running`, and typing into the pane reaches the same shell.
- [ ] The line under it reads `Blocks resume from here; a command already under way has
      no start marker to bracket against` — and check that it is true: the build that
      was already running produces **no Block** when it finishes, while the next command
      you type does. *This is the shortfall the line exists to disclose; a pane that
      said nothing would lose exactly the command you reattached to watch.*
- [ ] Do the same with a pane running `vim` or `less` when the window dies. The
      reattached pane says what could not be replayed rather than repainting a broken
      screen. *`1049h` and `1049l` are only meaningful as a pair.*
- [ ] Leave a build running for long enough to push more than 256 KiB of output, then
      kill and relaunch. The pane names the bytes it could not bring back and why.
- [ ] With a daemon running, a long build in one pane and a second pane whose shell you
      have ended with `exit`, **quit with ⌘Q** and reopen. The build is still running,
      its pane carries `reattached; the session that wrote the output above is still
      running`, and the other pane carries `restored from your last session; nothing
      above is running`. *One restore, two answers. The automated run performs a
      `SIGTERM` instead of ⌘Q, so this box is what covers the menu — and it is also the
      only route that exercises the flush the page does as the window closes.*
- [ ] Leave that build running, quit, and come back **the next day**. It is still there.
      *`IDLE_TIMEOUT` only collects a daemon holding nothing; the cap that would end a
      running one is seven days without a client. `tervin daemon start --idle-timeout
      10m` shortens the first of those and neither the second.*
- [ ] `tervin daemon stop` with that build running. It prints the count before it sends
      anything — `1 running pane ends with it` — and the build is gone afterwards.
      *Ending processes is what this command is for; printing the number first is what
      makes it a decision rather than a discovery.*
- [ ] Kill the window while a pane is running `claude` rather than a build, and relaunch.
      The process is still there — it is a child of a shell the daemon holds — and the
      pane is **not** listed as a Thread again. *Expected rather than observed: the
      reattach path builds its pane with no Thread on purpose, and nothing automated has
      watched what an agent pane does across one. This box is the only thing that would
      find out otherwise, so write down what you see.*

**What no pass here covers, because it is not built.** A second window attaching to the
same pane is stage 3 of `COMPETITIVE-SPEC.md` §3.8 and does not exist: Tervin builds one
window, and there is nothing to open a second one with. If you find yourself testing it,
you are testing something that has not been written.

### The ways a supervisor fails you

**Partly automated.** `cargo test -p tervin-app --test daemon_failure_modes` drives each
of these against a real daemon process: a daemon that is absent, one speaking another
protocol, one killed with `SIGKILL` while two panes are running, and a window asking a
*new* daemon for a pane the old one held. What it asserts is what the window recorded
about each pane, not that an event fired. What it cannot see is the screen, which is
what the boxes below are for.

The thing to be watching for in all of them is one sentence: **nothing may say a process
exited unless something watched it exit.** A lost connection is not an ending. The child
may still be running under a daemon this window cannot reach, and the whole of this
section is the difference between saying that and guessing.

- [ ] `tervin daemon stop` while Tervin is open, with a pane live. Each pane it held
      writes `the connection to this pane's supervisor ended`, its cursor disappears,
      and a strip along the bottom reads **Supervisor unreachable**. Nowhere does the
      pane say `process exited`, and no exit status is shown — none was observed.
- [ ] Type into that pane. Nothing is sent and nothing is echoed. *A pane that took
      keystrokes for a shell it cannot reach would be the failure this section exists
      to prevent, in miniature.*
- [ ] The rail carries one notice for the window rather than one per pane, and it ends
      by saying nothing was observed exiting.
- [ ] Settings → Environment, **Pane supervisor**: the row still says *Daemon* — a
      daemon owns those panes and this window does not — but the dot is amber and the
      socket is followed by `unreachable:` and the reason.
- [ ] Press **Reattach** with nothing listening. The pane says, in the backend's own
      words, that no daemon could be reached, and the offer stays. Now
      `tervin daemon start` and press it again: the new daemon has never held that
      session, so the pane says so. *Three different answers, and only one of them means
      the session is gone.*
- [ ] Press **New session** instead. A fresh shell opens in the same pane, below the
      output, and the strip's own copy has already said this leaves whatever was running
      where it is. *It is second for a reason: it recovers nothing.*
- [ ] Open a pane, then kill the daemon with `kill -9` rather than stopping it, and open
      a **new** pane afterwards. With a daemon started since, it opens through that one:
      the window looks for a supervisor again rather than keeping the connection that
      died. With **nothing** listening it does not open — the pane says, in the backend's
      own words, that no daemon could be reached on that socket, and so does every pane
      opened afterwards until one is started. *Both halves are the built behaviour, and
      the second is not a defect to file. Which process owns the panes is decided once,
      at launch; a window that quietly started opening its own would be handing out panes
      that end with it under a Settings row still reading `Daemon`, which is the claim
      §10d's amber dot exists to stop. `cargo test -p tervin-app --test
      daemon_failure_modes` drives the first half against two real daemon processes; the
      refusal is only checked here.*
- [ ] Start a daemon from an older build (or edit `PROTOCOL_VERSION` and rebuild), then
      launch Tervin. The rail carries the refusal at startup rather than leaving it in
      Settings, it names both protocol versions, and the daemon is **still running**
      afterwards — check with `tervin daemon status`. *Tervin never stops the process
      holding your builds to make room for itself.*
- [ ] With no daemon at all, launch Tervin. There is **no** notice about it. *The
      ordinary state of every terminal before tmux does not deserve an interruption on
      every launch; Settings states it, and a notice nobody needs is how people learn to
      dismiss notices unread.*

## 10e. The focus ring, which only a real window draws

Spec 20.12 moved the ring to `outline: 2px solid` the accent at `outline-offset: 2px`
and narrowed the terminal's exemption to xterm's own text area.
`ui/src/components/accessibility.dom.test.tsx` settles *which rule wins* — jsdom
implements the real `:focus-visible` heuristic, so a Tab in that lane is a Tab. What it
cannot settle is anything about pixels: jsdom performs no layout, so nothing there can
say whether a ring is clipped, or whether two rings on one small bar are legible.

**A window that lays things out exists now, and it does not reach any of this.** The
desktop lane's reason is narrower than jsdom's and it is worth stating rather than leaving
the older sentence to imply the gap closed: no scenario in it tabs to a control, and no
assertion in it mentions an outline. The twelve committed pictures are of a resting window
— whether a ring appears in any of them has never been looked for — and a picture could
only ever say the frame is unchanged, which is not what a box here asks. The first box also
needs a permission request on screen, and both visual specs run *first* in the suite by
name, before anything in the run has produced one.

- [ ] With a permission request on screen, press Tab repeatedly. Every control in the
      sheet takes a **2px teal ring sitting 2px outside its own border**, and the ring
      moves with the keyboard. The sheet's dimmed backdrop itself takes **no** ring at
      any point, including the moment it opens. *A ring around a full-bleed scrim is an
      accent line around the whole window, which is what this drew at 1px before anyone
      looked.*
- [ ] Scroll a pane up until **Jump to bottom** appears, then Tab to it. It is ringed,
      and the ring is the **lighter teal the bar's own hover uses** rather than the
      chrome's darker one — switch to Paper chrome and check it again, because that is
      the chrome the difference exists for. Confirm the ring is not cut off by the
      well's rounded corner or by the bottom edge of the pane.
- [ ] In vi-mode scrollback (§1f2) press `/`. The search field is ringed while it holds
      the keyboard. *It had no mark of any kind before: no border, no ring, and every
      unmodified key belonging to it.*
- [ ] Click a button with the mouse rather than tabbing to it. **No ring appears.** That
      is `:focus-visible` doing its job; a ring on every click is the thing that makes
      people ask for focus rings to be removed.
- [ ] Tab into a text field and watch its corners. They go from 5px to 4px while it is
      focused, because an outline follows the element's own radius and there is no way
      in CSS to round one without the other. The box is whether that one pixel is
      noticeable enough to be worth fixing — if it is, the fix is a radius on the focus
      rule that matches the control rung, not deleting the rule, which would give every
      bare icon button a hard rectangle.

## 10f. The pinned component vocabulary, at real sizes

Spec 20.9 pinned four control heights — 20 for a state chip, 22 inline, 26 for the
shell, 30 for a dialog's decisions — and `ui/src/design/components.test.ts` proves
nothing in the product writes a fifth. What no test can say is whether the set *reads*
right, because jsdom lays nothing out and there is no rendered pixel anywhere in the
lane. Two of the boxes below are about a change most likely to be reported as a
regression: the default button got two pixels shorter everywhere.

**There are rendered pixels now, and they say nothing about a height.** The desktop lane
measures three things off the running window — a corner, a fill and a `font-size` — and
control heights are not among them, so "26 not 28" is still a claim about
`ui/src/design/components.test.ts` and the stylesheet. The top bar's committed picture
holds eight of the product's buttons at each of two widths, so a ninth height appearing
*there* would turn a run red; that is one band out of a product, and it reports a change
rather than a number. Nothing in the lane produces a permission request, which is what the
second, third and fourth boxes need.

- [ ] Open any panel with a toolbar. Every unmarked button is **26px**, not 28. It was
      28 and the product wrote `.btn-sm` at twenty-one call sites to get back to 26, so
      the visible change is that the two sizes are now one. *If a row of controls looks
      cramped rather than tighter, that is the box: say which row.*
- [ ] Put a permission request on screen. Its decisions along the bottom are **taller
      than a toolbar button and have a slightly softer corner** — 30px at radius 6,
      the only control in the product at either. Beside them, "Answer in the inspector"
      is deliberately *not* one of those: it is the control that says nothing has been
      decided.
- [ ] In the same sheet, the three facts under the command each carry a **visible
      label** — Working directory, Host, Requested by — in a column of their own. They
      used to be three bare strings with the labels only in a tooltip. Check the paths
      do not wrap under the labels at a narrow window.
- [ ] Move that request into the inspector. The command appears in a **dark slab with a
      rounded corner**, drawn on the same near-black the terminal is drawn on. Switch to
      Paper chrome: the slab must stay dark and its text must stay legible, and the rim
      around it must not read as a raised bevel.
- [ ] With uncommitted changes, look at the inspector's **Changed files**. The paths are
      **teal**; the +/M marker before each one is not. This is the only teal *text* in
      the product. Hover one — it lightens. *If teal text has appeared anywhere else,
      that is a bug regardless of how good it looks.*
- [ ] Open the command palette. Rows have **no rule between them and no accent edge**;
      the selected row is a fill only, and hovering a row selects it. Walk it with the
      arrow keys and with the pointer alternately and confirm they are the same mark.
- [ ] In the top bar, a surface with something waiting shows a **bare number** beside its
      label — no chip, no fill, no border — and the number does not shift the label as it
      goes from 9 to 10.
- [ ] Settings → Appearance: each chrome button carries a **26px square** split
      diagonally between that chrome's page colour and its well. Both squares look the
      same whichever chrome is in force; only the button's pressed state moves.

## 10g. The five zones, and the comparison that was not made

Spec 20.8's exit has two halves. The mechanical half is built: `design/accent.test.ts`
enumerates every rule that reaches for teal and proves the accent fills nothing wider
than 30px, and `app.zones.dom.test.tsx` proves the top bar declares no fill while the
status rail declares one.

**The other half was not performed, and this is the record of it.** The exit reads
*"measured screenshots match the reference build's zone dimensions at 1440px"*, against
`Tervin Workspace v3.dc.html`. That file is not in this repository. `docs/reference/`
holds the **v2** mockup, which spec 20 supersedes and which carries at least one
decision the product deliberately refuses (`ROADMAP.md` and spec 18 both record the
bypass-mode entry in its keyboard table). So there is nothing here to measure against,
and every number below is Paper Chrome's brief rather than the build's — which is the
order the spec itself sets when the two disagree, so the numbers are not in doubt; only
the *comparison* is missing. **That comparison is still missing and always will be from
here**, because what it was to be made against is a file this repository does not have.
Spec 22's baselines landed and they are pictures of *this* build; nothing anywhere can
turn them into a comparison with another one.

**Two of the numbers below have been measured since, out of the committed pictures rather
than off a running window.** At scale factor 2, `tests/e2e/baselines/<chrome>/top-bar@1440.png`
is 88 device pixels tall and `status-rail@1440.png` is 52 — 44 and 26 CSS pixels, the two
heights the brief names, at both stored widths under both chromes. Read that as what was
approved, not as an assertion: `every_baselined_surface_matches_the_picture_committed_beside_it`
goes red when either height *changes* and would go equally green on a bar that had been 48
since the day the picture was taken. The clause the pictures cannot reach at all is the
second one — both are photographed on the Terminal surface only, so "neither moves when the
surface changes" is untested. The other six boxes are colour and visibility
judgements: `the_well_is_the_darkest_surface_the_window_paints` measures the bar, the rail
and the page around the well and reports all three, but the only thing it asserts is that
the well is darker than each of them. Whether the rail reads as a floor rather than as the
brightest band is not in it.

These are the questions the lane cannot answer:

- [ ] At a 1440px-wide window, the top bar is **44px** and the status rail is **26px**,
      and neither moves when the surface changes.
- [ ] The bar has **no fill**: it is the same colour as the surface area under it, with
      a single hairline between them. Under Paper especially — a filled bar there reads
      as a ledge the window hangs from, which is what this is checking for.
- [ ] The rail **is** filled, one step off the page, and it reads as a floor rather than
      as the brightest band in the window. Switch chromes and confirm the direction
      holds: darker than the page under Paper, lighter under Graphite.
- [ ] Both hairlines are the **same colour and equally visible**. The rule under the bar
      was drawn in a fill token until 20.8 and was effectively absent under Paper, so
      this box is specifically about the light chrome.
- [ ] The three buttons in the bar — identity, agent profile, Settings — have a
      **visible 1px outline** under Paper. All three overrode it to a fill token.
- [ ] Open Settings. Its button takes a **teal 1px border and teal label**, and that is
      the only teal outline in the bar.
- [ ] Hover a Block row. The **2px left mark** is visible under both chromes. It was
      drawn in `--panel2` — within one level of the hover fill under each — so this had
      been invisible since spec 20.4 and no test could see it.

## 10h. The one overlay card, which only a real window separates from the page

Spec 20.10.1 moved every dialog in the product onto `.overlay-surface`. Thirteen of
them drew the card themselves — three fills between them and the shadow on none — so
`design/overlays.test.ts` and `components/overlays.dom.test.tsx` now prove which
declaration each one reaches for. Neither can prove the thing the change was made for:
jsdom resolves no `var()` and lays nothing out, so "the card lifts off the page" is a
question with no answer in *that* lane.

**The baseline exists now, and it is one card of the nineteen.** `tests/e2e/baselines/`
holds the keyboard reference photographed with a 60px margin around it, under both chromes
at both widths, precisely because `--shadow-overlay` is drawn outside the border box and an
unpadded crop cannot see it — so a card that stopped lifting off the page turns a run red
for that one dialog. Beside it,
`an_overlay_draws_the_corner_its_token_specifies` opens the palette, Settings and the
keyboard reference under both chromes and asserts each card's four computed corners equal
`--radius-lg` as the document resolves it. That settles the *corner* clause of the third
box for exactly one of the six dialogs that box names — the palette; saved commands,
command history, paste history, directory jump and Universal Search are opened by nothing
in the lane.

What none of that settles is every box's actual verb. A picture reports change, not
correctness: whether the card is warmer and lighter than the page, and whether the shadow
reads as a lift rather than as a black halo, was judged once — by the person who approved
the twelve pictures — and a build nobody has approved a picture for is exactly the case
these boxes exist for. `the_well_is_the_darkest_surface_the_window_paints` measures the
palette's card against the page behind it under both chromes and prints both, and asserts
only that neither is as dark as the well.

**Under Paper especially.** Under Graphite the old cards were merely inconsistent;
under Paper two of nineteen were *darker* than the page they floated over and the other
nine barely separated from it, which is the defect this closes.

- [ ] Open the command palette, then Settings, then the keyboard reference, under
      **Paper**. Each card is very slightly *warmer and lighter* than the page behind
      it, and each casts a soft shadow well below itself. *If any dialog reads as a
      grey panel sunk into the page, that is the old `--raised` fill and it is a bug.*
- [ ] Same three under **Graphite**. The relationship inverts — the card is lighter
      than a darker page — and the shadow is still visible rather than a black halo the
      size of the dialog.
- [ ] Compare two dialogs side by side across a session: palette, saved commands,
      command history, paste history, directory jump, Universal Search. They are the
      **same fill, same corner, same edge, same shadow**; only their widths differ.
- [ ] Put a **high-risk** permission request on screen. Its card is outlined in amber
      while every other dialog is outlined in the hairline — and the corner, the shadow
      and the border width are unchanged. Then a **low-risk** one: no amber, and the
      card is indistinguishable from the palette's.
- [ ] Give that sheet a long command and several reasons. **The card itself scrolls**,
      and the rounded corners still cut the content at the top and bottom rather than
      letting it run square to the edge.
- [ ] Close a tab with something running, paste more than a screenful, and open a path
      outside the project. All three headings are the **same size and weight as
      "Approval required"** on the permission sheet. They were a rung smaller and
      noticeably heavier until this slice, so this box is about them matching.

## 10i. The terminal's own surfaces, at the pixel

Spec 20.10.2 restyled everything around the well. `design/terminal-surfaces.test.ts`
does the arithmetic against the stylesheet and
`components/terminal-surfaces.dom.test.tsx` proves which rule reaches each element, but
jsdom lays nothing out and resolves no `var()` — so alignment, colour and the face a bar
is drawn in are all questions with no answer in that lane.

**Spec 22's baselines exist and none of them can ever be of this section, by rule rather
than by omission.** A pane draws the developer's own `user@host` prompt and the run's
temporary profile path, so `NEVER_IN_A_BASELINE` in `tests/e2e/visual.ts` refuses any crop
that overlaps the well — geometrically, before a picture is taken, and
`a_surface_holding_a_pane_is_refused_before_any_picture_is_taken` drives that refusal on
purpose. It is why the one committed overlay card is photographed over the Plan surface
and not over a workspace. Every box below but the last is drawn on or beside a pane, so a
stored picture is not the instrument for any of them and no slice makes it one without
first deciding to photograph somebody's shell. The last is the agent composer's file
picker, which needs a Thread — and both visual specs run before the suite has produced
one, for the reason §10j gives.

- [ ] Open the Blocks panel with a dozen finished commands in it. **A Block's status dot
      is on the same left edge as the word "Blocks" in the header above the list.** It
      was two pixels right of it; the fix subtracts the row's 2px marker border from its
      inset, so if the dot sits proud of the header again that subtraction has been
      undone.
- [ ] Annotate a Block, and turn Guided mode on so a row draws its explanation. **Both
      lines start directly under the command**, not under the dot and not right of the
      command. The note was six pixels left of it before this slice.
- [ ] Hover a Block row. A 2px line appears down its left edge in the hairline colour —
      not teal, which belongs to a row that is *selected*.
- [ ] Set a **terminal profile with a distinctive font** — something obviously unlike the
      workspace default — and open a pane on it. Run a long command so the sticky header
      appears. **The `$ command` in the header is drawn in the pane's font, matching the
      output two lines below it.** It drew the workspace font until this slice, which is
      only visible when the two differ.
- [ ] In that same pane, trigger a password prompt (`sudo -k; sudo true`) while a
      broadcast is on. The two marks stack on the top edge, **the same height as each
      other**, with the sticky header directly under them and no overlap.
- [ ] Enter vi-mode scrollback and press `/`. **The strip does not grow when the field
      opens.** It grew by nineteen pixels before this, because the field carried a form
      control's padding inside a 22px bar.
- [ ] Open an SSH pane and let its session end, under **Paper**. The `remote` label above
      the well and the exit notice below it are **the same grey**. They were two
      different ones, one lighter than the page and one darker.
- [ ] Type `@` in the agent composer to open the file picker. Its rows look like the
      command palette's — selection is a **fill and nothing else**, with no accent border
      down the left of the current row.

## 10j. The agent surfaces, and the columns nothing lays out

Spec 20.10.3 restyled `ThreadPanel`, the Deck and the inspector, and re-measured the
fixed columns in all three. `design/columns.test.ts` sums advances out of the bundled
`woff2` and `components/agents.dom.test.tsx` mounts the surfaces under both chromes and
under every mono face the picker offers — but jsdom performs no layout, so *"the runtime
name does not paint across the state beside it"* is a claim about a font file rather
than about a screen.

**Spec 22's baselines exist and none is of an agent surface, for a reason in the harness
rather than in the design.** Both visual specs run *first* in the suite, by name in
`wdio.conf.ts`, so that no earlier scenario has left anything on screen — which means they
run before the run has produced a Thread at all. A picture of the Deck or of a timeline
would need one, and a Thread created for a picture is then in the window for every scenario
after it, including the twelve pictures. It would also carry timestamps and durations,
which is the shape of content a stored picture is worst at. So the columns below are still
measured against a font file in `design/columns.test.ts` and judged, if at all, by an eye.

- [ ] Open the Deck with three or four Threads in it and **run your eye down the state
      column**. Every state starts on one edge, including the background-task rows at
      the bottom. Those sat two pixels right of the Thread rows' until this slice, from a
      copied width that stopped following the spacing rung it was derived from.
- [ ] Rename an agent profile to something long — *"Claude Code — work account, opus"* —
      and look at the Deck. The name **ends in an ellipsis** and the state beside it is
      untouched. Before this slice the tail of the name was painted over the state.
      Hovering the name shows the whole thing.
- [ ] Open a Thread with a `permission.requested` event in it. The event's name and the
      summary beside it **do not touch**, and neither does the clock left of the name.
- [ ] Set the terminal font to each of the faces in Settings → Terminal font and go back
      to the Thread each time. **Nothing in the timeline moves.** The columns are drawn
      in the interface face, not the terminal's; if a column changes width with the font
      then something in it has been given `.mono` and the column can no longer be
      measured.
- [ ] Compare the Thread timeline with the inspector's activity card side by side. The
      rows have **the same left marker and the same rhythm**; they were two inline
      geometries two pixels apart in vertical padding.
- [ ] Defer a permission request into the inspector. The card's corner is a hair rounder
      than a button's and clearly tighter than the card around it — 6 between the
      control's 5 and the panel's 8 — and its edge is **the risk colour**, red at
      critical, amber at high, and the neutral hairline at low.
- [ ] Under **Paper**, check the inspector's changed-file list. The one-letter change
      markers line up in their own column and the paths all start on the same edge.

## 10k. Review, at the width the columns actually get

Spec 20.10.4 moved Review's changed-file list into a 236px column beside the diff and
gave it a 172px docked placement for the one-column layout. `design/review.test.ts`
holds the numbers against the argument for them and
`components/review.layout.dom.test.tsx` proves which rule reaches each placement — but
jsdom lays nothing out, so *"the path is readable in 236 pixels"* is a question only a
window answers.

**A real window answers part of one box now, and it is the narrow half.**
`the_shell_collapses_at_the_width_App_declares_and_not_at_the_pixel_below_it` drives Review
across the threshold in a real window and asserts that at 859 the surface draws a
`Repository` control to bring its collapsed column back and at 860 it does not — reached
from the far side each time, which is the crossing a person makes by dragging. That is the
collapse *happening*; it is not the third box below, which asks where the list ends up and
whether the diff keeps its width. No picture is stored of Review, deliberately: three
surfaces are stored and no more, because a suite of thirty is one whose diffs get approved
by reflex, which is the failure the spec names and treats as worse than having none. So
everything about the 236px column, the shrink weights on `.path-label` and the sign column
staying put is still an eye's job.

- [ ] Open Review on a repository with a dozen changed files across several
      directories, in a wide window. **The list stands to the left of the diff and the
      diff runs the full height of the surface.** It was a band across the top before
      this slice, and the diff started a fifth of the way down.
- [ ] In that list, find two files with the same name in different directories —
      `mod.rs`, `index.ts`. **Both file names are drawn whole**, with as much of the
      directory in front of each as fits and an ellipsis where it does not. The name is
      the last thing to go; if a row ends in `…` with no file name in it, the shrink
      weights on `.path-label` have been flattened.
- [ ] Drag the window down to 720px, the narrowest it opens at. **The list docks above
      the diff** rather than standing beside it, and the diff keeps the full width.
- [ ] With a file selected, look at the left edge of its row. It is the **2px teal
      border** every other list in the product marks a selection with. It was an inline
      fill that under Paper was *darker* than the panel behind it.
- [ ] Zoom the terminal font up (`⌘=` several times) and go back to Review. **The line
      numbers and the `+`/`−` signs stay the size they were**; only the code grows. The
      sign column used to grow with the code inside a fixed 12px box and painted over
      the first character of each line.
- [ ] Switch to side by side. **The code starts on the same edge in both panes**,
      whether a line number is three digits or five. It did not before this slice.
- [ ] Look at the repository panel to the left. Its branch line, its group headers and
      its paths all start on **the same edge as the `Repository` label** above them, and
      an unmerged file is marked `!` where an untracked one is `?` — both were `U`.

## 10l. Plan, History and the project's instructions, where the labels are read

Spec 20.10.5 restyled `PlanSurface`, `HistorySurface` and `ProjectInstructions`, which
between them hold eleven of the forty-one `.label` call sites — so this is the slice
where spec 20.6's move of that rule to 10.5px uppercase mono is judged at real strings.
`design/columns.test.ts` measures every literal label against the narrowest panel header
the product can produce and `components/plan-history.dom.test.tsx` mounts all three under
both chromes, but neither renders anything: *"a tracked capital label at 10.5px is still
readable"* is a question only a screen answers.

**A screen answers one half of it now, and it is the half that is arithmetic.**
`no_text_in_the_chrome_renders_below_the_floor` walks every element under `#root` that
draws text of its own in the real WebView, under both chromes, and asserts none renders
under 10.5px — so a `.label` that had quietly fallen below the floor turns a run red. That
settles the *size*. Whether a tracked capital at that size reads as a name at a glance is
the question every box below actually asks, and no assertion in any lane is an answer to
it. The Plan surface is the one this lane does see, and only as a backdrop: it is what the
committed overlay card is photographed over, because it is the emptiest surface in the
product with no Thread selected. Nothing compares the Plan surface itself.

- [ ] Open History and read the section labels down the surface — `COMMANDS`, `ABOUT
      THESE RESULTS`, `SLOWEST HERE`. Each one **reads as a name at a glance** rather
      than as something to be spelled out. Two labels in this slice's surfaces were
      sentences and are now `RETENTION` and `MCP SERVERS`; if a new one takes more than
      about twenty-seven characters it has stopped being a label.
- [ ] With commands running in two panes, watch History's header while one of them
      finishes. The counts **change without the line reflowing** — `3 blocks · 2
      running` becoming `4 blocks · 1 running` moves no character sideways.
- [ ] Look at the five facts in History's right column under **both chromes**. The keys
      sit in one column, the numbers start on one edge, and the amber on `Failures` and
      `Truncated` is **visible against the panel** rather than the same grey as the
      three facts above it.
- [ ] Open a Plan with more than nine steps. The **step numbers are right-aligned in one
      column** and every description starts on the same edge, including step 10.
- [ ] Zoom the terminal font up several times (`⌘=`) and go back to the Plan. The raw
      plan under *As the agent wrote it* **stays the size it was**. It used to be sized
      by the terminal's own preference, so zooming a pane resized an agent's prose in a
      chrome panel.
- [ ] Trigger the other rendering of that text: a Thread whose plan is a paragraph rather
      than a list. The plan appears in the list column **in the same face and the same
      slab** as the detail column's copy. It used to be a bare `<pre>`, which the webview
      draws in its own default fixed font at its own default fixed size.
- [ ] Settings → Agents → *What this project already tells agents*. The filenames all
      start on **the same edge as the `INSTRUCTIONS IN FORCE` label** above them, and
      their descriptions start on one edge too, including the row that says `Copilot
      instructions`.
- [ ] Change the terminal font to the widest face in the picker and look at that list
      again. The filenames are drawn in it — they are machine text — and **no row's
      description has moved**.

## 10m. Settings, which is the largest surface and the last one restyled

Spec 20.10.6 is the last slice of the design pass. `settings.chrome.dom.test.tsx` reads
the rail, the framed lists and the choice rows back through the shipped stylesheet, and
`design/columns.test.ts` measures the eleven fixed widths this panel reserves — but jsdom
performs no layout, so everything below is a question a screen answers and nothing else.

**This dialog is opened on every desktop run and none of it is looked at.** The lane opens
Settings under both chromes for two purposes and no more: `pinChrome` goes through the
Appearance section to choose the chrome each picture is taken under, and
`an_overlay_draws_the_corner_its_token_specifies` and
`no_text_in_the_chrome_renders_below_the_floor` treat it as one of the three cards they
measure — its corner against `--radius-lg`, and every piece of text in it against the type
floor. Neither reads a rule, a rail mark, a frame or a swatch. No picture of it is stored
either — three surfaces are stored and no more — and the one card that is stored is the
keyboard reference precisely because it draws the keymap and nothing that comes off the
machine it is running on.

- [ ] Open Settings under **Paper** and walk the rail with the arrow keys or the mouse.
      The current section is marked by a **teal edge on its left and a heavier label**,
      and the row it marks does not sink into the rail. It used to be filled with
      `--raised`, which under Paper is darker than the card the rail sits on.
- [ ] Walk it again under **Graphite** and confirm nothing moves sideways as the
      selection travels: the 2px mark is reserved on every item, so the labels stay on
      one edge.
- [ ] Look at any framed list — the keybinding editor, the shells, the macOS rows. There
      is a rule **between** rows and **none under the last one**, and the frame's corner
      is the same one the permission card in the inspector uses rather than a button's.
- [ ] Settings → Shell integration → *Aliases and functions*, on a machine with a lot of
      aliases. That list and the audit log under Tervin Rules have **no rules between
      their rows** — they are read as a block — while every other list in the dialog has
      them. Judge whether the distinction reads as deliberate.
- [ ] Settings → Tervin Rules → *Audit log*, on a machine set to a **12-hour clock**.
      Every timestamp fits its column and none of them paints across the actor beside it.
      This is the case the column was too narrow for; if a locale produces something
      longer still, it ellipsises and the whole stamp is in the row's tooltip.
- [ ] Same list, with a Thread from an ACP agent in it: the actor column holds
      `claude-code-acp` whole.
- [ ] Appearance → the palette grid. Every card's colour strip is **one size with one
      corner**, and each chip has a faint edge against the well — including a palette
      whose `ansi black` is the well itself, where the edge is the only thing drawing it.
      Compare with the sixteen-slot strip in the palette editor: the two are the same
      chip.
- [ ] Appearance → *Terminal font*. The specimen is a slab of the **well** — dark under
      both chromes — and its corner is the well's rather than a button's; the ligature
      preview four fields down is **chrome** material, because it previews Tervin's own
      monospaced text rather than the terminal's.
- [ ] Terminal profiles, on a profile with a palette and a font set. The detail line
      under the row starts **under the profile's name**, clear of the radio button. This
      is the one indent in the panel that is a number rather than a sum: a native radio's
      box is drawn by the platform and nothing in the stylesheet can read its width.
- [ ] Look at any checkbox or radio in this dialog closely, under both chromes. The
      element rule for `input` gives every field a 1px border, a `--bg` fill, a 5px
      corner and 10/12 of padding, and checkboxes and radios are not excluded from it.
      **Whether the shipped WebKit applies any of that to a native checkbox has never
      been checked**, and it was not changed here — a fix would either be a no-op or
      would move every checkbox in the product, and nothing available in this repository
      can tell which. Record what you see.
- [ ] Settings → macOS, and Settings → About. The section's own heading is **larger than
      the group names under it**. It used to be smaller, which read as the groups being
      the headings and the section being a caption.

## 10n. A profile with nothing in it, which is the state no test starts from

Spec 20.13. `components/empty.dom.test.tsx` enumerates every empty state in the product,
mounts twelve of the surfaces with nothing in them, and reads the offered chord back out
of the rendered key cap — so what is left below is what a *fresh profile* looks like end
to end, which nothing in this repository can assemble.

Start from a profile Tervin has never opened: move `~/Library/Application Support/tervin`
aside, keep it, and put it back afterwards. This is the only way to reach first run and
the empty product at the same time.

**The desktop lane starts from a fresh profile on every run and still reaches none of
this.** `wdio.conf.ts` builds a throwaway `HOME` and seeds a workspace into it, which is
the opposite of what these boxes need: they are about the product with *nothing* in it, and
the run's first act is to put something there. `tests/e2e/fixture.ts` writes
`('onboarding', 'skipped')` into the seeded database, so the first screen is never drawn
and nobody presses **Skip setup**. Nothing in the lane walks the seven surfaces empty or
renames `~/.ssh/config` aside either. The one place the lanes touch is the type floor —
`no_text_in_the_chrome_renders_below_the_floor` reads the sentences a full workspace draws,
not the ones an empty state does.

- [ ] Press **Skip setup** on the first screen. What is behind it is a terminal with a
      shell at a prompt, and the keyboard hint bar under it names a next action. Nothing
      else on screen is blank or unlabelled.
- [ ] Close that pane with ⌘W. The window says **"No panes open. ⌘T opens a shell."** and
      the chord in it is the one your keymap actually holds — rebind New pane in
      Settings → Keyboard, close every pane again, and confirm the sentence moved with
      it.
- [ ] Walk ⌘1 to ⌘7 on the empty profile. Every one of the seven surfaces says what would
      appear on it and how to make it appear, and **no two of them are the same sentence
      about the same thing**. History is the one worth looking at twice: its list and its
      summary are both empty, and only the list offers a way in. Debug and Tasks are the
      two that are new: the log says what fills it and Tasks names the one walk you can
      ask for, and neither draws a filter or a column over a model that is not there.
- [ ] ⌘R, ⌘J and ⇧⌘H on the empty profile — command history, the directory picker, paste
      history. Each says what fills it and offers **Esc**, which is the way back to the
      pane rather than a way to open one. Judge whether that reads as useful or as a
      shrug; it is the one route in the set where reasonable people could disagree.
- [ ] ⇧⌘O for Connections, on this machine. **Shells** and **SSH hosts** have rows; to
      see what they say when they do not, rename `~/.ssh/config` aside for a moment. The
      SSH group should say what a `Host` stanza looks like and point at **Rescan** — and
      the group heading above it should *not* also report that the list is empty.
- [ ] Settings → Tervin Rules → *Audit log* on the fresh profile. It says what writes an
      entry, not just that there are none.
- [ ] Open the Notebooks panel on a project with no `.tervin/`. It names **New notebook**
      below it, and that button is there. Then Workflows, on the same project: it names
      the directory and offers no control at all, because Tervin does not write
      `.tervin/`. Judge whether the difference between those two reads as deliberate — it
      is, and it is the one place in the product where two empty states side by side
      answer the same question differently on purpose.
- [ ] Under **Paper**, look at any `.empty-row` — the Settings lists, the Connections
      groups. The sentence sits at the row inset rather than in 26px of air, and it is
      the same grey as the full-surface empty states. Two greys here would read as two
      different kinds of statement.

## 10o. The whole document without a mouse

Spec 20.12's fifth acceptance criterion is *"every workflow in `docs/MANUAL-TEST.md`
completes without a mouse"*, and this section is the record of what was checked, by what
means, and what is still open.

**What was done, stated plainly: a static reachability walk, not a run.** Nobody drove
the app. What was walked is this document's 669 boxes against `ui/src/lib/keymap.ts`,
`ACTION_STATUS` and the components each box names — every step that names a pointer verb
(*click*, *double-click*, *right-click*, *drag*, *hover*) was traced to the control it
means and that control was checked for a keyboard route. That is evidence about routes.
It is not evidence that the routes work in the shipped WebView, and the boxes below are
the part only a person at a keyboard can close.

`components/accessibility.dom.test.tsx` covers the half that is mechanical: every control
in the four zones and in all eighteen overlays answers to a name, the approval sheet's
tab order reaches its decisions and Tab does not walk out of it into the terminal, and
`design/contrast.test.ts` measures every text colour the chrome draws. None of that is
repeated here.

**The desktop lane adds nothing to this section, and could not.** It drives the window with
chords and clicks — a picture is taken after pinning a chrome, not after walking a tab
order — and no scenario in it presses Tab at all. Nothing anywhere in this repository can
hear VoiceOver. The static walk above remains the whole of what has been done.

**One control in the product has no keyboard route at all**, and it is written down
rather than quietly left in the walk:

- **Renaming a tab is double-click only.** `App.tsx` holds the rename in `TabStrip`'s own
  React state — deliberately, so an abandoned rename leaves nothing behind — and
  `renameTab` has exactly one call site, reached by `onDoubleClick`. There is no chord in
  the bindings table, no `ACTION_STATUS` entry and no command-palette route. §1's box
  ("Double-click that tab, type `deploy`…") therefore cannot be completed from the
  keyboard. Closing it means either a bindable action, which needs the rename lifted
  somewhere a global handler can reach, or a palette command; both are a change to the
  keymap, which is a different concern from this pass and is named here so it is not
  rediscovered.

Everything else that reads as pointer-only has a route, and these are the ones worth
confirming by hand because the route is not the obvious one:

- [ ] **Close a background tab without the mouse.** §1 says to hover a tab and press its
      `✕`. ⇧⌘W closes the *active* tab, and **no default binding focuses a different
      one**: ⌘1…⌘7 are the surfaces, ⌥⌘← and ⌥⌘→ move the tab and keep the selection on
      it, and ⌃Tab is in no row of the table, so it reaches the program in the pane. The
      route that exists is to bind **Go to a tab by its position** in Settings →
      Keyboard, on a chord of your own, and close the tab once it is focused. Confirm
      both halves — the binding you authored focuses the tab, and ⇧⌘W closes it — and
      that the workspace lands where you expect afterwards.
- [ ] **Reorder tabs without dragging.** §1 says to drag the first tab past the second.
      ⌥⌘← and ⌥⌘→ move the selected tab and keep the selection on it, so three presses
      move one tab three places. Confirm the drag and the chord end in the same order.
- [ ] **Select a range of Block output lines from the keyboard.** §2 says to click a line
      number and then shift-click one three below. The gutter is a real `<button>` with
      `aria-label="Line 42"` and `aria-pressed`, so it is Tab-reachable — and the range
      half depends on the shipped WebView reporting `shiftKey` on a keyboard-generated
      click. Tab to a line number, press Return, Tab down three, press **⇧Return**. If
      the range does not take, the annotation range is pointer-only and this box is the
      place that says so.
- [ ] **The pane's context menu.** §1 says to right-click inside a pane, as does §10c.
      `TerminalPane` binds `onContextMenu` and nothing else; macOS keyboards have no menu
      key, so on this platform the menu itself is pointer-only. What matters is whether
      anything is *only* in it: walk every entry and confirm each has a chord or a
      control elsewhere — Copy and Paste do, Clear does, Select all does. If one does
      not, name it here.
- [ ] **Option-click a path in output.** §1 asks for Option-click on
      `see src/main.rs:42:8`. There is no keyboard equivalent for picking a path out of
      the grid. Confirm the same file is reachable another way — universal search on
      ⇧⌘F, which indexes the open project's paths, or the Review surface — so the
      *workflow* completes even though the gesture does not.
- [ ] **Walk the whole of §1 to §10 on the keyboard alone**, with the mouse physically
      unplugged rather than merely unused. That is the criterion as written, and it is the
      only way to find the step nobody thought to look at: an overlay that opens with
      focus nowhere, a list that scrolls but does not move its selection, a dialog whose
      Escape is swallowed. Record what you find here, box by box, rather than in a
      session that ends.
- [ ] **Tab through each of the eighteen overlays with VoiceOver on.** The automated
      sweep proves every control has a *name*; it cannot hear the order they are read in,
      and it cannot tell you whether the first Tab after opening lands somewhere useful.

## 10p. The two colours the measurement says are not readable

`design/contrast.test.ts` measures every colour `base.css` draws text in, against every
surface either chrome paints, at the size the stylesheet draws it. Sixteen pairs fall
below the 4.5:1 that WCAG 1.4.3 requires — no rung on Tervin's type scale reaches the
large-text allowance, so 4.5 is the bar everywhere — and this pass **reported them rather
than re-picking a chrome colour**, for the reasons written at the top of that file's last
block. Two are worth a person's eye before anybody decides.

**The visual lane cannot close these, by construction rather than by effort.** Every ratio
here is already *measured*; the question each box asks is whether a measured number is
acceptable to look at, which is a decision and not an observation.
`the_well_is_the_darkest_surface_the_window_paints` reads the same kind of number off a
rendered frame — the modal colour of each surface and its WCAG relative luminance, through
`ui/src/design/contrast.ts` — and it makes exactly one judgement, that the well is darker
than everything else, because that one is a rule the design system states. Nothing states
what a person should be able to read at arm's length. These three stay a person's eye for
as long as they exist.

- [ ] **The waiting chip under Paper.** Put an agent into `waiting_for_permission` and
      switch to the Paper chrome. `.chip-waiting` draws `--tervin-amber` (`#B98A3A`) on
      the top bar, which measures **2.56:1** against the raised surface — below AA and
      below AA *large*. Under Graphite the same rule measures 8.29. Look at it in daylight
      and on a laptop screen, not on a calibrated display, and judge whether the one
      control in the product whose job is to be noticed is noticeable. The same token
      draws `.chip-amber` and `.tone-amber`, so whatever is decided moves those too.
- [ ] **Timestamps and key caps, under both chromes.** `--tervin-dim` measures 2.63–2.98:1
      on every surface either chrome paints, and `kbd` and `.nav-badge` draw it at 10.5px,
      the floor. It is the only colour that fails under Graphite as well as Paper, so this
      is a third grey chosen to recede rather than a light-chrome problem. Read a
      timestamp in the status rail and a key cap in the hint bar at arm's length under
      each chrome before deciding whether the grey moves or the rule bends.
- [ ] **The section label at 10.5px on the raised surface.** `.label` is `--tervin-muted`
      at the type floor, and under Paper it measures **4.58:1** — it clears AA by eight
      hundredths, which is about two 8-bit steps of lightness. It is the narrowest pair in
      the product that passes. Open Settings under Paper, where the rail is the raised
      surface and every group is named by one of these, and confirm the labels read as
      headings rather than as grey noise.

## 10q. Density at 720, 1440 and 2560, recorded per surface

Spec 20.14 is a verification slice: 720 is the `minWidth` in `tauri.conf.json`, 1440 is
what the window opens at and roughly a 13" laptop, 2560 is a 27" display. It is worth
doing at all because spec 20.6 was the first pass in a face this repository actually
bundles — every threshold in the app was set against `system-ui`, which was never
installed, so none of them had been checked against what draws.

*Largely automated, in two lanes that answer different questions.*
`ui/src/app.density.dom.test.tsx` mounts every surface at all three widths under both
chromes with a busy workspace behind it — an agent waiting, one running, a dirty
repository, a background task — and asserts what is declared: that nothing inside zone 2
asks for a box wider than the window, that each surface still draws its own content at
720 and offers the button that brings its collapsed column back, that no surface caps its
own width at 2560, and that every dialog's width is written `min(Npx, Xvw)`. The last
four sections of `ui/src/design/columns.test.ts` do the arithmetic the DOM lane cannot:
they measure the top bar, the status rail and the key hint budget in IBM Plex Sans
against 720, and derive the terminal well's column count from the tokens.

**Three things were found and changed**, all in the top bar and the status rail, and each
is a box below because a jsdom tree cannot show a pixel:

1. The identity button was `flex: 0 0 auto` through `.btn` while carrying a `minWidth: 0`
   that could therefore never fire — a `.btn` refuses to shrink, so the `minWidth` had
   nothing to act on. Its project name sat at its 170px cap and its branch at its 130
   whatever the window was, and the bar's rigid content measured **895.80px into the
   626px** a 720px window leaves it. It is `flex: 0 1 auto` now, and with the two spans
   elided the bar's floor measures **595.80px**.
2. The waiting chip shortens to `3 waiting` below `NARROW`, and the `Search` button —
   whose `onClick` is the identity button's own `setPalette(true)` — is absent there.
3. The status rail's slots were bare `<span>`s in a fixed 26px row: they shrink to their
   longest word and then **wrap**, and an ordinary running workspace measures past a
   720px rail. Every slot truncates now, carries its whole value in a `title`, and the
   rail contains its own overflow.

**One failure is named and not fixed.** With nothing beside it a 720px window leaves the
well **82 columns**, which is why 720 is the minimum. At 720 the file explorer takes it
to **58** at the 180px floor its own clamp permits and **41** at the 320px it defaults
to; a vertical tab strip takes it to **61**; the two together, **37**. Nothing
collapses. `inspectorMinWidth` already counts both when it decides whether zone 4 fits,
so the arithmetic exists — what does not exist is a force-collapse for the two controls
themselves, because each would need the preference-preserving machinery
`inspectorForceClosed` has and that is a feature rather than a measurement. The numbers
are asserted in `design/columns.test.ts` in the direction they fail, so building the
collapse turns that file red.

**Part of this is now mechanical, and one box below has a known answer.** Spec 23.7.6
stores pictures of the top bar, the status rail and one overlay card at 720 and at 1440
under both chromes (`tests/e2e/baselines/`), and asserts against the rendered window that
the collapse happens at 859 and not at 860. What that reached, it reached: those two bands
at those two widths are compared pixel for pixel on every `pnpm e2e`. What it did not
reach is everything below that is about a *state* this harness does not produce — an agent
waiting, a Thread that has reported a model — and everything at 2560, where **no frame has
ever been compared**: six pictures were taken there once, looked at, and not stored,
because both bands are the 1440 arrangement with a wider gap. A person on a 27" display is
still the only instrument for that width.

**No box here is ticked, and the shortfall is the same in every one of them.** What the
pictures fix is the two bands' *appearance at rest*; what each box asks is whether the
elision, the truncation and the tooltip that stand in for the content that no longer fits
leave the window usable. `every_baselined_surface_matches_the_picture_committed_beside_it`
goes red when the 720 rail changes and would go equally green on a rail that had been
wrapping since the picture was taken. That is not a hypothetical failure mode on this page:
the 720 top bars *were* pictures of a bar overlapping itself for as long as they were
committed, and the two 1440 ones were pictures of a nav two labels short of the product's.

Do these at each of the three widths unless a box says otherwise. Drag the window rather
than reopening it: the initial read and the `resize` listener are two mechanisms.

- [ ] **The top bar, with an agent waiting.** Put a Thread into
      `waiting_for_permission` in a project with uncommitted changes, and drag to 720.
      The identity elides its project and branch to an ellipsis; the chip reads
      `1 waiting`; the `Search` button is gone; the nav's five labels, the agent profile
      and **Settings** are all still on screen and none of them is clipped at the right
      edge. Widen back past 860: the chip says the sentence again and `Search` returns.

      **Half of this box had a known answer, it was a failure, and the answer has changed.**
      With an agent profile registered, the nav's `History` label at 720 used to be drawn
      *underneath* the agent profile button. What gives way in that bar was then decided,
      for a different reason: d0896d8 collapses the whole surfaces nav to one button below
      `NARROW`, because seven labels do not fit 720px at all. So the sentence above is
      written for the wide shell — **at 720 there are no nav labels to read**, and what the
      collapsed button says is which surface you are on. The palette is where the other six
      are, which is the argument the collapse rests on and is worth checking here by eye.
      `the_top_bar_draws_no_control_over_another_at_either_stored_width` holds the "nothing
      is clipped" half against the rendered window. What is still worth a person's eye is
      the *waiting chip*, which no rendered frame has checked — producing a waiting Thread
      would put a chip into the twelve committed pictures.
- [ ] **The identity's tooltip still has the whole path.** At 720 hover it: the project
      root, the branch and the changed-file count are all there. An ellipsis is only fair
      where the value is reachable.
- [ ] **The status rail is exactly one line at 720.** With that same workspace, and a
      Thread that has reported a model, count the slots: shell and directory, the branch,
      the agent counts, a background task, the disclosure level, the mode, the model, the
      Thread's state, and the cost. Each ellipsizes; **none wraps**, and no text is drawn
      above or below the rail's own band. This is the box the change exists for — before
      it, the overflow was painted over the terminal.
- [ ] **Every rail slot has a tooltip.** Hover each one at 720 and confirm the full value
      appears. `waiting for approval · observed` and a model id are the two that get cut
      first.
- [ ] **The key hint bar names at least one binding at 720** and says how many it left
      out. It clips rather than wrapping, so if you ever see a hint cut mid-word the
      per-hint estimate has gone the wrong way.
- [ ] **Each surface, at 720.** Terminal, Plan, Agents, Review, History in turn. Each one
      shows its own content and, where its supporting column has collapsed, a button
      named for the column — Steps, Threads, Repository, History. Press it: the column
      arrives whole, and `Back` returns you. Plan with no proposed plan is the one that
      draws a single column at every width, because there is nothing to put beside the
      sentence saying so.
- [ ] **Review at 720 docks its tree above the diff** rather than beside it, which is
      20.10.4's `--review-dock-h`. A 236px tree inside a 720px window is the two-column
      compromise the rule exists to refuse.
- [ ] **The whole walk again under the other chrome.** The automated lane proves the
      markup is identical at all three widths; what it cannot prove is that a Paper
      surface at 720 is still legible when everything on it is elided.
- [ ] **2560, on every surface.** Nothing is centred in a column with bands of empty
      background beside it. The diff, the Thread timeline and the Block list all take the
      width. This is the *sparse* half of the criterion and it is the half no test can
      answer: an event row 2100px wide is a different complaint from an empty band, and
      only an eye can say which one is on screen.
- [ ] **2560, with the inspector open.** Zone 4 stays 330px and the terminal takes the
      rest — about 260 columns. A column that grew with the window would be spending a
      27" display on a permission card.
- [ ] **2560, an overlay.** Settings, the palette and the keyboard reference all stay at
      their capped widths and centre. That is deliberate and is not sparseness: a 2560px
      dialog is a line of text nobody can track back to the next line.
- [ ] **The named failure, seen once.** At 720 on the Terminal surface, switch the file
      explorer on in Settings → Appearance and run `git log --oneline -20`. Lines wrap.
      Repeat with **Tab bar position: left**. Neither collapses and neither says why —
      this is the recorded gap above, and the box exists so that whoever builds the
      collapse knows what it looks like first.

## 11. Before distributing

*Manual throughout. The first five boxes are about an artefact that has been
built, signed or downloaded, and a machine that has never run Tervin; the last
three are positions a 1.0 has to have written down, and each carries its own
reason beside it. The table below is spec 25's check against the shipped
artefacts and it is not a checkbox: it records what each route delivered when
somebody ran it, which is evidence a box can be read against and never a
substitute for ticking one. **Nothing on this page may tick an install route**,
and the table says per row why — every one of them still ends at a window that
has to open on a machine that has never run Tervin.*

### What each route actually delivered

Recorded **2026-08-18**, against the real `v0.1.0` release, on macOS 26.6.1
(arm64), Node 22.18.0, npm 11.6.0. Every route below was driven from a
`mktemp -d` prefix that was deleted afterwards; nothing was installed into
`/Applications`, no Homebrew tap was added, and nothing was published.

The version column is the point of the table. **Every route that installs
rather than builds delivers 0.1.0** — the first public build, without any of
the work `CHANGELOG.md` records since it. The README was accurate about the
mechanism of every route and silent about that, which is what this table was
written to catch; it now answers it in two places. Its status notice says what
the installable routes deliver and where to get what the rest of the file
describes, and its route table answers per row in a `Delivers` column.
`ui/src/design/docs-consistency.test.ts` decides whether that paragraph is still
owed from two facts a release moves rather than from anybody remembering — the
version in `Casks/tervin.rb` against the one `Cargo.toml` is building, and
whether `CHANGELOG.md` still files entries no release carries. It fails if the
paragraph is deleted while either says the routes are behind, and fails again if
it survives the release that catches them up.

| Route | Version that arrived | Observed | Not observed, and what it would need |
| --- | --- | --- | --- |
| `curl … install.sh \| sh` | **0.1.0** | `sh packaging/install.sh --version 0.1.0 --prefix <tmp>` ran the real installer against the real release: it fetched `Tervin-0.1.0-macos-universal.tar.gz`, fetched `SHA256SUMS.txt` and matched `21a2871…`, so the checksum path was exercised rather than described. `CFBundleShortVersionString` and `CFBundleVersion` are both `0.1.0`; `lipo -archs` reports `x86_64 arm64`; `xattr -l` reports `com.apple.provenance` and nothing else, which is the claim the README and `install.sh` both make; `codesign -dv` reports adhoc, linker-signed, no team identifier. | The window opening. Needs a macOS account that has never run Tervin — launching a 0.1.0 bundle from here would write into *this* machine's `~/Library/Application Support/tervin`, and a first-run check against a directory that already exists answers nothing. |
| `npx tervin` | **nothing arrives** | `npx --yes tervin --version`, with the npm cache redirected into the temp prefix, ends at `404 Not Found - GET https://registry.npmjs.org/tervin`. `npm view tervin` gives the same 404, so the name is unclaimed and the package is unpublished. What a publish *would* have shipped was then run rather than read. On the tree as it stood, `npm publish --dry-run` succeeded and packed `"sha256": "REPLACE_ME"` for both architectures — the field `.github/workflows/release.yml` fills in at publish time and a hand publish does not — which `bin/tervin.js` treated as "published without a checksum" and installed past. With `packaging/npm/check-manifest.js` wired as `prepublishOnly` the same command refuses and names both fields; with the real digest in place it succeeded and packed four files — `README.md`, `bin/tervin.js`, `manifest.json`, `package.json` — and not the guard. **That last part no longer holds, and deliberately.** Filling the digest in removed the only mechanical obstacle to publishing `0.1.0`, so the guard now also refuses while `CHANGELOG.md` still files entries no release carries — this project's own statement that the tree has moved past the version in the manifest. Observed by running it: `cd packaging/npm && node ./check-manifest.js` exits 1, names that heading, counted 28 entries under it, and says v0.1.0 is a release this tree has already moved past. The number is what it was that day and is not what the guard turns on — it refuses while *any* entry sits under that heading, so a run today names a larger count and the same refusal. **Not re-run:** `npm publish --dry-run` since that change; what was run is the script the dry run invokes. The digest is the release's own and was taken twice: the release's own `SHA256SUMS.txt` and `shasum -a 256` over the 13,082,500-byte tarball both give `21a287103f9b1e0e836f2fe709321adf17392f67028a1b1687117f9749ffc107`, and `node bin/tervin.js --where` with `HOME` redirected into the temp prefix fetched that tarball, verified it against the committed manifest and extracted a `Tervin.app` reading `CFBundleShortVersionString` `0.1.0`. Nothing was published. | The publish, and therefore everything about the registry copy: whether npm accepts the name, what `npx tervin` fetches, and the version that starts. `--dry-run` packs the tarball the real command would send and stops there, so the route is 404 until the owner runs step 4 of `docs/HANDOFF.md` § Publishing. Also not observed, and unchanged by any of this — the window opening, for the reason the `curl` row gives. |
| `brew install --formula tervin` | **0.1.0**, and it builds since 25.2 | The formula's `url` — the v0.1.0 source tarball — returns 200, and `shasum -a 256` on it is `837efbe…`, the literal in `Formula/tervin.rb`. Until 25.2 the formula's own first command failed immediately: `npm ci` exits `EUSAGE` because the tag's tree carries `pnpm-lock.yaml` and `Cargo.lock` and no `package-lock.json` (`git ls-tree -r v0.1.0`), so this route had never built for anybody. Both formulae now run `pnpm install --frozen-lockfile` and `pnpm exec tauri build --bundles app`, which is what `ci.yml` and `release.yml` already ran. Both were run by hand against the extracted tag, from an empty `HOME` with `PNPM_HOME` unset — a machine that has never installed pnpm: pnpm self-installed the `10.32.1` that `packageManager` pins, honoured the lockfile, finished in 50.9s, and the build then finished in 17m32s at `target/release/bundle/macos/Tervin.app` — the exact path the formula's next line installs from, with `Contents/MacOS/tervin` executable, which is what its `test do` block asserts, and `CFBundleShortVersionString` `0.1.0`. | Run since, and no longer missing: *The formula route, run as a route* below records the 2026-08-19 `brew tap` and `brew install --formula`, Homebrew's sandbox and its pnpm `11.21.0` included — the pinned `10.32.1` won inside it too. Still not observed: the window opening on a machine that has never run Tervin, for the reason the `curl` row gives; the run below launched the binary against a scratch profile on this one. |
| Build from source | **0.1.0**, because nothing has moved the version | `crates/tervin-app/tauri.conf.json`, `package.json` and `[workspace.package]` in `Cargo.toml` all still read `0.1.0`, so a bundle built from this tree today carries the same `CFBundleShortVersionString` as the release and none of the same code — a version cannot tell the two apart. `cargo build -p tervin-app --bin tervin` succeeds, and `tervin daemon status` answers from that binary. | `pnpm app:build`, and the window. That build is the release candidate and belongs to the release, not to this table. |
| `brew install --cask tervin` | **0.1.0** | The cask's `url` returns 200, and `shasum -a 256` on the downloaded `Tervin_0.1.0_universal.dmg` is `11e296e…` — the literal in `Casks/tervin.rb` and the same digest the release's own `SHA256SUMS.txt` publishes. The cask points at the file it claims. `ruby -c` parses both cask and formula. | `brew tap` and `brew install --cask`, and the quarantine Homebrew applies itself. Both write into the Homebrew prefix and into `/Applications`. Needs a machine that can be left changed, and the Gatekeeper approval is a dialog a person has to see. |
| `.dmg` from a browser | **0.1.0** | Mounted read-only (`hdiutil attach -nobrowse -readonly`) and detached: it contains `Tervin.app` and the `/Applications` symlink, `CFBundleShortVersionString` `0.1.0`, `CFBundleIdentifier` `dev.tervin.app`, `lipo -archs` `x86_64 arm64`. | `com.apple.quarantine`, and the unidentified-developer wall. `curl` does not set the attribute and the claim is about a browser, so this needs a browser download and a person to read the dialog. |

### The formula route, run as a route, 2026-08-19

Run on this machine — one that has run Tervin, which is why nothing in this section
ticks a box above: there is no first-run observation in it. Homebrew 6.0.17, macOS
26.6.1 (arm64). `HOMEBREW_NO_AUTO_UPDATE`, `HOMEBREW_NO_INSTALL_CLEANUP` and
`HOMEBREW_NO_ENV_HINTS` were set throughout so the run would change no Homebrew state
beyond what it had to; everything it did change is accounted for at the end.

- **`brew tap quintinbotes/tervin https://github.com/QuintinBotes/tervin`** cloned the
  real tap: *"Tapped 1 cask and 1 formula (278 files, 6.5MB)"*.

- **`brew install --formula tervin` refused before reading the formula**, in a script
  and on a real PTY alike, with no prompt in either: *"Error: Refusing to load formula
  quintinbotes/tervin/tervin from untrusted tap quintinbotes/tervin."* Homebrew 6 gates
  third-party taps behind `brew trust`, so the tap-and-install pair the documents
  offered is no longer enough on a current Homebrew. Every offer of the route now
  carries the trust line, and `ui/src/design/docs-consistency.test.ts` fails on one
  that drops it.

- **After `brew trust quintinbotes/tervin`, the public route still fails — and later,
  and more expensively, than the hand run did.** Homebrew installed 25 formulae —
  node 26.7.0, rust 1.97.1 and their closure, llvm 22.1.8 at 1.9GB installed among
  them — and then stopped in the formula's own first command: `npm ci`, *"npm error
  code EUSAGE … The `npm ci` command can only install with an existing
  package-lock.json or npm-shrinkwrap.json with lockfileVersion >= 1"*. The tap serves
  `Formula/tervin.rb` as `main` has it, and the pnpm repair recorded above sits on this
  branch: until it lands on `main`, a user pays the full toolchain download and then
  fails exactly where the extracted-tag run said they would.

- **The repaired formula was then run through Homebrew itself rather than by hand**:
  the same tap name pointed at this checkout, trusted, installed. Homebrew poured its
  pnpm 11.21.0; pnpm read `packageManager`, self-installed the pinned 10.32.1 inside
  `.brew_home` and re-executed — *"Lockfile is up to date, resolution step is
  skipped"*, *"Done in 2m 4.7s using pnpm v10.32.1"* — and the formula finished with
  Homebrew's own summary, *"/opt/homebrew/Cellar/tervin/0.1.0: 10 files, 13.4MB, built
  in 7 minutes"*, exit 0. The question the row above left open is answered: Homebrew's
  sandbox changes nothing, and the pinned pnpm wins inside it too.

- **What landed, read back from the prefix.** `brew list --versions tervin` answers
  `tervin 0.1.0`; `command -v tervin` resolves to `/opt/homebrew/bin/tervin`; the shim
  on disk is the two-branch body the formula writes, `daemon` exec'ing the keg's inner
  binary and everything else going through `open`. `CFBundleShortVersionString` is
  `0.1.0`. `lipo -archs` says `arm64` alone, not the release's universal pair — a local
  compile is the host's architecture. `xattr` shows `com.apple.provenance` and nothing
  else: built locally, nothing quarantined, which is this route's whole argument.
  `strings` on the tag-built binary finds `daemon` zero times, confirming on a compiled
  tag what the shipped-binary paragraph below records. And nothing appeared in
  `/Applications` — the formula's comment promised a symlink there, Homebrew links no
  formula's app bundle, and the comment now says what actually happens.

- **`tervin daemon status` through the shim did what the README's table predicts.**
  Run with `HOME` pointed into a scratch directory, because a v0.1.0 build must not
  touch this machine's real profile: the shim exec'd the inner binary, and the binary —
  which has no `daemon` in it — started the workspace, logged its startup line,
  bootstrapped a full profile under the scratch `HOME` (`workspace.sqlite3`, the
  shell-integration files, `agents.toml`, `mcp.json`) and answered nothing until it was
  killed six seconds later. The shim's `open` branch was not driven: `open` hands the
  app the login session's environment, so its writes cannot be scoped to a scratch
  `HOME` on a machine whose real profile has to survive the exercise.

- **Uninstalled, untrusted, untapped.** `brew uninstall tervin` removed the keg and
  autoremoved 23 of the dependencies on its own; `brew untrust` removed the trust entry
  — deleting the last entry deletes `~/.homebrew/trust.json` itself — and `brew untap`
  removed the tap. The run's cached bottles, its cargo cache and its build logs were
  then removed by name. `brew list --formula --versions`, `brew tap` and the cask list
  were diffed against listings taken before the run: taps and casks identical, and the
  one residue is three formulae the machine already had that now carry a second, newer
  keg beside the old — ca-certificates 2026-08-13, pkgconf 3.0.5, sqlite 3.53.4 —
  installed as dependencies and left in place, because Homebrew has no
  uninstall-one-version command and deleting kegs by hand from a machine's own Cellar
  is not this run's call to make.

### The manual and the completions, emitted by the binary, installed by the formula, 2026-08-19

Run on this machine via the local tap protocol, because the real tap serves `main` and
delivers these only after the next release regenerates `Formula/tervin.rb` from a tag
that carries the words. Homebrew 6.0.17, macOS 26.6.1 (arm64). The updated formula —
the emission step and the three-word shim — was copied into a scratch tap made with
`brew tap-new`, its `url` pointed at a `file://` tarball of this checkout with a
locally taken SHA-256, and installed with `HOMEBREW_NO_AUTO_UPDATE`,
`HOMEBREW_NO_INSTALL_CLEANUP` and `HOMEBREW_NO_ENV_HINTS` set throughout.

- **`brew tap-new` self-trusts what it creates.** No refusal and no `brew trust` step:
  creating the scratch tap wrote the single entry `quintinbotes/tervin303/tervin` into
  `~/.homebrew/trust.json` itself. The public route's `brew trust quintinbotes/tervin`
  line is about a cloned tap and is unaffected.
- **The downloads failed before the build could start, twice.** ghcr.io closed both
  long bottle streams — rust 1.97.1 and llvm 22.1.8 — at exactly 80MiB each, with
  `curl: (92) HTTP/2 stream 1 was not closed cleanly: PROTOCOL_ERROR`, and the install
  died in `Fetching`. `brew fetch` resumes a partial download, so a retry loop
  accumulated both bottles in slices before a second `brew install` poured them. A
  connection that drops long streams pays this on any large formula; it is a property
  of the network, not of anything in this repository.
- **The install then delivered the four files.** *"/opt/homebrew/Cellar/tervin/0.1.0:
  14 files, 17.0MB, built in 12 minutes"*, exit 0. The keg holds
  `share/man/man1/tervin.1`, `share/zsh/site-functions/_tervin`,
  `etc/bash_completion.d/tervin` and `share/fish/vendor_completions.d/tervin.fish`,
  and all four are linked into the prefix.
- **`man tervin` works.** `man -w tervin` answers
  `/opt/homebrew/share/man/man1/tervin.1`, and the page renders under the system
  `man`: `TERVIN(1)`, the synopsis's eight command lines, `--idle-timeout` with the
  duration grammar spelled out. `command -v tervin` resolves to
  `/opt/homebrew/bin/tervin`, and the shim's new words answer through it: `tervin man`
  prints the roff and `tervin completions zsh` the `#compdef` file, both against a
  scratch `HOME`.
- **The installed `_tervin` registers in a real zsh.** `zsh -f` with `fpath` led by
  `/opt/homebrew/share/zsh/site-functions` and `compinit` pointed at a scratch dump
  file: `${_comps[tervin]}` answers `_tervin`.
- **`brew test tervin` passes.** The block now also asserts the man page and the three
  completion files — only when the install emitted them, which is the same guard the
  install block runs under, so `brew test` on a tag that predates the words asserts
  nothing about them rather than failing.
- **Uninstalled, untapped, removed.** `brew uninstall tervin`, `brew autoremove`,
  `brew untap`; untapping removed the last trust entry and `trust.json` with it, and
  the leftover `~/.homebrew` lock file and directory were removed by hand.
  `brew list --formula --versions` after the run is identical to the listing taken
  before it, the tap list is back to the machine's own two, `man -w tervin` answers
  "No manual entry", and the run's 43 cached bottles and manifests, its build log
  under `~/Library/Logs/Homebrew/tervin` and the staging tarball were removed by
  name. Unlike the route run above, no second kegs were left beside existing formulae.

Not observed here: `man tervin` after an install from the *real* tap, which serves
`main`'s `Formula/tervin.rb` and builds v0.1.0 — a tree with none of these words, on
which the formula's guard skips the emission on purpose. That pairing arrives with the
next release; this section is the evidence the formula half works when it does.

**The daemon does not split across routes, and this is the thing 25.1 was written
to catch.** `tervin --tervin-daemon <socket>` *is* the app's own binary, dispatched
in `main` before any window exists, and the app reaches it through `current_exe()`
rather than a `PATH` lookup — so there is no second executable a route could deliver
the app without. Confirmed both ways: `tervin daemon status` answers from a binary
built out of this tree, and `strings` on the shipped v0.1.0 `Contents/MacOS/tervin`
finds `tervin-hook` twice and the word `daemon` not once, with one file in
`Contents/MacOS/`. That is not a packaging gap — the daemon did not exist when
v0.1.0 was built, and a 0.1.0 window owns its own pseudo-terminals. The failure the
slice named, an install that opens and cannot start a pane, is one this design
cannot produce.

**Which routes hand you the `tervin` command, and which leave you without it.** Recorded
2026-08-18 against the same artefacts as the table. `Formula/tervin.rb` writes the only
`bin/tervin` in this repository, and it was a shim that could not run the command: its whole
body was `exec open -a … --args "$@"`, and `open` returns as soon as LaunchServices has
started the process, so `tervin daemon status` through it printed nothing and exited 0 — the
one route that puts `tervin` on `PATH` put a launcher there. It now execs
`Tervin.app/Contents/MacOS/tervin` for a first word of `daemon` and opens the app for
everything else, which is the split `main` already makes. Driven rather than read: the
shipped heredoc is extracted from `Formula/tervin.rb`, resolved against a temporary prefix
holding a bundle whose inner executable echoes its arguments, and run by a real `sh` with
`open` stubbed on `PATH` — `daemon status` reaches the executable, a bare call and an
unknown flag reach `open`, and the same test against the old one-line body reports
`open: -a … --args daemon status`.

`Casks/tervin.rb` declares `app "Tervin.app"` and no `binary` stanza, so the cask installs a
bundle and nothing a shell can find. `packaging/install.sh` moves the bundle into the prefix
and makes no symlink, which was checked by running it into a `mktemp -d` prefix that was
deleted afterwards: it printed `<prefix>/Tervin.app/Contents/MacOS/tervin` and an `ln -s` it
did not execute, and the prefix held one directory when it finished. That printed symlink
named `/usr/local/bin` until this pass and now names `~/.local/bin`, with a `mkdir -p` above
it:
`/usr/local/bin` is `drwxr-xr-x root wheel` on this machine, and Apple silicon puts the
Homebrew prefix at `/opt/homebrew` and leaves `/usr/local` alone — so that line failed with
`Permission denied` for anybody without Intel Homebrew, three paragraphs after the script's
own header promises it never uses `sudo`.

`packaging/npm/bin/tervin.js` had the same defect as the shim and no longer does. It passed
every argument it did not recognise to `open -a … --args` and returned, so
`npx tervin daemon start` reported success having delivered nothing — `open -a` against an
already-running Tervin activates that process and drops the arguments entirely. It now runs
`Contents/MacOS/tervin` for a first word of `daemon` and exits with that command's own status,
driven the same way as the shim: a cached bundle whose inner executable echoes its arguments
and exits 7, `open` stubbed on `PATH`, and the shipped script run against it — `inner: daemon
status` and exit 7 for the dispatch, `open: -a …` for everything else.

Five of the six routes therefore leave a reader without the command README, CLAUDE.md, §10d
above and `docs/TESTING.md` all spell bare. That is now said on each of those routes rather
than discovered by silence — in the
installer's closing message, in the README's route table, and in the npm package's README
and `--help` — and `ui/src/design/docs-consistency.test.ts` fails if a second route starts
shipping a shim or if the sentence is deleted while none does. **Not observed:** a
`brew install --formula` that puts that shim in a Homebrew prefix and a `tervin daemon start`
run through it, for the reason the formula row gives — it needs a machine that can be left
changed.

**What that path resolves to on the version these routes deliver is a second thing, and it
is the worse half.** `strings` on the installed 0.1.0 `Contents/MacOS/tervin` finds
`tervin-hook` twice and the word `daemon` not once, matching the paragraph above: the daemon
did not exist when v0.1.0 was built. So on every route that installs rather than builds, the
in-bundle path names a binary that would **open a window** when handed `daemon start`, not
one that answers it — and the shim, which reaches that binary rather than `open`, reaches the
same one. **Not observed:** that launch, for the reason every row in the table gives — it
would run a 0.1.0 window against this machine's own profile.

Until this pass that was recorded here and nowhere a reader meets, which left every route's
own copy a claim about Tervin as this tree builds it rather than about what arrives. It is now
said on each of them, scoped to the version rather than to the tree: README's status notice,
the paragraph where it first spells `tervin daemon start`, and the sentence under the
in-bundle path each name 0.1.0 as the version that cannot answer; `packaging/install.sh`
prints it only when the version it fetched is `0.1.0`; and `packaging/npm/bin/tervin.js`
refuses the subcommand outright rather than running a binary that would put a window on the
caller's terminal. Each is one version's name rather than a comparison, because 0.1.0 is the
only release there is and a `<` test would answer a question with a single answer — the
release carrying this work is what deletes all of them.

**`cargo install --git` has no row above because it is no longer a route, and this is
what took it out of the README.** The row was an ellipsis — no URL, no package, nothing a
reader could paste — and pointed at this workspace `cargo install` stops before it builds
anything: `error: found a virtual manifest at …/Cargo.toml instead of a package manifest`.
Naming the package does not rescue it, and the daemon is not the reason. This workspace
produces one binary — `default-run = "tervin"` and a single `[[bin]]` — and
`tervin --tervin-daemon` is that same binary, as the paragraph above records. What breaks
the route is the frontend. `ui-dist/` is written by `pnpm build` and listed in
`.gitignore`, so `git ls-files ui-dist` returns nothing, while
`crates/tervin-app/tauri.conf.json` sets `frontendDist` to `../../ui-dist`: the tree cargo
clones has no window in it. With cargo's default features `tauri-macros` 2.6.3 expands
`generate_context!` with `dev = cfg!(not(feature = "custom-protocol"))` — true — and
`tauri-codegen` embeds no assets at all, which is observable in the binary this tree has
already built: `grep` over `target/debug/tervin` finds `http://localhost:5173` and finds
neither `ui-dist/index.html`'s markup nor the hashed asset names beside it. Turning
`custom-protocol` on does not fix it either; `tauri-codegen` 2.6.3 panics instead — *"The
`frontendDist` configuration is set to … but this path doesn't exist"* — and the only
feature in this workspace that enables it is `e2e`, which also pulls
`tauri-plugin-wdio-webdriver`, the plugin `.github/workflows/release.yml` refuses to ship.
There is no invocation of that route that produces a working application, so it was
removed rather than documented, and `ui/src/design/docs-consistency.test.ts` fails if the
row comes back while `ui-dist` is untracked. **Not observed:** a `cargo install --git` run
to completion against a fresh clone on a machine that has never run Tervin. What was read
instead is the code that decides the outcome, at the versions `Cargo.lock` resolves, and a
binary this tree built from those default features.

**Two facts recorded here because later slices are argued from them.** The first is what
the formula's own first command said, in the extracted v0.1.0 tree, before 25.2 replaced it
with `pnpm install --frozen-lockfile`: exit code `EUSAGE`, and *"The `npm ci` command can
only install with an existing package-lock.json or npm-shrinkwrap.json with lockfileVersion
>= 1"*. Nothing after it ran, because it is the first line of the `install` block — so the
Homebrew route the README recommends first had never built for anyone, from the tag
onwards. `ui/src/design/docs-consistency.test.ts` now holds both formulae to the manager
`packageManager` pins and, if npm comes back, fails naming the lockfile that is missing.

**One hazard found while running those steps, recorded because it will look like a Tervin
defect and is not one.** pnpm honours `packageManager` by installing that exact version
under its own home directory and re-executing. When that home sits on a path with a
symlinked component — `/tmp`, which macOS resolves to `/private/tmp` — the links pnpm
writes for the switched binary point into the staging directory it has already renamed, and
the install dies with *"Failed to switch pnpm to v10.32.1"*. Homebrew is not exposed to it:
`HOMEBREW_TEMP` is `realpath`ed and `HOME` is set to `<buildpath>/.brew_home` beneath it, so
the build's pnpm home carries no symlink. The same command run from `/private/tmp` instead
of `/tmp` succeeds, which is how the row above was recorded.

And the three digests, because a release that carries this work has to replace all
of them and they do not live in one place. Against the artefact each one was taken
over rather than in a sentence naming them in order: they are three 64-character
strings that differ nowhere a reader's eye stops, and the way a wrong one gets
shipped is by pasting the neighbouring line's.

| Artefact, as the file is named where it is downloaded | sha256 recorded 2026-08-18 | Pinned in |
| --- | --- | --- |
| `v0.1.0.tar.gz` | `837efbe8137138fb8f9f5807a13965cf676c94e7803cca3ad3867afbf923c650` | `Formula/tervin.rb` |
| `Tervin_0.1.0_universal.dmg` | `11e296e265fd14ad24591f99d32685cc39686182c439ef55bb9b63dad64c5ca8` | `Casks/tervin.rb` |
| `Tervin-0.1.0-macos-universal.tar.gz` | `21a287103f9b1e0e836f2fe709321adf17392f67028a1b1687117f9749ffc107` | `packaging/install.sh`, `packaging/npm/manifest.json` |

`ui/src/design/docs-consistency.test.ts` reads that table by artefact name and holds
`packaging/npm/manifest.json` to the row for the file it says it downloads, which is
the check the prose above could not make: a rule asking only whether a digest appears
*somewhere* on this page accepts the DMG's in the npm manifest, and every other guard
on that path — `check-manifest.js`, `npm publish --dry-run` — sees 64 lowercase hex
characters and agrees. What arrives afterwards is a package that refuses to install on
every machine, in a version npm will not let anybody unpublish cleanly.

The release's `SHA256SUMS.txt` publishes the last two and not the first — the
formula's checksum is over an archive GitHub generates rather than one the build
produced, so it is outside the manifest the release publishes and nothing holds the
two to each other.

- [ ] Install from a real artifact, not the dev build, on a machine that has
      never run Tervin.
- [ ] Confirm the unsigned-binary path behaves as documented. `curl` and `npm`
      set only `com.apple.provenance`; the quarantine flag comes from the
      downloading application.
- [ ] First launch with no config: Tervin bootstraps rather than erroring.
- [ ] Every install route in the README actually works, or is not in the README.
- [ ] Docs say Tervin is in development, and platform support matches reality.
- [ ] **The published npm package delivers the release that carries this work.**
      Not "log in": the owner is logged in, `npm view tervin` returns 404 so the
      name is free, and the `npm` job in `.github/workflows/release.yml` publishes
      over trusted publishing with `id-token: write` and `NPM_TOKEN` only as a
      fallback. What is left is **order**. `packaging/npm/package.json` is pinned
      to `0.1.0` and downloads a release artifact rather than carrying one, so
      publishing it before a release is cut makes `npx tervin` work mechanically
      while handing the caller `0.1.0` — the first public build, without any of
      the work `CHANGELOG.md` records since it, from a route that looks like it
      worked. Cut the release, point the package at that release, publish, then
      run `npx tervin` where it has never run and read the version that starts.
      Manual because each of those steps acts outward from the owner's own
      account, and because the version that starts is the only evidence that the
      route delivered anything. What a hand publish would have shipped is no
      longer a placeholder: `packaging/npm/manifest.json` carried
      `"sha256": "REPLACE_ME"` for both architectures — the field CI fills in and
      a hand publish does not — and now carries the released tarball's own digest,
      `packaging/npm/check-manifest.js` runs as `prepublishOnly` and refuses a
      publish that would ship one, and `docs/HANDOFF.md` § Publishing is the four
      steps with their commands. The order is no longer prose either: filling that
      digest in made `npm publish` from this directory succeed, which is exactly the
      hazard above, so the guard now refuses while `CHANGELOG.md` still files entries
      no release carries. None of that ticks this box; it makes the step that would
      tick it safe to take, and takes the one wrong order off the table.
- [ ] **Linux stays recorded as deferred by decision, not as pending.** There is
      no box here for a Linux artifact: `docs/v1/specs/10-linux.md` §10.4 is the
      slice that would produce one, and that spec was removed from the road to 1.0
      on 2026-08-16 at the owner's direction. A box for it would be one that can
      never go green, and a list with a box like that in it teaches a reader to
      skip the list. What to check instead is that the position is stated where a
      reader meets the claim — `README.md` keeps *"'Should work on Linux' is not a
      claim, it is a guess"* and the sentence under it naming the decision and its
      date, `SECURITY.md` keeps "Linux is untested" under Known gaps, and
      `COMPETITIVE-SPEC.md` §1 keeps Linux on its not-present list. Manual because
      what is being judged is whether a reader is left wondering whether it was
      forgotten, and that is a reading rather than a grep.
- [ ] **The 1.0 position on schema stability is written down, whichever way it
      goes.** `README.md` warns that Blocks, Threads, prompt history and saved
      sessions live in a SQLite database that gains columns as features land, and
      that a pre-1.0 schema is a moving target. A 1.0 either stops moving it — and
      says what that then guarantees and what it does not — or keeps saying it
      moves, in the same words, deliberately. What this box refuses is the third
      outcome, where the warning survives into 1.0 because nobody decided. It is a
      decision rather than a migration: no test can take it, and a test that
      checked the sentence was still there would pass on the version of it nobody
      chose.
