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
 * **What the design draws here, and when each part of it arrived.** The design's own bar
 * carries a runtime version, a package manager version, an isolation tier, and CPU and RAM
 * updated each second. The two versions were absent for one reason and it was the right
 * one: nothing in this tree read `node --version`, and a version drawn from nothing is the
 * shape of claim the honesty rule exists to refuse. `tervin-app/src/toolchain.rs` is the
 * source now, so [`ToolVersions`] draws them — through the one PATH implementation, and
 * with the two absences kept apart, because "not installed" is an observation and "Tervin
 * could not check" is not. The two figures are here since phase 5, over `system_load`, and
 * they are read on a timer rather than each second, for the reason beside
 * [`MACHINE_POLL_MS`].
 *
 * **What the rail drew and this does not.** The surface dock, which is navigation and is the
 * shell's rail. Everything else the rail carried is here, and the route from a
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
import * as api from "../lib/api";
import { Button } from "../design/glow";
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

  // The isolation tier: which of the two Tervin has the Thread this band is about is
  // running under, or nothing.
  //
  // **Two words, and the second is not the Deck's.** The Deck's Isolation column says
  // "Shared" under a header that supplies the subject; this band has no header, so
  // "Shared" alone would be a word with the question still in it — shared with whom. The
  // band says "Project directory", which is the thing itself, and it is the wording the
  // control this field reports on already uses: the composer's switch is "Share the
  // project directory", so the statement and its consequence name one place.
  //
  // Three things have to hold before this says "Worktree": Tervin cut one, the Thread is
  // this window's own so there is a placement to read at all, and the runtime has not
  // reported working somewhere else. `placementNote` is what decides the third, and its
  // marker is the branch in exactly the arm that claims isolation, so the comparison
  // below is that arm and not a reading of its prose. A chip that said "Worktree" over an
  // agent editing the tree you are looking at is the single most expensive thing this
  // field could get wrong.
  //
  // **The shared arm needs no such check, and that asymmetry is the honesty rule rather
  // than an omission.** The isolated arm is the one that can over-claim, because it is the one
  // that promises your own tree is untouched; a Thread Tervin pointed at the project
  // directory promises nothing, so a runtime working somewhere else can only make that
  // claim safer. There is nothing there for a contradiction to take away.
  //
  // Nothing at all where no Thread has been composed. That absence is the design's
  // default filled in with a guess if it is drawn any other way: the design's own strip
  // falls back to "Worktree" with no Thread in hand, and a tier drawn for a Thread that
  // does not exist is a claim about a checkout nobody made.
  const placement = thread?.placement ?? null;
  const placed = placementNote(placement, meta?.cwd);
  const isolation = (() => {
    if (!placement || !placed) return null;
    // The directory in full in both arms. It is the one fact that distinguishes one
    // worktree from another and the project directory from either, and it is the fact a
    // single word cannot carry — `shortenPath` is not used, because this is the tooltip
    // and the tooltip is where a path is read rather than recognised.
    if (placement.kind === "shared") {
      return { tier: "Project directory", note: placed, path: placement.path };
    }
    return placed.marker === placement.worktree.branch
      ? { tier: t(`agents.isolation.${placement.tier}`), note: placed, path: placement.worktree.path }
      : null;
  })();

  // Quiet chrome's half of this band: the tool versions, the model, the cost, the
  // disclosure level and the machine load are readouts nobody is asked to act on. Every
  // amber field, the agents and tasks phrases, the Thread's state and both controls stay.
  const quiet = s.appearance.quietChrome;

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
        // The floor's two halves: a rule above and a fill of its own.
        //
        // Opaque rather than the design's translucent value, because a flat chrome has
        // nothing behind this band to show through — that part has always been right. What
        // it named was the wrong one of the two opaque candidates. The design composites
        // its page, 10/11/15 at seven tenths, over `--well: #0D0E14` and lands on
        // `#0B0C10`, which is Glow's page to within a step per channel: the design's band
        // *is* the page, showing through. `--tervin-raised` is `#0E0F16` under Glow, one step
        // *above* the well it sits under where the design is two below it, and a floor
        // that is lighter than the thing above it reads as a shelf.
        //
        // `app.zones.dom.test.tsx` holds what is left of the old claim — that this is not
        // the brightest surface any chrome paints — and now holds the one that replaced
        // "separated from the page": separated from the *well*, which is what this band is
        // under since it stopped being a footer across the window.
        borderTop: "1px solid var(--tervin-line)",
        background: "var(--tervin-bg)",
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
      {/* The design's left cluster, in the design's own order: the runtime, the package
          manager, and where the Thread's edits land. It is first here rather than after
          the pane's own facts because that is where the design draws it and because the
          three describe the machine and the session rather than the rectangle — the
          pane's shell, directory, host and branch follow, and the band still reads
          outward from the widest fact to the narrowest. */}
      {!quiet && <ToolVersions />}

      {/* Two words at most, drawn as text, and **a readout rather than a control**. The
          switch this reports on did not move here; only the statement of its consequence
          did, so there is nothing to press and nothing that looks like it.

          **Text rather than the Glow key chip it was, for two reasons that agree.** The
          design draws this as a span in the band's own ink, with no border and no fill,
          which is what the rest of this line is; a bordered pill among plain fields is the
          one thing on the band that looks pressable, and this is the field that most needs
          not to. The second reason is mechanical and is why it changed now: `.truncate`
          ellipses *text*, and an inline-flex chip inside it is an atomic box, so it is
          clipped with no ellipsis instead. That was survivable while the only value was
          `Worktree` at 72px; `Project directory` is 129px on a line already over its width,
          and a field that silently loses its end is the truncation rule failing in the one
          state it exists for.

          **No glyph, and this time it is measured rather than argued.** The design puts
          U+29C9 before the word. CSS font matching runs per codepoint, and that codepoint is
          in neither bundled face — 225 in Geist Mono and 538 in Geist, and it is in neither
          — so drawing it would put one character from the platform's fallback chain beside a
          word from ours, in a different advance and a different cap height. That is the
          defect `design/glyphs.test.ts` exists to catch, and it catches it: writing the
          character even in this comment failed that scan, which reads comments on purpose.
          It is named by codepoint here for that reason. The word alone says the same thing
          in one face.

          **This field may elide, and the two beside it may not.** A tier is a word, and no
          tier Tervin has is a prefix of another, so `Worktr…` still names the worktree and
          `Project dir…` still names the project directory. A version is not a word: `node
          v22…` is the `CPU 5…` defect one field along, and `ToolVersions` holds its width
          for exactly that reason.

          Three things in the tooltip and not one. `placementNote`'s claim is what is true;
          its detail is the placement's own reason for the shared arm and, for the isolated
          one, what a worktree means when the Thread stops — that it was checked out at
          HEAD, so uncommitted work is not in it, which is the half a user otherwise learns
          by losing some. The path is the third, in full, because it is what tells one
          worktree from another. */}
      {isolation && (
        <span
          className="truncate"
          data-testid="bar-isolation"
          title={`${isolation.note.claim}\n${isolation.note.detail}\n${isolation.path}`}
        >
          {isolation.tier}
        </span>
      )}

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

      {/* **The second absence, and it is not the one above.** A pane can lose only its
          prompt-end mark — a prompt framework that rewrites `PS1` after Tervin's hook has
          appended to it, which powerlevel10k does on every prompt — and then Blocks go on
          forming and being listed while the well cannot place them and the typed line
          cannot be read. "no Blocks" would be false there, which is why the store keeps two
          fields rather than one.

          Drawn only where the first is not: a pane recording nothing has nothing to say
          about where it cannot draw them, and two amber words about one pane read as two
          faults. The sentence is `TerminalPane.tsx`'s, so this band and zone 3 cannot word
          the same observation differently. */}
      {!pane?.noBlocksReason && pane?.unplacedBlocksReason && (
        <span
          className="truncate tone-amber"
          data-testid="bar-unplaced-blocks"
          title={pane.unplacedBlocksReason}
        >
          Blocks not drawn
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

      {!quiet && meta?.model && (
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
      {!quiet && cost && (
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
      {!quiet && (
        <span
          className="truncate"
          data-testid="bar-disclosure"
          title={disclosureRailTitle(s.disclosure)}
        >
          {disclosureRailLabel(s.disclosure)}
        </span>
      )}

      {/* The design puts these two at the far right of the strip, past everything else
          it draws. Here that is the end of the fields, before the two controls: a
          control that moved because a number grew a digit would be a control you have
          to find again, and these are the only fields on the band that change without
          anything happening. */}
      {!quiet && <MachineLoad />}

      <ReturnLink />
      <InspectorToggle keymap={keymap} />
    </div>
  );
}

/**
 * The runtime and the package manager the design draws at the left of the strip.
 *
 * **Read once, and that is a statement about what a version is rather than a saving.** The
 * two figures beside these are measurements and change while you watch them; a version
 * changes when somebody installs a different one, which they do from a shell in a session
 * this window is not watching. So there is no timer here and no `visibilitychange`
 * listener: one `invoke` when the band mounts, and the host keeps the answer for the life
 * of the process. What invalidates it is restarting Tervin, and the host's cache is
 * deliberate about one case — an answer that says Tervin *could not check* is not kept, so
 * a login-shell probe that timed out during launch is asked again rather than frozen into
 * the band for the session. The band mounts when the Terminal surface is drawn, so coming
 * back to Terminal is when that retry happens.
 *
 * **Nothing at all until the host has answered**, which is the band's rule everywhere: a
 * field holding a dash is a gap in a line read left to right.
 *
 * **Three sentences and never two.** `not installed` is an observation — the login shell
 * answered and neither PATH has this program. `version unknown` is "Tervin could not
 * check", and the reason behind it is in the tooltip: a shell that would not answer, a
 * program that would not answer, or one that answered in a shape that is not a version.
 * Printing the first of those on the evidence of the second is Tervin's own short PATH
 * worded as the user's mistake, which is the defect `tervin_core::binaries` exists to
 * remove.
 *
 * No tone on either absence. A `node` this machine does not have is not a fault Tervin
 * observed, and a band that drew it amber would be Tervin having an opinion about what the
 * user ought to have installed.
 */
function ToolVersions() {
  const [chain, setChain] = useState<api.Toolchain | null>(null);

  useEffect(() => {
    let live = true;
    api
      .toolchain()
      .then((next) => {
        if (live) setChain(next);
      })
      .catch((e: unknown) => {
        // The IPC boundary itself, not a refusal from the host. It is still an answer
        // Tervin does not have, so it lands in the arm that says so rather than leaving
        // the two fields absent as though nothing had been asked.
        if (live) setChain(unreadable(e));
      });
    return () => {
      live = false;
    };
  }, []);

  if (!chain) return null;

  const node = toolField("node", chain.node);
  const pnpm = toolField("pnpm", chain.pnpm);

  return (
    <>
      {/* Written out rather than drawn from a list, because `design/columns.test.ts`
          finds this band's fields by reading this file for a literal `data-testid="bar-…"`
          and holds each one it finds to truncating with a title. Two fields drawn by one
          component from a prop are invisible to that scan — which is the arrangement the
          two load figures are stuck with and have to assert for themselves. These two are
          not stuck with it. */}
      <span
        className="truncate"
        data-testid="bar-node"
        style={node.figure ? { flex: "none" } : undefined}
        title={node.title}
      >
        {node.text}
      </span>
      <span
        className="truncate"
        data-testid="bar-pnpm"
        style={pnpm.figure ? { flex: "none" } : undefined}
        title={pnpm.title}
      >
        {pnpm.text}
      </span>
    </>
  );
}

/**
 * One version field: what it says, what its tooltip says, and whether it may shrink.
 *
 * **`figure` is the elision decision and it turns on the state, not on the field.** A
 * version is a measurement in the sense that matters here: `node v22…` could be 22.11.0 or
 * 22.9.1 and the reader has no way to tell, which is exactly the defect
 * `a_resting_figure_holds_its_width_so_a_measurement_is_never_ellipsed` was written for one
 * field along. So a field carrying a version holds its width and the prose beside it
 * shrinks first. A field carrying a *sentence* — not installed, version unknown — is prose
 * itself, and an ellipsis through prose still reads as prose, so it takes the shrink like
 * every other slot. `.truncate` stays on the element either way, and the whole value is in
 * the `title` either way.
 *
 * The version text is the program's own, unaltered: `node --version` prints `v22.11.0` and
 * `pnpm --version` prints `10.32.1`, and the `v` on one and not the other is theirs. A
 * band that normalised it would be inventing a version string rather than reporting one.
 */
function toolField(
  name: string,
  tool: api.ToolVersion,
): { text: string; title: string; figure: boolean } {
  switch (tool.state) {
    case "version":
      return { text: `${name} ${tool.text}`, title: tool.note, figure: true };
    case "not_installed":
      return { text: `${name} not installed`, title: tool.reason, figure: false };
    case "unknown":
      // Not "not installed", and not a blank. The word is about the *version* because
      // that is the thing Tervin does not have; whether the program is there is a
      // separate question and the tooltip is where its answer is.
      return { text: `${name} version unknown`, title: tool.reason, figure: false };
    default:
      // **Unreachable by the type and reachable in fact, which is why it is here.** The
      // union above is written by hand and the host's enum is written in Rust; nothing
      // compiles the two against each other, so a renamed variant or a fourth arm arrives
      // here as a shape this function has never seen. Without this the switch falls out
      // returning `undefined`, `.figure` throws inside render, and a status field takes
      // the band down with it.
      //
      // "Do not drop what you cannot classify": the honest sentence for a payload the
      // interface cannot read is that the version is unknown, and the raw payload goes in
      // the tooltip so whoever looks can see what actually arrived.
      return {
        text: `${name} version unknown`,
        title: `Tervin's interface does not recognise what the host said about \`${name}\`, so it cannot report a version. The host sent: ${JSON.stringify(tool)}`,
        figure: false,
      };
  }
}

/** What a failed `invoke` says, in the shape an answer from the host arrives in. */
function unreadable(e: unknown): api.Toolchain {
  const reason = `Tervin could not ask this machine which versions are installed: ${
    e instanceof Error ? e.message : String(e)
  }`;
  return { node: { state: "unknown", reason }, pnpm: { state: "unknown", reason } };
}

/**
 * How often the machine is asked what it is doing.
 *
 * The design updates these two each second. A reading is two subprocesses on the host —
 * `ps` over the whole process table and `vm_stat` — measured at 27ms together on a
 * ten-core machine, so a reading a second is a continuous 2.7% of one core spent
 * measuring, which is a status bar that moves the number it reports. At five seconds
 * that cost is a twentieth of it.
 *
 * Five rather than two for a reason that is about the figure and not only about the
 * cost: `ps` reports a decaying average over up to a minute of real time, so asking
 * faster redraws an estimate that has not finished moving. Five seconds is inside the
 * time a person spends noticing a build has gone slow and outside the time the
 * underlying average takes to answer at all.
 */
export const MACHINE_POLL_MS = 5000;

/**
 * The two figures the design draws at the right of the strip, and the claim each one
 * expands into.
 *
 * **A share is an attribution, and Tervin may only make the one it observed.** The host
 * walks the process tree down from this window, so what is counted is every pane this
 * window opened and every agent started in one; where that walk can have missed
 * something — panes held by a daemon, a line of `ps` that could not be read — the host
 * says so and this says "at least" instead of stating a total. Where nothing Tervin
 * started is running there is no share element at all, because `0%` reads as a
 * measurement of something that is there.
 *
 * **It draws nothing at all until the first reading arrives**, which is the band's rule
 * everywhere else: a slot holding `—` is a gap in a line read left to right, and a slot
 * holding the last figure it had is a measurement of a moment that has passed.
 *
 * Mounted from inside the band, which is drawn under the Terminal well and nowhere else,
 * so the timer exists exactly while the figures are on screen. It stops again while the
 * window is hidden: a window behind another one is a window nobody is reading this line
 * in, and the reading would still cost what it costs.
 *
 * No colour on either figure, where the design draws one cyan and one violet. Accent as
 * text has one exception in this product and it is a file path; two numbers that are the
 * same kind of fact as the rest of the line are drawn the same way as the rest of the
 * line.
 */
function MachineLoad() {
  const [load, setLoad] = useState<api.SystemLoad | null>(null);
  // Hover expands both, as the design's own strip does. Scoped to the pair rather than
  // to the whole band: the band is a line somebody crosses with the pointer on the way
  // to the inspector button, and text that grows under a moving pointer moves the thing
  // being aimed at.
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setInterval> | undefined;

    function readNow() {
      api
        .systemLoad()
        .then((next) => {
          if (live) setLoad(next);
        })
        .catch((e: unknown) => {
          // Not a refusal from the platform — this is the IPC boundary itself failing,
          // which is a different sentence and still a sentence. The last figure is
          // dropped rather than left on screen: it was true five seconds ago and says
          // nothing about now.
          if (live) setLoad(unreachable(e));
        });
    }

    function start() {
      if (timer !== undefined) return;
      readNow();
      timer = setInterval(readNow, MACHINE_POLL_MS);
    }
    function stop() {
      if (timer === undefined) return;
      clearInterval(timer);
      timer = undefined;
    }

    // Read on the way back rather than waiting out the interval, so a window brought
    // forward does not show a figure taken before it was hidden.
    const onVisibility = () => (document.hidden ? stop() : start());
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      live = false;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  if (!load) return null;

  // Both halves refuse together whenever it is the process table that failed, which is
  // every refusal the host has today. One sentence then, rather than the same sentence
  // twice in a line that is one line.
  if (
    load.cpu.state === "refused" &&
    load.memory.state === "refused" &&
    load.cpu.reason === load.memory.reason
  ) {
    return (
      <span className="truncate" data-testid="bar-load-refused" title={load.cpu.reason}>
        {load.cpu.reason}
      </span>
    );
  }

  return (
    // No test id of its own, and that is a rule rather than an omission:
    // `design/columns.test.ts` reads this file for `bar-*` ids and holds each of them to
    // truncating with a `title`, because each of them is a field. This is not a field, it
    // is where the pointer is noticed, and the two fields inside it carry both.
    <span
      style={{
        display: "flex",
        // The band's own gap, so the pair reads as two fields of it rather than as a
        // group that was added later.
        gap: "var(--sp-7)",
        minWidth: 0,
        // **The group holds its width exactly while the figures inside it do.**
        //
        // This used to shrink unconditionally, with the reason "otherwise the pair refuses
        // to shrink and the fields to its left are the ones the ellipsis reaches first" —
        // which had the rule backwards and was invisible until the band ran out of room.
        // The two `Figure`s are `flex: none` at rest; a parent that shrinks below them does
        // not ellipse them, it lets them *overflow it*, and what they overflow into is the
        // inspector button. Photographed at 1440 with both side columns open, the band is
        // 708px: this box was squeezed to 82.8px for 112.6px of content and `RAM 64%` was
        // drawn from 546.9 to 595.2, under a button starting at 581.4.
        //
        // So at rest the group is as rigid as its contents and the prose beside it gives
        // way, which is the same sentence `Figure` already carries. Expanded it is prose
        // itself — "34%, Tervin at least 8% of 34%" — and shrinks like everything else.
        flex: expanded ? undefined : "none",
      }}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
    >
      <Figure label="CPU" testId="bar-cpu" reading={load.cpu} expanded={expanded} kind="cpu" />
      <Figure label="RAM" testId="bar-ram" reading={load.memory} expanded={expanded} kind="memory" />
    </span>
  );
}

/** What a failed `invoke` says, in the shape a refusal from the host arrives in. */
function unreachable(e: unknown): api.SystemLoad {
  const reason = `Tervin could not ask this machine for its load: ${
    e instanceof Error ? e.message : String(e)
  }`;
  return { cpu: { state: "refused", reason }, memory: { state: "refused", reason } };
}

/** The machine's own figure, in whole percent, which is what the design draws. */
function machinePercent(value: number): string {
  return `${Math.round(value)}%`;
}

/**
 * A share, which is printed to two places while it is below one percent.
 *
 * The honesty rule decides the exception rather than the design: a shell pane sitting at
 * a hundredth of a core is a process that is running, and rounding it to `0%` is the
 * zero an absent share exists to avoid, one field along.
 */
function sharePercent(value: number): string {
  if (value >= 1) return `${Math.round(value)}%`;
  return `${value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}%`;
}

/**
 * One figure: the machine's, and on hover what part of it Tervin started.
 *
 * The expansion is the design's sentence — `34%, agents 8% of 34%` — with the subject
 * corrected to what is actually counted. The set is every process this window started,
 * which is its panes and whatever is running in them, so "agents" would be a claim about
 * a `vim` as much as about a Claude. "at least" is the floor and is never printed for a
 * walk that found everything.
 *
 * **Its test id is a prop, so `design/columns.test.ts` does not see these two fields.**
 * That scan reads this file for a literal `data-testid="bar-…"` and holds each one it
 * finds to truncating with a title; two fields drawn by one component are written once
 * and are invisible to it. The rule still applies and is asserted instead by
 * `both_figures_truncate_and_keep_the_whole_claim_reachable` in `statusbar.dom.test.tsx`,
 * over the rendered band rather than over the source.
 */
function Figure({
  label,
  testId,
  reading,
  expanded,
  kind,
}: {
  label: string;
  testId: string;
  reading: api.LoadReading;
  expanded: boolean;
  kind: "cpu" | "memory";
}) {
  if (reading.state === "refused") {
    return (
      <span className="truncate" data-testid={testId} title={reading.reason}>
        {reading.reason}
      </span>
    );
  }

  const machine = machinePercent(reading.percent);
  const share = reading.share;
  const mine = share ? sharePercent(share.percent) : null;
  const words =
    share && mine
      ? `${label} ${machine}, Tervin ${share.floor ? "at least " : ""}${mine} of ${machine}`
      : `${label} ${machine}`;

  const measures =
    kind === "cpu"
      ? `${machine} of this machine's processors are in use.`
      : `${machine} of this machine's memory is in use: active, wired and compressed.`;
  // The denominator is written out here as well as in the expansion, because the
  // expansion is the field that truncates: "34%, Tervin 8%…" at a narrow window would
  // have dropped the "of 34%", which is the part that makes the share a claim rather
  // than a number.
  const counted = `${share?.processes} ${share?.processes === 1 ? "process" : "processes"}`;
  const attributed =
    share && mine
      ? kind === "cpu"
        ? `${mine} of that ${machine} is the ${counted} Tervin started: this window's panes and whatever is running in them. Tervin's own window is not among them.`
        : `${mine} of that ${machine} is the resident memory of the ${counted} Tervin started. Resident memory counts a page in every process that has it mapped, so what those processes share is counted more than once.`
      : "Nothing Tervin started is running, so none of this figure is Tervin's.";

  return (
    <span
      className="truncate"
      data-testid={testId}
      // **At rest this figure does not shrink, and that is the honesty rule pointed at a
      // measurement.** Every slot in this band is `.truncate`, which is right for a path
      // or a mode name — an ellipsis through prose still reads as prose. A measurement
      // ellipsed is not a shortened measurement, it is a different number: photographed at
      // 1440 with both side columns open, these two read `CPU 5…` and `RAM 7…`, which
      // could be five per cent or fifty and gives the reader no way to tell. `CPU 34%` is
      // seven characters and the band can always afford them; the prose beside it shrinks
      // first, which is what `flex: none` here arranges.
      //
      // Expanded it takes the shrink like everything else, because then it *is* prose —
      // "34%, Tervin at least 8% of 34%" — and `.truncate` stays on the element so the
      // band's rule still holds over it. The whole claim is in the title either way.
      style={expanded ? undefined : { flex: "none" }}
      // The whole claim, always, whether or not the figure is expanded: the expansion is
      // a pointer gesture and this line is read by people and by screen readers who are
      // making no gesture at all.
      title={[measures, attributed, share?.floor].filter(Boolean).join("\n")}
    >
      {expanded ? words : `${label} ${machine}`}
    </span>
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
