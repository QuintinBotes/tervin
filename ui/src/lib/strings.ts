/**
 * Every sentence the interface says, in one place, with one key each.
 *
 * The tree wrote its copy at its call sites, which is the right default for a product
 * that ships one language and reviews its wording in the diff that changes the control.
 * It stops being the right default the moment a second language is on the table, and it
 * had already stopped being cheap in one: the same fact was written twice in two files —
 * the inspector's "Nothing has happened on this Thread yet" is copied word for word into
 * `ThreadPanel.tsx`, and `empty.dom.test.tsx` records that it is a copy — and a plural
 * was hand-rolled four ways. `${n} ${n === 1 ? "decision" : "decisions"}` is English
 * grammar compiled into a ternary, and there is no language with three plural forms that
 * a ternary can be translated into. So the strings move here and the plural becomes a
 * form the catalogue can express.
 *
 * **English only, tonight.** There is no locale negotiation, no second catalogue and no
 * loader, and adding one is not a small change hiding behind this one. What this buys
 * today is that every string has one home and the plurals are no longer ternaries.
 *
 * ## The flag: `UNSHORTENABLE`
 *
 * Some of these may be re-worded into another language and may **not** be summarised,
 * abridged, or have a clause dropped. They are the refusal reasons and the caveats on a
 * claim — "observed, not approved", "no host was reported", "this action does not
 * happen" — and each of them exists because the shorter sentence beside it would be a
 * claim Tervin cannot make good on. A translator shortening one is not making the copy
 * tighter; they are turning an honest sentence into a false one. That is the honesty rule
 * reaching into i18n, and it needs a machine-readable form or it is a note nobody reads.
 *
 * The form is a set of keys rather than a marker inside the string, so the English value
 * stays the exact bytes the tests assert and a generated translator file can carry the
 * flag as a column beside each row. `mayNotShorten(key)` is the read. `strings.test.ts`
 * asserts that every flagged key exists and that the specific keys the honesty rule names
 * are still flagged, which is the same shape `prose.test.ts` uses for `NOT_TO_BE_TRIMMED`:
 * an exemption list is only honest when it is checked the other way round too.
 *
 * ## What is deliberately not here
 *
 * **Empty states.** Their sentences stay literal at their call sites, and that is an
 * argued constraint rather than an oversight: `empty.dom.test.tsx` finds every empty
 * state in the product by reading `<div className="empty">` out of the sources and
 * matching the prose inside it, so a site whose sentence arrives through a function call
 * would be one enumerated site where there are sixty, with nothing failing to say so.
 * `components/Surface.tsx`'s entry in that file states it outright. The catalogue is not
 * worth losing that census over.
 *
 * **Passages a test finds by path.** `prose.test.ts`'s `NOT_TO_BE_TRIMMED` and
 * `wording.test.ts`'s six "nothing runs" promises are asserted against the file that
 * draws them. Moving one here without moving its pattern turns a check into a check of
 * nothing. Move both or move neither.
 *
 * Two more are found that way and are worth naming, because both fail *silently* rather
 * than loudly. A **`SurfaceHeader`'s `line=`** is measured by `prose.test.ts` against the
 * two-line budget, read as the literal at the call site — so `line={t("…")}` is a
 * twenty-character key measured where a sentence should have been, and the surface passes
 * a budget nothing applied to it. A **`.label`**'s text is measured by
 * `columns.test.ts` against the width of the narrowest header the product draws, by
 * reading the literal out of the element; a label behind a key is one the scan does not
 * see, and the floor on how many it finds is the only thing standing between that and a
 * measurement of nothing.
 *
 * **Anything a runtime supplies.** An agent's name for itself, a refusal's `reason` off
 * the wire, a parser's message with its line and column: those are data, and a catalogue
 * entry standing in for one would be this repository writing words it did not observe.
 */

/**
 * The catalogue: a key, and what it says in English.
 *
 * Keys are `area.thing`, and the area is the surface a reader would name — `app` is the
 * shell, `inspector` the context column, `workspace` the `.tervin/` panel, `keymap` the
 * keyboard vocabulary, `disclosure` the three levels. Flat rather than nested because a
 * nested catalogue makes the key a path that has to be assembled at the call site, and an
 * assembled key is one a grep for the string cannot find.
 */
export const STRINGS = {
  /* ------------------------------------------------------------------ the shell */

  "app.rail.label": "Workspace status",
  "app.resize.label": "Resize columns",
  "app.profile.label": "Agent profile",
  "app.profile.default": "New Threads use this profile",
  "app.tabClose.label": "Confirm closing a tab",
  "app.tabClose.running":
    "{n, plural, one {One command started in this tab and has not finished:} other {# commands started in this tab and have not finished:}}",
  "app.tabClose.ends": "Closing the tab ends its shells.",
  "app.tabRename.help":
    "Return to rename, Escape to cancel. An empty name goes back to following the pane's own title.",
  "app.tabTitle.typed": "This name was typed, so no program in the tab may change it.",
  "app.tabBell": "A pane in this tab rang the bell",
  "app.keyHints.hide": "Hide the keyboard hints. Settings, under Appearance, brings them back.",
  "app.badge.plan": "A plan is waiting for your decision",
  "app.badge.debug": "Errors logged since you last opened Debug",
  "app.waiting.title": "Opens the Agents surface, where they are listed.",
  "app.trigger.suppressed":
    "A trigger is matching output faster than Tervin reports matches. Some matches were not shown.",

  "app.rail.agents": "Threads working, and Threads stopped waiting on you. The Agents surface lists them.",
  "app.rail.tasks": "Background work Tervin started. The Deck lists it, including what has finished.",
  "app.rail.mode": "The mode this session reports being in. It listed no description for it.",
  "app.rail.back": "Goes back to the surface, the Thread and the pane you came from.",
  "app.rail.decisions": "{n, plural, one {# decision} other {# decisions}}",

  "app.remote.ended": "The session on this host ended. Reconnect in the pane starts a new one.",
  "app.remote.pending": "Tervin has asked for a session on this host and has not been answered.",
  "app.remote.other": "This pane runs on another machine.",
  "app.remote.noHost":
    "No host was reported for this pane. An ssh session whose far side has no shell integration reports none either, so it counts as this machine.",

  "app.notice.noPaneToClose": "No pane is focused, so there is none to close.",
  "app.notice.noTabToClose": "No tab is open, so there is none to close.",
  "app.notice.noPaneForText": "No pane is focused, so there is nowhere to send the text.",
  "app.notice.noShellForText":
    "The focused pane has no shell this window can reach, so nothing was sent.",
  "app.notice.noThreadToInterrupt": "No Thread is selected, so there is no turn to interrupt.",
  "app.notice.noPaneToClear": "No pane is focused, so there is no terminal to clear.",
  "app.notice.noPaneToSelect": "No pane is focused, so there is no terminal to select in.",
  "app.notice.noPaneForBlocks":
    "No pane is focused, so there are no command boundaries to move between.",
  "app.notice.noBlockBoundaries":
    "No command boundaries have been recorded in this pane yet, so there is nothing to move between.",

  /* ------------------------------------------------------------------ the inspector */

  "inspector.label": "Context inspector",
  "inspector.noThread": "No Thread",
  "inspector.tierUnknown": "Tier unknown",
  "inspector.pin.unpinHeld":
    "Follow the focused Thread again. The question moved here keeps this Thread in view until it is answered.",
  "inspector.pin.unpin": "Follow the focused Thread again",
  "inspector.pin.pinHeld":
    "Keep this Thread in the inspector after the question moved here is answered",
  "inspector.pin.pin": "Keep this Thread in the inspector while the focus moves",
  "inspector.pin.on": "Unpin",
  "inspector.pin.off": "Pin",
  "inspector.close": "Close the inspector",
  "inspector.close.label": "Close",

  "inspector.risk": "{level} risk",
  "inspector.observed": "observed",
  "inspector.observed.why":
    "Tervin classified and recorded this action, and can stop the whole Thread, but choosing Deny here does not prevent this particular action.",
  "inspector.deny": "Deny",
  "inspector.deny.reason": "Denied by the user.",
  "inspector.approve": "Approve once",
  "inspector.acknowledge": "Acknowledge",
  "inspector.deciding": "Recording your decision…",
  "inspector.allDecisions": "All decisions",
  "inspector.allDecisions.why": "The full request: an editable command and the wider scopes.",

  "inspector.activity": "Activity",
  "inspector.changedFiles": "Changed files",
  "inspector.noGitStatus": "No git status.",
  "inspector.noChanges": "No uncommitted changes.",
  "inspector.openFile": "Open {path} in Review",
  "inspector.openDirectory": "Everything untracked under {path}, in Review",
  "inspector.moreFiles": "{n} more in Review",
  "inspector.allFiles": "Every changed file, with its diff",

  "inspector.state.waitingForPermission":
    "Waiting for permission. Tervin has no request for this Thread, so the question is not one this panel can show.",
  "inspector.state.awaitingInput":
    "The agent asked a question. The composer on the Agents surface is where it is answered.",
  "inspector.state.reviewRequired": "Finished and waiting on a review of what it changed.",
  "inspector.state.completed": "Finished. Nothing is waiting on you.",
  "inspector.state.failed": "Failed. The timeline on the Agents surface carries the reason.",
  "inspector.state.interrupted": "Stopped. Nothing is waiting on you.",
  "inspector.state.disconnected": "The session ended. Nothing is waiting on you.",
  "inspector.state.unknown": "Tervin has not heard from this Thread.",
  "inspector.state.idle": "Idle. Nothing is waiting on you.",
  "inspector.state.derived": "{label}. Nothing is waiting on you.",

  /* ------------------------------------------------------------------ .tervin/ */

  "workspace.label": "Project directory",
  "workspace.header.at": ".tervin/ in {root}",
  "workspace.header.reading": "Reading .tervin/…",
  "workspace.close": "Close",
  "workspace.truncated":
    "Discovery stopped at its cap, so this is part of what is in there rather than all of it.",

  "workspace.member.workflow": "Workflow",
  "workspace.member.notebook": "Notebook",
  "workspace.member.savedCommands": "Saved commands",
  "workspace.member.layout": "Launch configuration",
  "workspace.member.triggers": "Triggers",
  "workspace.entry.panes": " · {n, plural, one {# pane} other {# panes}}",

  "workspace.tag.notRunning": "not running",
  "workspace.tag.notRunning.why": "This trigger is not running, so it matches nothing.",
  "workspace.tag.offInFile": "off in the file",
  "workspace.tag.offInFile.why": "The committed file switched this trigger off. It matches nothing.",
  "workspace.tag.outputAttached": "output attached",
  "workspace.tag.outputAttached.why":
    "This trigger asks for the output of the command it matched in to be sent with that prompt.",
  "workspace.tag.noOutputAttached": "no output attached",
  "workspace.tag.noOutputAttached.why":
    "It did not ask to attach the matched command's output, and that action does nothing without it.",
  "workspace.tag.enabled": "enabled",
  "workspace.tag.enabled.why": "Covered by the answer recorded below.",
  "workspace.tag.notEnabled": "not enabled",
  "workspace.tag.notEnabled.why":
    "Tervin found this and has not been told it may be used. The trigger still matches; this action does not happen.",
  "workspace.tag.found": "found · not enabled",
  "workspace.tag.found.why": "Tervin found this file and has not been told it may be used.",
  "workspace.tag.matchingNow": "matching now",
  "workspace.tag.matchingNow.why":
    "Compiled at project open and matching this project's output. What the answer below decides is per action.",
  "workspace.tag.unreadable": "could not be read",
  "workspace.tag.unreadable.why":
    "Tervin could not read this file, so there is nothing here to enable.",

  "workspace.action.runs": "Runs",
  "workspace.action.startsThread": "Starts a Thread",
  "workspace.action.highlight": "Marks the line",
  "workspace.action.notify": "Says so",
  "workspace.action.capture": "Notes it on the Block",
  "workspace.active.highlight":
    "Not performed: nothing in this build marks a line inside a pane. The mark a match leaves is the note on its Block.",
  "workspace.active.notify":
    "Already active: one line in your notice rail carrying this trigger's name from this file. It runs nothing and sends nothing.",
  "workspace.active.capture": "Already active: this runs nothing and sends nothing.",

  "workspace.reach.notebook.prose": "Prose only: this notebook has no command cells in it.",
  "workspace.reach.notebook.cells": "Command cells, run one at a time from the Notebooks panel.",
  "workspace.reach.savedCommands":
    "Listed here, and not adopted: Saved commands offers the ones you saved on this machine. Enabling does not add these to it.",
  "workspace.reach.layout":
    "Listed here, and not adopted: Connections → Launch configurations offers the ones stored on this machine. Enabling does not add this one to it.",
  "workspace.reach.triggers":
    "These are matching this project's output now. Enabling covers only the two actions that leave the pane — running a command, and starting a Thread with the matched command's output attached. A command a trigger runs still goes to Tervin Rules, exactly as one you typed does.",

  "workspace.stale":
    "These files have changed since you enabled them on {when}, so that answer no longer covers what is above. Nothing from here runs or starts until it has been read again.",
  "workspace.stale.matching":
    " Its {n, plural, one {# trigger is} other {# triggers are}} still matching this project's output, which runs nothing.",
  "workspace.unattended.lead": "What enabling starts without you: ",
  "workspace.unattended.runs": "{n, plural, one {# command} other {# commands}} a trigger here runs",
  "workspace.unattended.threads":
    "{n, plural, one {# Thread} other {# Threads}} a trigger here starts",
  "workspace.unattended.and": ", and ",
  "workspace.unattended.rules":
    ". A trigger fires when a pattern matches this project's output, with nobody present. A command it runs is put to Tervin Rules like any other — which stops what a rule names and what the classifier calls risky, and allows the rest without asking.",
  "workspace.unattended.output":
    " A Thread that also asks to attach the matched command's output sends that output to whichever agent runs it; that is the one thing in this directory that leaves this machine.",
  "workspace.decision.lines": "these {n, plural, one {# command line} other {# command lines}}",
  "workspace.decision.above": "what is above",
  "workspace.decision.given":
    "Enabled on {when}, for exactly {lines}. Any change to any of them asks again.",
  "workspace.decision.pending":
    "Enabling records that you have read {lines}. A workflow, a notebook cell and a launch configuration are still started by hand, and every step of one goes to Tervin Rules; a change to any of these files asks again rather than inheriting this answer.",
  "workspace.decision.withdraw": "Withdraw",
  "workspace.decision.enable": "Enable for this project",

  /* ------------------------------------------------------------------ the keyboard */

  "keymap.scope.global": "Everywhere",
  "keymap.scope.global.hint":
    "In force wherever the keyboard is, including inside a pane — so a chord in this scope is one the terminal never receives.",
  "keymap.scope.terminal": "In a terminal pane",
  "keymap.scope.terminal.hint":
    "Matched before the global bindings while a pane has focus, so a binding here shadows a global one of the same shape rather than colliding with it.",
  "keymap.scope.overlay": "While an overlay is open",
  "keymap.scope.overlay.hint":
    "The palette, search, Settings and the rest. These hold the keyboard already, so Escape is a binding here and a bare letter still is not.",
  "keymap.scope.composer": "In an agent composer",
  "keymap.scope.composer.hint": "The prompt box on the Agents surface.",

  "keymap.none.searchNext":
    "Nothing dispatches it. Stepping through matches exists only inside the search overlay, on Enter and ⇧Enter.",
  "keymap.none.searchPrev":
    "Nothing dispatches it. ⇧Enter steps backwards inside the search overlay.",
  "keymap.none.agentApprove":
    "Nothing dispatches it. A pending request is answered where it is shown — the approval sheet, or, once you have moved it there, the inspector's thread card or the queue on the Agents surface — and answering it is several decisions, not one: deny, run an edited command, or approve once, for this workspace, or for this task. A chord would have to pick one of them without saying which.",
  "keymap.none.agentMode":
    "Nothing dispatches it, and there is no agent mode to cycle: a Thread runs under an agent profile, which ⇧⌘P opens.",
  "keymap.component.composerSend":
    "Handled by the Thread composer itself, which reads the keystroke directly; rebinding here does not move it. ⌘⏎ and ⌃⏎ both send.",
  "keymap.component.composerRoute":
    "Handled by the Thread composer itself, which reads the keystroke directly; rebinding here does not move it. ⌘I and ⌃I both flip the route, and the Agent | Terminal control on the composer is the same switch as a click.",

  "keymap.sendText.empty": "There is nothing to send. Write the text, escapes included.",
  "keymap.sendText.controlChar":
    "The text holds a literal control character, which the binding's label cannot show. Write it as \\r, \\n, \\t or \\xHH instead.",
  "keymap.tabGoto.hint": "The tab's position on the strip, counted from 1.",
  "keymap.tabGoto.refusal": "The argument is a tab position: a whole number, counted from 1.",
  "keymap.hotkey.modifierOnly":
    "That is a modifier on its own, which is the start of a chord and not one.",
  "keymap.hotkey.noModifier":
    "A global hotkey with no modifier is held by the operating system for every application, so the key would stop reaching whatever you are typing in. {advice}",
  "keymap.hotkey.unnameable":
    "Tervin cannot name that key to the operating system. Use a letter, a digit, a function key, an arrow, or a punctuation key.",
  "keymap.advice.apple": "Add Command, Control, or Option.",
  "keymap.advice.other": "Add Control or Alt.",
  "keymap.terminal.tab": "Tab completes a word in zsh and fish.",
  "keymap.terminal.escape": "Escape is a keystroke vim and readline depend on.",
  "keymap.terminal.enter": "Enter runs the command.",
  "keymap.terminal.backspace": "Backspace edits the command line.",

  /* ------------------------------------------------------------------ disclosure */

  "disclosure.note.guided": "One plain-English sentence under a command, and no second one.",
  "disclosure.note.standard": "The default. Explanations where a surface has one to give.",
  "disclosure.note.expert":
    "No explanatory text, and no confirmation that is not safety-bearing. Safety confirmations stay: no level in Tervin removes one.",
  "disclosure.readsToday":
    "One surface reads the level: in Guided, a Block carries one sentence under the command where Tervin's own classifier has one to give, and none where it does not. Nothing else changes yet — Expert removes no text, and no level removes a safety confirmation.",

  /* ------------------------------------------------------------------ the Ledger */

  "ledger.title": "Everything that ran",
  "ledger.unread":
    "The ledger could not be read, which says nothing about what ran — only that this window could not ask. {detail}",
  "ledger.reading": "Reading the ledger…",

  // Who ran it. `You` is not a username: a person is the default actor, the ledger is
  // read on the machine it was written on, and a login name in every row would be
  // personal data in a file with no need of it.
  "ledger.actor.you": "You, at a prompt on this machine.",
  "ledger.actor.agent": "An agent turn. The runtime called itself {id}.",
  "ledger.actor.trigger": "A trigger you configured, named {name}.",
  "ledger.actor.external":
    "Something outside Tervin that named itself {tool}. A socket cannot prove who connected to it.",

  // Whether anything was actually stopping the run. Three answers and never two:
  // `observed` is not a weaker `enforced`, and `ungated` is the absence of a question.
  "ledger.gate.held": "Tervin held this before it ran and waited for an answer.",
  "ledger.gate.observed": "Tervin saw this and could not stop it. It is recorded, not approved.",
  "ledger.gate.ungated":
    "No rule asked about this one, so nothing held it. That is not the same as allowing it.",
  "ledger.column.stoppable": "Whether Tervin held this before it ran, or only watched it go past.",
  "ledger.when.unrecorded": "Tervin did not record when this started.",

  "ledger.filter.notYou": "Agents, triggers and anything outside Tervin.",
  "ledger.filter.couldntStop": "Tervin saw these go past and could not have prevented them.",
  "ledger.filter.stopped": "Refused before it ran, or stopped partway.",

  "ledger.controls.label": "Narrow the ledger",
  "ledger.search.label": "Narrow the ledger by text",
  "ledger.search.placeholder": "narrow by command, who ran it, or directory",
  "ledger.count": "{shown} of {loaded} shown · newest first",
  "ledger.count.paged":
    "{shown} of {loaded} shown · newest first · the newest {limit}, as far as this list reaches",

  "ledger.seal.check": "Check the seal",
  "ledger.seal.checking": "Checking…",
  "ledger.seal.export": "Export the ledger",
  "ledger.seal.exportRefused":
    "Tervin has no route that writes the ledger out, so this would produce nothing.",
  "ledger.seal.state.checking": "seal checking",
  "ledger.seal.detail.checking": "walking every row",
  "ledger.seal.why.checking": "Nothing has been verified until the walk ends.",
  "ledger.seal.state.unchecked": "seal not checked",
  "ledger.seal.detail.unchecked": "nothing has walked it",
  "ledger.seal.why.unchecked":
    "Nothing has verified this file in this window. An unchecked seal is not an intact one.",
  "ledger.seal.state.intact": "seal checked",
  "ledger.seal.detail.empty": "the ledger is empty",
  "ledger.seal.detail.walked": "{n, plural, one {# row walked} other {# rows walked}}",
  "ledger.seal.why.intact": "Every row's seal agrees with the row before it.",
  "ledger.seal.state.broken": "seal broken",
  "ledger.seal.detail.broken": "row {seq} does not agree",
  // What follows from a break — every row after it fails too — is already on screen in
  // the line under the chips. A tooltip repeating it is the same fact twice.
  "ledger.seal.why.broken": "One row does not match its own seal.",

  "ledger.intact.empty": "Nothing has run yet. An empty ledger is intact.",
  "ledger.intact.walked":
    "{n, plural, one {Walked # run. Its seal matches.} other {Walked all # runs. Every seal matches the row before it.}}",
  "ledger.broken":
    "Row {seq} does not agree: {detail} {n, plural, one {The # row before it verifies.} other {The # rows before it verify.}}",

  "ledger.row.does": "Types this into the focused pane. Nothing runs until you press Return.",
  "ledger.fill.noPane": "No pane is focused, so there is nowhere to put the command.",
  "ledger.fill.noShell":
    "The focused pane has no shell this window can reach, so nothing was typed.",

  "ledger.nomatch.lead": "No run matches that.",
  "ledger.nomatch.way":
    "{n, plural, one {The one row this window loaded is not it.} other {None of the # rows this window loaded is it.}}",
  "ledger.nomatch.clear": "Clear the search and filters",

  /* ------------------------------------------------------------------ History */

  "history.list.commands": "History",
  "history.list.prompts": "Prompts",
  // "No matches" before "Nothing captured yet": `blocks` is the answer to the last query
  // rather than the archive, and a filter matching nothing once made a machine holding a
  // year of history report that it had never captured a command.
  "history.count.noMatches": "No matches",
  "history.count.nothingCaptured": "Nothing captured yet",
  "history.count.blocks": "{n, plural, one {# block} other {# blocks}}",
  "history.count.running": "{n} running",

  "history.filter.failed": "Failed",
  "history.filter.failed.hint": "Only commands that exited non-zero or produced errors",
  "history.filter.bookmarked": "Bookmarked",
  "history.filter.bookmarked.hint": "The commands you kept on purpose",
  "history.filter.thisProject": "This project",
  "history.filter.thisProject.hint": "Only commands run in the project that is currently open",
  "history.filter.tag": "Show only blocks tagged {name}",
  "history.filter.host": "Host",
  "history.filter.host.hint":
    "Only commands recorded on one machine. A Block whose host was never reported is listed as unknown and cannot be chosen here.",
  "history.filter.host.all": "All hosts",

  "history.search.placeholder": "Search commands, output and notes",
  "history.search.label": "Search history",

  "history.stat.blocks": "Blocks",
  "history.stat.failures": "Failures",
  "history.stat.withTests": "With test results",
  "history.stat.outputStored": "Output stored",
  "history.stat.truncated": "Truncated",
  "history.stat.truncated.hint":
    "Output exceeded the inline limit and spilled to disk. Expanding a row fetches the whole thing.",
  "history.notes":
    "Notes are searched too. Open a Block and write one, and the words you chose find it later even when nothing in the output contains them.",

  "history.view.commands": "Commands",
  "history.view.commands.hint": "Every command you ran, searchable by its output",
  "history.view.prompts": "Prompts",
  "history.view.prompts.hint": "Everything you asked an agent, and what it answered",
} as const;

/** Every key the catalogue holds, so a call site cannot ask for one that is not there. */
export type StringKey = keyof typeof STRINGS;

/** What a placeholder can be filled with. Numbers so a plural can count them. */
export type Vars = Record<string, string | number>;

/**
 * The keys a translation may re-word and may not shorten.
 *
 * Every one of these is a refusal's reason or a caveat on a claim — the two categories
 * where the shorter sentence says something Tervin cannot back. "observed" without the
 * clause explaining that Deny does not stop this action presents an observation as a
 * gate; "No host was reported" without the ssh clause lets a remote pane read as local;
 * "not enabled" without "the trigger still matches" says a pattern is dormant when it is
 * running. Each entry is here because taking a clause out of it makes Tervin look more
 * capable, or safer, than it is.
 *
 * Not a blanket "translate carefully". The point of a list is that it is short enough to
 * argue about, and `strings.test.ts` checks it the other way round as well: a key on this
 * list that is no longer in the catalogue fails, so the flag cannot outlive its sentence.
 */
export const UNSHORTENABLE: ReadonlySet<StringKey> = new Set<StringKey>([
  // The shell's refusals: an action that could not run, and the reason it could not.
  "app.notice.noPaneToClose",
  "app.notice.noTabToClose",
  "app.notice.noPaneForText",
  "app.notice.noShellForText",
  "app.notice.noThreadToInterrupt",
  "app.notice.noPaneToClear",
  "app.notice.noPaneToSelect",
  "app.notice.noPaneForBlocks",
  "app.notice.noBlockBoundaries",
  // What a control writes, and what a claim does not cover.
  "app.tabClose.ends",
  "app.tabRename.help",
  "app.tabTitle.typed",
  "app.trigger.suppressed",
  "app.remote.ended",
  "app.remote.pending",
  "app.remote.noHost",
  // The inspector: an observation drawn as an observation, and the two states where
  // Tervin says it does not know.
  "inspector.observed.why",
  "inspector.state.waitingForPermission",
  "inspector.state.unknown",
  // `.tervin/`: what a committed file is already doing, and what the one control covers.
  "workspace.tag.notRunning.why",
  "workspace.tag.offInFile.why",
  "workspace.tag.outputAttached.why",
  "workspace.tag.noOutputAttached.why",
  "workspace.tag.notEnabled.why",
  "workspace.tag.found.why",
  "workspace.tag.matchingNow.why",
  "workspace.tag.unreadable.why",
  "workspace.truncated",
  "workspace.active.highlight",
  "workspace.active.notify",
  "workspace.active.capture",
  "workspace.reach.savedCommands",
  "workspace.reach.layout",
  "workspace.reach.triggers",
  "workspace.stale",
  "workspace.stale.matching",
  "workspace.unattended.rules",
  "workspace.unattended.output",
  "workspace.decision.given",
  "workspace.decision.pending",
  // The keyboard: a chord that does nothing, said as doing nothing.
  "keymap.none.searchNext",
  "keymap.none.searchPrev",
  "keymap.none.agentApprove",
  "keymap.none.agentMode",
  "keymap.component.composerSend",
  "keymap.component.composerRoute",
  "keymap.sendText.empty",
  "keymap.sendText.controlChar",
  // Disclosure: the level that must not read as a way to be asked less about risk.
  "disclosure.note.expert",
  "disclosure.readsToday",
  // The Ledger: three gate answers that must not collapse into each other, the two
  // refusals a row's Return can meet, and what a row press writes.
  "ledger.unread",
  "ledger.actor.external",
  "ledger.gate.observed",
  "ledger.gate.ungated",
  "ledger.seal.exportRefused",
  "ledger.seal.why.checking",
  "ledger.seal.why.unchecked",
  "ledger.row.does",
  "ledger.fill.noPane",
  "ledger.fill.noShell",
  // History: the one machine a filter cannot be pointed at. Without the second clause a
  // Block whose host was never reported reads as a Block from a machine you could pick.
  "history.filter.host.hint",
  "history.stat.truncated.hint",
]);

/** Whether a translation of this string may be shortened. See `UNSHORTENABLE`. */
export function mayNotShorten(key: StringKey): boolean {
  return UNSHORTENABLE.has(key);
}

/**
 * `{name, plural, one {…} other {…}}`, with `#` standing for the number.
 *
 * Two forms because English has two, and the shape is ICU's rather than this
 * repository's so a catalogue for a language with three or six can add its own arms
 * without every call site changing. The branches hold no braces of their own, which is
 * what lets this be a regular expression instead of a parser — a nested plural is a
 * sentence that should have been two entries.
 */
const PLURAL = /\{(\w+),\s*plural,\s*one\s*\{([^{}]*)\}\s*other\s*\{([^{}]*)\}\}/g;

/** `{name}`, the ordinary substitution. */
const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * One string, filled in.
 *
 * A placeholder with no variable behind it is left standing rather than replaced with
 * nothing or thrown over. `{path}` on screen is visibly a defect and is reported as one;
 * a blank where a file name should be reads as a file with no name, and an exception
 * thrown out of a render takes the surface down over a missing tooltip. The loud-but-
 * harmless failure is the right one for text.
 */
export function t(key: StringKey, vars: Vars = {}): string {
  const raw: string = STRINGS[key];
  const chosen = raw.replace(PLURAL, (whole, name: string, one: string, other: string) => {
    const value = vars[name];
    if (value === undefined) return whole;
    const n = Number(value);
    return (n === 1 ? one : other).replace(/#/g, String(value));
  });
  return chosen.replace(PLACEHOLDER, (whole, name: string) => {
    const value = vars[name];
    return value === undefined ? whole : String(value);
  });
}
