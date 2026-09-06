/**
 * The line under the terminal well, and the pane's own facts on it.
 *
 * The v3 design draws a 28px band under the centre column of the Terminal surface, in
 * the chrome's mono face at `--text-meta`, tabular, muted, with a rule along its top.
 * This is that band. Every field on it is derived on render from the store, and a field
 * with nothing behind it draws no element at all: not an empty one, because a slot drawn
 * with nothing in it is a gap in a line read left to right and it keeps the flex gap on
 * either side of it for ever.
 *
 * **It is under the Terminal well and nowhere else, which is the change from the rail it
 * replaces.** `StatusRail` was a line along the bottom of the *window*, visible from
 * every surface, and that is what made three of its slots awkward: the pane's shell, the
 * pane's host and the pane's Blocks are facts about a rectangle that is not on screen
 * while you are reading the Board. Here they sit directly under the thing they describe.
 * The component returns null off the Terminal surface rather than being hidden by its
 * parent, because a hidden band is still in the accessibility tree and still reads out
 * `zsh · proj` to somebody standing somewhere else.
 *
 * **What the design draws here and this does not.** The design's own bar carries a
 * runtime version, a package manager version, and CPU and RAM updated each second. None
 * of the four has a source in this tree: nothing reads `node --version`, and the
 * `system_load` command that would feed the last two is phase 5's. A version drawn from
 * nothing is the shape of claim the honesty rule exists to refuse, so the four are
 * absent, and the isolation indicator between them draws the one tier Tervin can
 * currently observe.
 *
 * **What the rail drew and this does not.** The surface dock, which is navigation and is the
 * shell's rail and tab row. Everything else the rail carried is here, and the route from a
 * pane to the Thread driving it is here twice over: `RailThreadLink` was a button beside the
 * state it was about, and the state is the link now.
 *
 * The derivations are the rail's own, imported rather than rewritten. Two components
 * reading one store is one answer twice; two components each deriving a number from a
 * copy of the rule is one answer and a divergence waiting to happen.
 */

import { useEffect, useState } from "react";
import {
  focusedPaneIsInProject,
  formatTokens,
  formatUsd,
  gitRailTitle,
  railCost,
  railDirectory,
  railGitHasNews,
  withChord,
} from "../App";
import { Button, Chip } from "../design/glow";
import { disclosureRailLabel, disclosureRailTitle } from "../lib/disclosure";
import { formatChord } from "../lib/keymap";
import { placementNote } from "../lib/placement";
import { t } from "../lib/strings";
import {
  activeThreadCount,
  inspectorVisible,
  pendingDecisions,
  runningTasks,
  tabDisplayTitle,
  threadsNeedingUser,
  TOO_NARROW_FOR_INSPECTOR,
  useKeymap,
  useWorkspace,
} from "../lib/store";
import { threadStatus } from "../lib/threadstate";

export function StatusBar() {
  const s = useWorkspace();
  const keymap = useKeymap();
  // Read before the guard below and not after it, because a hook that runs on one render
  // and not the next is a violation of the rules of hooks rather than a saving.
  const onTerminal = s.surface === "terminal";
  const paneId = s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId ?? null;
  const pane = paneId ? s.panes[paneId] : undefined;
  /**
   * Which session this band is about: the one running in the pane in front of you, and the
   * focused one where the pane is running nothing.
   *
   * **The pane's own comes first, and that is the band moving under the well rather than a
   * preference.** The rail this replaces ran along the bottom of the window and had one
   * honest subject, the Thread the workspace was focused on. This band is under a
   * *rectangle*, and every other field on it is a fact about that rectangle: the shell, the
   * directory, the host, whether commands become Blocks. A mode and a model beside them
   * belonging to some other session would be the one line in the product where the subject
   * changes halfway along.
   *
   * The store's own record and not the pane's pointer alone: `forgetThread` can take the
   * row away while the pane goes on running, and a band naming a timeline that no longer
   * exists is worse than one naming none.
   */
  const paneThread = (() => {
    const id = paneId ? s.panes[paneId]?.threadId : null;
    return id ? (s.threads[id] ?? null) : null;
  })();
  const thread = paneThread ?? (s.activeThreadId ? (s.threads[s.activeThreadId] ?? null) : null);
  const meta = thread?.info?.metadata;
  // Derived here for the same reason every other surface derives it: a state written
  // down in this component would be the one a user goes on reading longest after it
  // stopped being true.
  const status = thread ? threadStatus(thread, s.pendingApprovals) : null;
  // What the broadcast covers, named rather than left as "somewhere": the mode is set
  // per tab and this band belongs to whichever tab is in front.
  const broadcastTab = (() => {
    if (!s.broadcast) return null;
    const tab = s.tabs.find((t) => t.id === s.broadcast!.tabId);
    return tab ? tabDisplayTitle(tab, s.panes) : null;
  })();

  // How the workspace's agents stand, in one phrase, from the two derivations the Deck
  // and the top bar already read. Halves that are zero are dropped rather than printed:
  // "0 waiting" is a sentence about nothing, and the phrase disappears entirely when
  // there is no agent to describe.
  const running = activeThreadCount(s);
  const waiting = threadsNeedingUser(s).length;
  // Decisions, which is a different number from agents-waiting and is not derivable from
  // it. A Thread holding three requests is one agent and three questions, and a request
  // with no Thread at all, a command you typed that a rule held, belonged to neither
  // count until this one existed.
  const decisions = pendingDecisions(s).length;
  const agents = [
    running > 0 ? `${running} running` : null,
    waiting > 0 ? `${waiting} waiting` : null,
    // Only when it says something the count beside it does not. One agent with one
    // question is one fact told twice, and this band is one line.
    decisions > 0 && decisions !== waiting ? t("app.rail.decisions", { n: decisions }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  // Background work in flight, in the same shape as the phrase above: absent entirely
  // when there is none, rather than a slot that says "0 tasks".
  //
  // One task is named, because a name is what makes the slot worth a glance. Several are
  // counted instead and the tooltip lists them: this band is one line, and two long
  // titles in it would push the agent counts off the end.
  //
  // No number beside it for either producer Tervin has, and that is the honest state of
  // the "task progress" field rather than an omission: neither the walk nor the prune can
  // be asked partway through, so both count once, at the end.
  const tasks = runningTasks(s);
  const taskPhrase = (() => {
    if (tasks.length === 0) return null;
    if (tasks.length > 1) return `${tasks.length} background tasks`;
    const only = tasks[0]!;
    if (!only.progress) return only.title;
    return `${only.title} · ${only.progress.done.toLocaleString()} ${only.progress.unit}`;
  })();

  // The mode the *running* session reports, resolved through the modes that session
  // listed, which is the same expression `ModePicker` uses so the band cannot disagree
  // with the control. Deliberately not `s.activeMode`, which is what the *next* Thread
  // will start in: that is a setting rather than an observation, and a status slot has no
  // room to say which of the two it means.
  const modeId = meta?.permission_mode ?? thread?.permissions?.mode ?? "";
  const mode = meta?.modes?.find((m) => m.id === modeId);

  // What the session has actually reported spending. Null for every runtime that has
  // reported nothing, which is most of them for most of a session.
  const cost = railCost(thread);

  // A remote pane's session, in the two states that are facts about it: Tervin has a
  // spawn in flight, or the far side is gone. Neither is a connection state, since there
  // is no reconnecting to an SSH session, and the words are `ConnectionStrip`'s, which
  // owns the Reconnect button this slot deliberately does not duplicate.
  const connection = pane?.connecting ? "connecting" : pane?.exited ? "disconnected" : null;

  // Where the focused pane is, and what that directory is to the project the top bar is
  // naming.
  const directory = railDirectory(
    pane?.cwd ?? null,
    s.environment?.project_root ?? null,
    pane?.remote === true,
  );
  // Joined rather than concatenated, and the same shape as `agents` above: a half with
  // nothing behind it is dropped, and the slot disappears when both are. `Shell::from_env`
  // returns `None` for an unset `$SHELL` or anything outside zsh/bash/fish/pwsh/nu, and
  // `railDirectory` answers `""` until the first environment arrives.
  const shellSlot = [s.environment?.shell, directory.text].filter(Boolean).join(" · ");

  // The isolation tier, which is one word or nothing until phase 4 builds the other two.
  //
  // Three things have to hold before this says "Worktree": Tervin cut one, the Thread is
  // this window's own so there is a placement to read at all, and the runtime has not
  // reported working somewhere else. `placementNote` is what decides the third, and its
  // marker is the branch in exactly the arm that claims isolation, so the comparison
  // below is that arm and not a reading of its prose. A chip that said "Worktree" over an
  // agent editing the tree you are looking at is the single most expensive thing this
  // field could get wrong.
  const placement = thread?.placement ?? null;
  const placed = placementNote(placement, meta?.cwd);
  const isolation =
    placement?.kind === "isolated" && placed?.marker === placement.worktree.branch ? placed : null;

  // Under the Terminal well and nowhere else. Absent rather than hidden: a band the
  // parent had merely stopped displaying would still be in the accessibility tree, still
  // announcing a directory and a host that belong to a rectangle nobody is looking at.
  if (!onTerminal) return null;

  return (
    <div
      className="row"
      data-testid="statusbar"
      // The landmark the status rail carried, and the label with it. A rotor lists
      // landmarks out of position, so the name is what the region says rather than where it
      // sits. It moves with the facts: this is the region that holds them now, and it is
      // drawn under the Terminal well only, so on every other surface the workspace has no
      // status region at all rather than an empty one.
      role="contentinfo"
      aria-label={t("app.rail.label")}
      style={{
        // The design's own 28, read from the rung the scale already has rather than
        // written again here.
        height: "var(--h-28)",
        flex: "none",
        padding: "0 var(--sp-5)",
        gap: "var(--sp-7)",
        // The floor's two halves: a rule above and a fill of its own. `--tervin-raised`
        // rather than the design's translucent page, because a flat chrome has nothing
        // behind this band to show through and because a floor is not the brightest
        // surface in the room, which is the rule `app.zones.dom.test.tsx` holds this band
        // to and the status rail before it.
        borderTop: "1px solid var(--tervin-line)",
        background: "var(--tervin-raised)",
        // The chrome's mono, not the terminal's: this is machine vocabulary in furniture,
        // and `--font-mono` is whatever face the user chose for their shell.
        fontFamily: "var(--font-meta)",
        fontSize: "var(--text-meta)",
        // Once for the whole band rather than per slot. Three fields here count upward
        // while somebody is reading them, and proportional figures make the whole line
        // twitch sideways on every tick.
        fontVariantNumeric: "tabular-nums",
        color: "var(--tervin-muted)",
        // One line at every width the window config permits. A bare `<span>` in a flex
        // row shrinks to its longest word and then wraps, and this box has a fixed
        // height, so the overflow would be painted above and below the band and over the
        // terminal. Every slot is `.truncate`, which is what makes the shrink an ellipsis
        // rather than a second line, and every slot carries its whole value in a `title`.
        // `overflow` is the guarantee rather than the mechanism: with the slots
        // truncating there is nothing left to clip, and a slot added later without
        // `.truncate` is contained instead of drawn over the well.
        overflow: "hidden",
        whiteSpace: "nowrap",
      }}
    >
      {/* The `title` is the whole path, not the shortened one, and never nothing:
          `shortenPath` elides the middle and `.truncate` elides the end, so this slot is
          the one place the directory can be read in full. A pane with no directory of its
          own falls back to the project root, and where there is neither the slot is
          absent rather than drawn empty.

          Still the pane's own directory rather than the root the rest of the window
          names. The root follows the focused pane and resolves to the enclosing
          repository, so `cd src/` moves this slot and deliberately moves nothing else: a
          pane *below* its project root is where most of the work happens. What that costs
          is a line that reads as a disagreement with the repository chip in the top bar,
          and `railDirectory` is where it is made to read as the relationship it is
          instead. No colour and no chip for it: a normal state drawn as a warning is a
          warning that stops being read. */}
      {shellSlot !== "" && (
        <span className="truncate" data-testid="bar-shell" title={directory.title}>
          {shellSlot}
        </span>
      )}

      {/* Only for a pane that reaches off this machine, and then it is the connection's
          own name: `title` is what the pane was opened as, which for an SSH session is
          the host. A local pane says nothing here, because the shell and the directory
          beside this are already this machine's and a word that is "local" in every
          window Tervin will ever draw carries nothing. Amber only for a session that has
          ended, matching the strip in the pane; a spawn in flight is not a fault. */}
      {pane?.remote && (
        <span
          className={`truncate${connection === "disconnected" ? " tone-amber" : ""}`}
          data-testid="bar-host"
          title={
            connection === "disconnected"
              ? t("app.remote.ended")
              : connection === "connecting"
                ? t("app.remote.pending")
                : t("app.remote.other")
          }
        >
          {pane.title}
          {connection && ` · ${connection}`}
        </span>
      )}

      {/* Said only where the pane has a reason to give: a shell Tervin launched and could
          not inject into, a pane opened to run something that is not a shell, or a prompt
          that has gone somewhere the hook does not reach. A pane with a hook and no
          commands yet says nothing here, because "no Blocks" about a shell that has never
          been asked to produce one is a claim with nothing behind it, and the entry is
          withdrawn the moment a Block actually forms. */}
      {pane?.noBlocksReason && (
        <span className="truncate tone-amber" data-testid="bar-no-blocks" title={pane.noBlocksReason}>
          no Blocks
        </span>
      )}

      {/* One word, and only while the mode is on. This band belongs to a tab, so it says
          that broadcast exists and the tooltip says where; the count and the reachability
          belong to the marks in the panes themselves, which are what you are looking at
          when you type. Amber for the reason "no Blocks" is: not an error, a state worth
          noticing. */}
      {s.broadcast && (
        <span
          className="truncate tone-amber"
          data-testid="bar-broadcast"
          title={`Keystrokes in the ${s.broadcast.paneIds.length} panes of ${
            broadcastTab ? `“${broadcastTab}”` : "that tab"
          } go to all of them. Panes in other tabs are unaffected.`}
        >
          broadcast
        </span>
      )}

      {/* The held first half of a two-chord sequence. Here for the reason scrollback's
          pending `g` is on the pane strip: the keystroke was consumed and visibly did
          nothing, so the wait has to be on screen or the next key means something else
          for no reason anyone can see. */}
      {s.pendingKeyPrefix && (
        <span
          className="truncate tone-amber"
          data-testid="bar-key-prefix"
          title={`${formatChord(s.pendingKeyPrefix)} starts a two-chord sequence. The next chord completes it; Escape cancels. Any other key goes to the pane.`}
        >
          {formatChord(s.pendingKeyPrefix)} pending
        </span>
      )}

      {/* The branch and how it stands against its upstream. The dirty count is in the top
          bar's repository chip, and a second copy of it under the well would be one fact
          drawn twice in one window. What is here is what that chip does not say: whether
          this branch is ahead or behind, and whether a rebase or a merge is mid-flight.
          The slot is drawn only when it has one of those, or when the focused pane has
          walked out of the project, which is exactly when the chip goes quiet and this
          becomes the only place the branch is named. */}
      {s.gitStatus && railGitHasNews(s.gitStatus, focusedPaneIsInProject(s)) && (
        <span className="truncate" data-testid="bar-git" title={gitRailTitle(s.gitStatus)}>
          {s.gitStatus.branch ?? "detached"}
          {s.gitStatus.ahead > 0 && ` ↑${s.gitStatus.ahead}`}
          {s.gitStatus.behind > 0 && ` ↓${s.gitStatus.behind}`}
          {s.gitStatus.operation_in_progress && ` · ${s.gitStatus.operation_in_progress}`}
        </span>
      )}

      {/* A tag rather than a sentence, in the Glow key chip: machine vocabulary in the
          chrome's mono, a span rather than a control, because there is nothing to press
          on a statement of where an agent's edits land. The design draws an icon beside
          it; the chip has no icon slot and one word without a glyph says the same thing,
          so none is drawn rather than a second vocabulary invented for it. */}
      {isolation && (
        <span className="truncate" data-testid="bar-isolation" title={isolation.claim}>
          <Chip kind="key" label="Worktree" />
        </span>
      )}

      <div className="grow" />

      {/* Every agent in the workspace in one phrase, not only the one on screen: the Deck
          is a surface away, and an agent that stopped to ask something in a Thread nobody
          is looking at is exactly the one worth counting. */}
      {agents && (
        <span
          className="truncate"
          data-testid="bar-agents"
          // The surface by name rather than by chord: a chord written into a sentence
          // keeps its shape after the binding moves, and this one is not read from the
          // keymap.
          title={t("app.rail.agents")}
        >
          {agents}
        </span>
      )}

      {/* Background work, next to the agents phrase and built the same way. Truncated
          rather than wrapped, with the full title in the tooltip: this band is one line
          and an index task names an absolute path. */}
      {taskPhrase && (
        <span
          className="truncate"
          data-testid="bar-tasks"
          title={[...tasks.map((task) => task.title), t("app.rail.tasks")].join("\n")}
        >
          {taskPhrase}
        </span>
      )}

      {mode ? (
        // The description where the session gave one, and the mode's own name where it
        // did not: a runtime may list a mode with no description at all, and a truncated
        // word with no tooltip is a state nobody can read.
        <span className="truncate" data-testid="bar-mode" title={mode.description ?? mode.name}>
          {mode.name.toLowerCase()}
        </span>
      ) : (
        modeId && (
          <span className="truncate" data-testid="bar-mode" title={t("app.rail.mode")}>
            {modeId}
          </span>
        )
      )}

      {meta?.model && (
        <span
          className="truncate"
          data-testid="bar-model"
          // The one slot whose whole value is a name nobody here chooses: a runtime
          // reports whatever string it reports. Truncating it without a tooltip would
          // leave `claude-sonnet-4-5` readable as `claude-sonn…` and nowhere else.
          title={`The model this session reports using: ${meta.model}`}
        >
          {meta.model}
        </span>
      )}

      {status && <ThreadState status={status} paneId={paneThread ? paneId : null} thread={paneThread} />}

      {/* Tokens, money, or whichever of the two the runtime reported. Absent for a
          runtime that has priced nothing, which is not the same as free, and is why there
          is no `$0.00` anywhere in this component. */}
      {cost && (
        <span
          className="truncate"
          data-testid="bar-cost"
          // The breakdown where the runtime gave one, and the figures themselves where it
          // gave only a total. `12.4k tok · $0.42` is the first thing this line cuts after
          // the Thread's state, and `formatTokens` has already rounded, so without this
          // there was nowhere to read what was actually reported.
          title={
            cost.breakdown.length > 0
              ? `Reported by this session:\n${cost.breakdown.join("\n")}`
              : [
                  cost.tokens !== null ? `${cost.tokens.toLocaleString()} tokens` : null,
                  cost.usd !== null ? formatUsd(cost.usd) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
          }
        >
          {[
            cost.tokens !== null ? `${formatTokens(cost.tokens)} tok` : null,
            cost.usd !== null ? formatUsd(cost.usd) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      )}

      {/* Spec 19.4's `{{levelLabel}} mode`, and the only place outside Settings that says
          which level is in force. Drawn for all three rather than only for the two that
          are not the default, which is the opposite of how every other slot in this line
          behaves, and deliberately. The other slots describe something that is happening;
          this one describes how much Tervin is saying about what happens, and the person
          who needs it is the one who chose Expert weeks ago and is now wondering where
          the explanations went. A slot that appeared only in the states they are trying to
          leave would be absent exactly when it is looked for.

          No tone: a disclosure level is a preference the user set, not a state worth
          noticing. Capitalised, unlike the mode beside it, because it is a name rather
          than a word in a sentence. */}
      <span
        className="truncate"
        data-testid="bar-disclosure"
        title={disclosureRailTitle(s.disclosure)}
      >
        {disclosureRailLabel(s.disclosure)}
      </span>

      <ReturnLink />
      <InspectorToggle keymap={keymap} />
    </div>
  );
}

/**
 * What the session is doing, and the route into Tervin's record of it.
 *
 * The state was a word and the route was a button somewhere else, which is one fact and one
 * control with nothing joining them. Both directions of that route existed as ideas and
 * neither worked: `Pane.threadId` was declared from the beginning and written by nothing, so
 * a pane running an agent knew it only in the sense that the agent's output was on its
 * screen, and `ObservedNotice`'s **Show the pane** looked its pane up by the id the *host*
 * generated in a tree keyed by the ids this window generated, so it matched nothing and drew
 * nothing.
 *
 * **The word is the link, where there is somewhere to go.** A pane with a Thread behind it
 * says `waiting for approval` and pressing that opens the Thread; a pane with none says the
 * same word as text. That is one element rather than a word beside a button that repeats it,
 * and the difference between the two forms is the thing the reader can act on.
 *
 * The link is drawn only where the pane has a Thread of its own, so what is pressed is
 * never a route into a session other than the one the pane is running; where the band is
 * describing the focused Thread instead, the word is a word.
 *
 * No claim about control: an agent started in a pane is one Tervin watches, and the panel
 * that opens says so where there is room to.
 */
function ThreadState({
  status,
  paneId,
  thread,
}: {
  status: NonNullable<ReturnType<typeof threadStatus>>;
  /** The pane the Thread below is running in, or null when there is nowhere to go. */
  paneId: string | null;
  thread: ReturnType<typeof useWorkspace.getState>["threads"][string] | null;
}) {
  const s = useWorkspace();
  const paneThread = thread;
  // The note where there is one, and the phrase itself where there is not. `waiting for
  // approval · observed` is the longest thing this line says, so it is the slot the ellipsis
  // reaches first, and `threadStatus` writes a note for some states and not others.
  const note = status.note ?? `${status.label}${!status.enforceable ? " · observed" : ""}`;
  const words = (
    <>
      {status.label}
      {!status.enforceable && " · observed"}
    </>
  );

  if (!paneId || !paneThread) {
    return (
      <span className={`truncate tone-${status.tone}`} data-testid="bar-thread-state" title={note}>
        {words}
      </span>
    );
  }

  return (
    <button
      // The band's own link: no border, no fill, no height of its own, so a control in a
      // 28px band with `overflow: hidden` is the words and not a box drawn around them.
      className={`bar-link truncate tone-${status.tone}`}
      data-testid="bar-thread-state"
      onClick={() => s.revealPaneThread(paneId)}
      // Names what the Thread is before offering it, because "Thread" is the product's word
      // and the reader in a terminal pane is looking at the agent rather than at Tervin's
      // record of it.
      title={`${note}\n${paneThread.runtimeId} is running in this pane. This opens Tervin's record of it, “${paneThread.title}”.`}
    >
      {words}
    </button>
  );
}

/**
 * The way back to wherever a reveal came from.
 *
 * **It replaces the route out rather than joining it.** After crossing from a Thread you are
 * standing on that Thread's own pane, so an `Open the Thread` beside a `Back to …` would be
 * two controls with one destination and only one of them says where you came from. The
 * store's `returnPlace` is written by a reveal and cleared by the user moving of their own
 * accord, so this is drawn exactly while a way back is a true offer; `ThreadPanel` draws the
 * other end.
 */
function ReturnLink() {
  const s = useWorkspace();
  if (!s.returnPlace) return null;

  return (
    <Button
      variant="ghost"
      size="band"
      testId="bar-return"
      onClick={() => s.returnFromReveal()}
      // "the surface, the Thread and the pane you came from" rather than "that were in front
      // of you before you came here": the three things restored are the claim.
      title={t("app.rail.back")}
    >
      {s.returnPlace.label}
    </Button>
  );
}

/**
 * The band's third control, and the context inspector's only on-screen affordance.
 *
 * **The band draws up to three controls and every other field in it is text.** This one is
 * always there; `ThreadState` above becomes a button exactly while the focused pane is
 * running a Thread the window still holds, and `ReturnLink` is drawn exactly while a reveal
 * left somewhere to return to. All three are conditions about what the store has, so the
 * ordinary band under a shell pane is this button and a line of facts. A field that is a
 * fact stays a `<span>`, because a fact you can press is a fact that looks like it does
 * something.
 *
 * The inspector shipped reachable by `⌘B` and by one row of the palette: a chord a
 * first-run user has not been told, and a list they have to know to open.
 *
 * **Labelled with what pressing it does, never with the state it is in.** A control
 * reading `inspector` beside an inspector that is already open reads as a label for the
 * column rather than as a way to close it. `aria-pressed` carries the state for anything
 * that cannot see the column itself.
 *
 * **It says why before it is pressed, not only after.** `toggleInspector` refuses below
 * the width threshold and pushes the sentence to the notices; the same sentence is this
 * button's tooltip in that state, from the same constant. A control that changes its
 * label and does nothing is a defect, and the reason has to be readable before someone
 * spends a click finding out. Left enabled rather than disabled, because the store is
 * what explains and a disabled control explains nothing to the person who wanted to know
 * why.
 *
 * **One refusal here where the rail had two.** `toggleInspector` also refuses on the
 * Agents surface, where the inspector would be the same Thread twice. That state has no
 * site on this band: the band is drawn under the Terminal well and the Agents surface has
 * no terminal well, so a branch for it would be a sentence that can never be read.
 *
 * The Glow ghost button at the `band` rung, which is the library's 28px control and arrived
 * for this band. It was `.btn btn-xs` for one task, because the smallest Glow rung was
 * `inline` at 32 and a 32px control in a 28px band with `overflow: hidden` is clipped top
 * and bottom; the rung is on the scale, so what changed is that the library has it rather
 * than that the band grew.
 */
function InspectorToggle({ keymap }: { keymap: ReturnType<typeof useKeymap> }) {
  const s = useWorkspace();
  const visible = inspectorVisible(s);
  const refusal = s.inspectorForceClosed ? TOO_NARROW_FOR_INSPECTOR : null;

  // Whether this control has been pressed while it could not act.
  //
  // The reason is reachable two other ways and neither is the moment it is wanted. The
  // `title` needs a hover, which is a pointer resting on a control the reader has already
  // decided to press, and `toggleInspector` pushes a notice, which is a row somewhere
  // else that a busy session may have scrolled or that the reader may already have
  // cleared.
  //
  // So the reason also lands beside the control, on the press, and stays while the
  // refusal holds. Not shown before the press: a sentence under an ordinary-looking
  // button is furniture, and the control is correct to be pressable, since it is `⌘B`'s
  // own affordance and the store is what explains.
  const [askedAndRefused, setAskedAndRefused] = useState(false);
  // The condition can end without another press, because the window widens, and a
  // sentence outliving its reason is the defect one level along.
  useEffect(() => {
    if (!refusal) setAskedAndRefused(false);
  }, [refusal]);

  return (
    <>
      <Button
        variant="ghost"
        size="band"
        testId="bar-inspector"
        pressed={visible}
        title={refusal ?? withChord(keymap, "The context inspector", "inspector.toggle")}
        // Announced to a screen reader as the control's own description, so the reason
        // arrives with the control rather than as a row somewhere else on the page.
        describedBy={askedAndRefused ? "bar-inspector-refusal" : undefined}
        onClick={() => {
          if (refusal) setAskedAndRefused(true);
          s.toggleInspector();
        }}
      >
        {visible ? "hide inspector" : "show inspector"}
      </Button>
      {askedAndRefused && refusal && (
        <span
          id="bar-inspector-refusal"
          className="meta selectable"
          data-testid="bar-inspector-refusal"
          // `role="status"` rather than `alert`: this is the answer to something the
          // reader just did, not an interruption.
          role="status"
        >
          {refusal}
        </span>
      )}
    </>
  );
}
