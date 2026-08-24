/**
 * Saving and restoring the workspace across a restart.
 *
 * Closing a terminal and losing the arrangement you built — four panes, each in the
 * right directory, one on a remote host — is a real cost, and it is the reason people
 * keep tmux running under a terminal that cannot do this.
 *
 * ## What is restored, and what cannot be
 *
 * The *shape* always survives: tabs, the split tree, each pane's directory, and the
 * visible history. Whether the *processes* do is a question about who owned them. A
 * window that owns its own pseudo-terminals loses them when it exits, and every restored
 * pane starts a fresh shell in its old directory, below its old output, with a line
 * saying so. A window whose panes were in a daemon can ask for them back, and the ones
 * it gets back are running.
 *
 * Which is why nothing here generalises. `backendId` below is a *question* a snapshot
 * carries, never an answer; the answer comes from a supervisor at the next launch, one
 * pane at a time, and the line each pane draws follows from what it was told. A restore
 * where two panes came back live and two did not is four separate facts, and saying one
 * thing about all of them would be wrong for half the screen. See `restoreClaim` for the
 * one sentence Settings is allowed to say in advance, and `TerminalPane`'s
 * `replayedBanner` and `reattachedBanner` for what a pane says once it knows.
 *
 * ## Why the logic here is pure
 *
 * Everything in this file is a plain function over plain values, so the awkward cases —
 * a truncated file, a layout referring to panes that are not in the snapshot, a tab with
 * no panes left — are tested directly rather than by driving a renderer. A saved session
 * is read from disk on every launch, which makes it exactly the kind of input that has to
 * survive being wrong.
 */

import { deserialise, listPanes, serialise, type PaneNode } from "./panes";

/** The current snapshot format. Bumped when a change would misread an old file. */
export const SESSION_VERSION = 1;

/** The workspace id the snapshot is stored under. */
export const SESSION_ID = "last-session";

/**
 * Who owns the pseudo-terminals behind this window's panes, as far as this copy cares.
 *
 * `null` is "nobody has said yet" — the environment is fetched after the first paint —
 * and it reads as the window, deliberately. Every unknown resolves to the weaker claim,
 * because the cost of the two mistakes is not symmetric: promising a build will survive
 * a quit and losing it is a different order of wrong from failing to mention that it
 * might.
 */
export type PaneOwner = "daemon" | "window";

/**
 * What Settings may say about reopening the last session, before one is reopened.
 *
 * This is the only sentence in the product that describes a restore *in advance*, and
 * 09-daemon.md is explicit about what it may claim: the banner is not to be strengthened
 * until stage 2 is observed working, and a mixed restore must distinguish its panes. So
 * the daemon wording states the shape of the answer — some panes live, some replayed —
 * and never a count, because how many of each there will be is not knowable now and is
 * not one fact about the window when it happens.
 *
 * The window wording is unchanged from before any of this existed, word for word. A
 * window that owns its pseudo-terminals loses them when it exits; that was true when it
 * was the only case and it is exactly as true now, and rewording it would suggest
 * something had changed for a user who has no daemon.
 */
export function restoreClaim(owner: PaneOwner | null): string {
  const shape =
    "Tabs, splits, each pane's directory and its recent output come back on launch.";
  const storage =
    "Recent output is held in the same local database as Blocks, ages out on the same " +
    "retention window, and is deleted as soon as this is switched off.";
  const processes =
    owner === "daemon"
      ? "A pane whose session the daemon still holds comes back running, under a line " +
        "saying the session above it is live; a pane it cannot hand back starts a fresh " +
        "shell below its old output, under the line saying nothing above is running. " +
        "Each pane says which of the two it is."
      : "The processes do not — they exited with the app — so each pane starts a fresh " +
        "shell below its old output, and says so.";
  return `${shape} ${processes} ${storage}`;
}

/** One pane, as saved. Only what a fresh pane needs to be started the same way. */
export interface SavedPane {
  id: string;
  title: string;
  cwd: string;
  /** Set for SSH, tmux, serial and agent panes; absent for a plain shell. */
  program?: string;
  args?: string[];
  /**
   * The environment the pane was opened with, from a terminal profile.
   *
   * Saved because it is part of what the pane *is*: a pane opened with `EDITOR=nvim`
   * that came back without it would be a different terminal wearing the same name, and
   * the difference would only show up the next time something opened an editor.
   */
  env?: [string, string][];
  /**
   * The terminal profile this pane was opened from, if any.
   *
   * What it *runs* is restored from the fields above rather than resolved from this,
   * so a pane still comes back after its profile is deleted. What the profile decides
   * again is how the pane is *drawn* — see the restore callback in `App.tsx`. That
   * split is deliberate: the command is the arrangement being restored, while the
   * appearance follows the current configuration in every other case too, including a
   * theme changed while panes are open.
   */
  profileId?: string;
  /**
   * A command line stored *with* the pane, rather than one the pane ran.
   *
   * Written only by a launch configuration — see `lib/layouts.ts`, which is this
   * structure plus intent — and never by `buildSnapshot`, because `SnapshotSource`
   * has no such field to take it from. The field lives here rather than in a parallel
   * type so that one parser validates one shape: a launch configuration is read back
   * by `parseSnapshot` exactly as a saved session is, and a second reader would be a
   * second chance to disagree about what a pane is.
   *
   * The two readers differ, and that is the point. Session restore ignores it: the
   * command was already run before the quit, and typing it again on every launch would
   * be the restore inventing work. A launch is the case where it is the whole point.
   * Either way it is *typed* at the prompt and never submitted — see `TerminalPane`.
   */
  command?: string;
  /** True when the pane reaches beyond this machine. */
  remote?: boolean;
  /**
   * The supervisor's own id for the session this pane was running.
   *
   * `id` above is the workspace's name for a pane — a rectangle on screen — and it is
   * regenerated on every launch. This is the other one: the id the process that owns
   * the pseudo-terminal knows it by, minted in `pty_spawn`. When that process is a
   * daemon it outlives Tervin, and asking for this id back is the whole of a reattach.
   *
   * Saved even when panes are owned by the window, where it names a process that is
   * certainly dead. That is not a claim that it is alive — nothing here claims
   * anything. The claim is made by `pty_attach`, which either finds the pane or says
   * why it did not, and a key with no lock costs one refusal at startup.
   *
   * `SESSION_VERSION` deliberately does not move for this, on the same reading
   * `titlePinned` was added under: a file written before this field existed has no id
   * to attach to, and treating its absence as "there is nothing running here" is
   * exactly right rather than a guess. Bumping would refuse today's file on a build
   * rolled back tomorrow, which costs a layout to protect against a misreading that
   * cannot happen.
   */
  backendId?: string;
}

export interface SavedTab {
  title: string;
  /**
   * True when the title was typed rather than taken from the program in the pane.
   *
   * Optional, and written only when set. A snapshot from before tabs could be renamed
   * has no such field, and reading its absence as "not pinned" is the correct reading
   * of a file that never recorded a pin — which is why `SESSION_VERSION` does not move
   * for this. The alternative, refusing to restore the layout at all, would lose four
   * panes over a boolean.
   */
  titlePinned?: boolean;
  /** The split tree, as `panes.serialise` writes it. */
  tree: string;
  activePaneId: string | null;
}

/**
 * A Thread that was still going when the window closed.
 *
 * Deliberately not enough to resume one, because a Thread cannot be resumed. It holds a
 * live agent process that is a child of the window, so a window that goes takes it with
 * it — the daemon covers pseudo-terminals and does not cover this, which `docs/HANDOFF.md`
 * records as a trap in so many words. That was established before any of this was
 * written, because spec 37.4 asks for it to be: *"establish first whether they can
 * resume"*.
 *
 * What it is enough for is to say that the Thread existed and did not finish. Losing it
 * silently is the finding — unfinished Threads were simply gone after a restart — and it
 * is the same failure `pane://supervisor-lost` already avoids for panes: a window that
 * cannot reach something says so rather than drawing a screen with nothing on it.
 *
 * No events. A transcript is on disk under the runtime's own session and the Deck's job
 * here is the row, not the replay; carrying a turn's worth of timeline into every save
 * would make the snapshot grow without bound for a record nothing reads back.
 */
export interface SavedThread {
  id: string;
  title: string;
  /** Which runtime it was, so the row can say what was interrupted. */
  runtimeId: string;
  profileId: string;
  /** Where it was working, which is the one fact that decides whether to start again. */
  cwd: string;
  /** What it was doing when the window went. Recorded verbatim, never re-derived. */
  state: string;
}

export interface SessionSnapshot {
  version: number;
  savedAt: string;
  tabs: SavedTab[];
  panes: SavedPane[];
  activeTabIndex: number;
  /**
   * Threads that were mid-flight, if any.
   *
   * Optional, and `SESSION_VERSION` does not move for it — the same reading `titlePinned`
   * and `backendId` were added under. A file written before this field existed recorded
   * no interrupted Threads, and reading its absence as "none were interrupted" is the
   * correct reading of a file that never knew about them rather than a guess.
   */
  threads?: SavedThread[];
}

/**
 * The states that mean a Thread had not finished when the window closed.
 *
 * The complement of the terminal pair, written as the complement on purpose: a state
 * added to the vocabulary is unfinished until somebody says otherwise, which is the safe
 * direction. Getting it wrong the other way loses the row this exists to keep.
 */
const UNFINISHED_THREAD_STATES = new Set([
  "starting",
  "understanding",
  "planning",
  "reading",
  "editing",
  "running",
  "testing",
  "reviewing",
  "summarising",
  "awaiting_input",
  "waiting_for_permission",
  "review_required",
  "idle",
]);

/** The subset of workspace state a snapshot is built from. */
export interface SnapshotSource {
  tabs: Array<{
    id: string;
    title: string;
    titlePinned: boolean;
    root: PaneNode | null;
    activePaneId: string | null;
  }>;
  activeTabId: string | null;
  /**
   * Every Thread the workspace knows about. `buildSnapshot` keeps only the unfinished
   * ones; deciding which those are is its job and not the caller's, so a second call
   * site cannot record a different set.
   */
  threads?: Record<
    string,
    {
      id: string;
      title: string;
      runtimeId: string;
      profileId: string;
      state: string;
      cwd?: string;
    }
  >;
  panes: Record<
    string,
    {
      id: string;
      title: string;
      cwd: string;
      program?: string;
      args?: string[];
      env?: [string, string][];
      profileId?: string;
      remote?: boolean;
      backendId?: string;
      threadId: string | null;
      /** Present on a tmux control-mode pane, which a snapshot never keeps. */
      tmuxCc?: { connectionId: string };
    }
  >;
}

/**
 * Build a snapshot of the current workspace.
 *
 * `savedAt` is passed in rather than read from the clock, so a test can assert the whole
 * value without freezing time.
 */
export function buildSnapshot(state: SnapshotSource, savedAt: string): SessionSnapshot {
  const tabs: SavedTab[] = [];
  const kept = new Set<string>();

  for (const tab of state.tabs) {
    if (!tab.root) continue;
    const ids = listPanes(tab.root).filter((id) => {
      const pane = state.panes[id];
      // A pane hosting an agent Tervin launched is not restorable: the session is
      // gone, and reopening it as a bare shell would be a different thing wearing its
      // title. Those Threads are on disk and reachable from History instead. A tmux
      // control-mode pane is excluded for the same shape of reason — its connection
      // dies with this process while the session lives on under tmux, so the honest
      // restore is the Connections row it can be attached from, not a local shell
      // wearing its title.
      return pane && !pane.threadId && !pane.tmuxCc;
    });
    if (ids.length === 0) continue;

    // The tree is filtered to the panes being kept, so a layout can never refer to a
    // pane the snapshot does not carry.
    const pruned = deserialise(serialise(tab.root), (id) => (ids.includes(id) ? id : null));
    if (!pruned) continue;

    ids.forEach((id) => kept.add(id));
    tabs.push({
      title: tab.title,
      // Written only when true, for the same reason `program` and `remote` are: a
      // snapshot of tabs nobody has renamed stays small and readable.
      ...(tab.titlePinned ? { titlePinned: true } : {}),
      tree: serialise(pruned),
      activePaneId:
        tab.activePaneId && ids.includes(tab.activePaneId) ? tab.activePaneId : (ids[0] ?? null),
    });
  }

  const activeTabIndex = Math.max(
    0,
    state.tabs.filter((t) => t.root).findIndex((t) => t.id === state.activeTabId),
  );

  // The Threads that will not be there when the window comes back.
  //
  // Only the unfinished ones: a Thread that completed or failed said so before the quit
  // and is not interrupted by it, and recording those would put a row on the Deck for
  // every agent the session ever ran. Which states count is `UNFINISHED_THREAD_STATES`,
  // beside the vocabulary it partitions rather than as a list of strings here.
  const threads = Object.values(state.threads ?? {})
    .filter((t) => UNFINISHED_THREAD_STATES.has(t.state))
    .map((t) => ({
      id: t.id,
      title: t.title,
      runtimeId: t.runtimeId,
      profileId: t.profileId,
      cwd: t.cwd ?? "",
      state: t.state,
    }));

  return {
    version: SESSION_VERSION,
    savedAt,
    tabs,
    ...(threads.length > 0 ? { threads } : {}),
    panes: [...kept].flatMap((id) => {
      const pane = state.panes[id];
      // Only ids that came from `kept` reach here, so this cannot be missing — but the
      // index signature says it can, and asserting would be a lie rather than a check.
      if (!pane) return [];
      const saved: SavedPane = { id, title: pane.title, cwd: pane.cwd };
      // Written only when set, so a snapshot of plain shells stays small and readable.
      if (pane.program) saved.program = pane.program;
      if (pane.args?.length) saved.args = pane.args;
      if (pane.env?.length) saved.env = pane.env;
      if (pane.profileId) saved.profileId = pane.profileId;
      if (pane.remote) saved.remote = true;
      if (pane.backendId) saved.backendId = pane.backendId;
      return [saved];
    }),
    // Clamped: the index is into the *kept* tabs, and a tab may have been dropped.
    activeTabIndex: Math.min(activeTabIndex, Math.max(0, tabs.length - 1)),
  };
}

/**
 * Read a snapshot back, returning null for anything unusable.
 *
 * Deliberately forgiving field by field rather than all-or-nothing: a snapshot missing a
 * title should still restore the layout, because losing four panes over one bad string
 * is a worse outcome than a pane called "Shell".
 */
export function parseSnapshot(json: string | null | undefined): SessionSnapshot | null {
  if (!json) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  // A future version may mean anything. Refusing to guess is better than restoring a
  // layout that was described differently.
  if (typeof obj.version !== "number" || obj.version > SESSION_VERSION) return null;

  const panes: SavedPane[] = [];
  if (Array.isArray(obj.panes)) {
    for (const entry of obj.panes) {
      if (!entry || typeof entry !== "object") continue;
      const p = entry as Record<string, unknown>;
      if (typeof p.id !== "string" || !p.id) continue;
      panes.push({
        id: p.id,
        title: typeof p.title === "string" && p.title ? p.title : "Shell",
        cwd: typeof p.cwd === "string" ? p.cwd : "",
        ...(typeof p.program === "string" && p.program ? { program: p.program } : {}),
        ...(Array.isArray(p.args) ? { args: p.args.filter((a) => typeof a === "string") } : {}),
        // Pair by pair, not cast. This file is read from disk on every launch and the
        // pairs go straight onto a child process's environment, so a half-formed entry
        // must be dropped here rather than reaching `pty_spawn` as `undefined`.
        ...(Array.isArray(p.env)
          ? {
              env: p.env.filter(
                (e): e is [string, string] =>
                  Array.isArray(e) &&
                  e.length === 2 &&
                  typeof e[0] === "string" &&
                  typeof e[1] === "string",
              ),
            }
          : {}),
        ...(typeof p.profileId === "string" && p.profileId ? { profileId: p.profileId } : {}),
        // A stored command line, which only a launch configuration writes. Kept as a
        // string and nothing else: it is typed at a prompt for a person to read and
        // press Return on, so anything that is not text has no meaning here.
        ...(typeof p.command === "string" && p.command ? { command: p.command } : {}),
        ...(p.remote === true ? { remote: true } : {}),
        // A string and nothing else. It is handed straight back to `pty_attach`,
        // which asks a supervisor about it — so a value that is not text has no
        // meaning here and dropping it costs a replay rather than a session.
        ...(typeof p.backendId === "string" && p.backendId ? { backendId: p.backendId } : {}),
      });
    }
  }

  const tabs: SavedTab[] = [];
  if (Array.isArray(obj.tabs)) {
    for (const entry of obj.tabs) {
      if (!entry || typeof entry !== "object") continue;
      const t = entry as Record<string, unknown>;
      if (typeof t.tree !== "string") continue;
      tabs.push({
        title: typeof t.title === "string" && t.title ? t.title : "Shell",
        // `=== true` rather than a truthiness test: this file is read from disk on
        // every launch and is exactly the kind of input that arrives wrong. Anything
        // that is not the boolean the writer wrote means no pin was recorded, and a
        // tab that follows its pane is the recoverable end of that.
        ...(t.titlePinned === true ? { titlePinned: true } : {}),
        tree: t.tree,
        activePaneId: typeof t.activePaneId === "string" ? t.activePaneId : null,
      });
    }
  }

  if (tabs.length === 0 || panes.length === 0) return null;

  return {
    version: obj.version,
    savedAt: typeof obj.savedAt === "string" ? obj.savedAt : "",
    tabs,
    panes,
    ...(Array.isArray(obj.threads)
      ? {
          // Field by field, like the environment pairs above and for the same reason:
          // this comes off disk and reaches the Deck, so a half-formed entry is dropped
          // here rather than drawn as a row with `undefined` in it. An id and a title
          // are the two a row cannot be written without; everything else has a floor.
          threads: (obj.threads as unknown[]).flatMap((entry) => {
            if (!entry || typeof entry !== "object") return [];
            const t = entry as Record<string, unknown>;
            if (typeof t.id !== "string" || !t.id) return [];
            return [
              {
                id: t.id,
                title: typeof t.title === "string" && t.title ? t.title : "Thread",
                runtimeId: typeof t.runtimeId === "string" ? t.runtimeId : "",
                profileId: typeof t.profileId === "string" ? t.profileId : "",
                cwd: typeof t.cwd === "string" ? t.cwd : "",
                state: typeof t.state === "string" && t.state ? t.state : "idle",
              },
            ];
          }),
        }
      : {}),
    activeTabIndex:
      typeof obj.activeTabIndex === "number" && obj.activeTabIndex >= 0
        ? Math.min(obj.activeTabIndex, tabs.length - 1)
        : 0,
  };
}

/** A pane to create while restoring, carrying the saved id it stands in for. */
export interface RestoredPane extends SavedPane {
  /** The new id. */
  newId: string;
  /** The saved id, used to fetch that pane's stored output. */
  restoreKey: string;
}

export interface RestoredTab {
  title: string;
  titlePinned: boolean;
  root: PaneNode;
  activePaneId: string | null;
  paneIds: string[];
}

export interface RestorePlan {
  tabs: RestoredTab[];
  panes: RestoredPane[];
  activeTabIndex: number;
}

/**
 * Turn a snapshot into the tabs and panes to create.
 *
 * `freshId` supplies a new pane id per saved pane, because the old ones belong to
 * processes that no longer exist. Tabs whose panes have all been dropped are left out
 * rather than restored empty — an empty tab is a puzzle, not a restored session.
 */
export function planRestore(
  snapshot: SessionSnapshot,
  freshId: (savedPane: SavedPane) => string,
): RestorePlan {
  const bySavedId = new Map(snapshot.panes.map((p) => [p.id, p]));
  const created = new Map<string, RestoredPane>();

  const tabs: RestoredTab[] = [];
  for (const tab of snapshot.tabs) {
    const idsInTab: string[] = [];
    const root = deserialise(tab.tree, (savedId) => {
      const saved = bySavedId.get(savedId);
      // A leaf with no matching pane entry cannot be started, so it is dropped and the
      // tree collapses around it — which `deserialise` already handles.
      if (!saved) return null;
      // One new pane per saved pane, even if a malformed tree names it twice.
      let pane = created.get(savedId);
      if (!pane) {
        pane = { ...saved, newId: freshId(saved), restoreKey: savedId };
        created.set(savedId, pane);
      } else if (idsInTab.includes(pane.newId)) {
        return null;
      }
      idsInTab.push(pane.newId);
      return pane.newId;
    });
    if (!root || idsInTab.length === 0) continue;

    const activeSaved = tab.activePaneId ? created.get(tab.activePaneId) : undefined;
    tabs.push({
      title: tab.title,
      titlePinned: tab.titlePinned === true,
      root,
      activePaneId:
        activeSaved && idsInTab.includes(activeSaved.newId)
          ? activeSaved.newId
          : (idsInTab[0] ?? null),
      paneIds: idsInTab,
    });
  }

  // Only the panes that ended up in a tab. A pane entry no tree references would
  // otherwise be created and never shown.
  const used = new Set(tabs.flatMap((t) => t.paneIds));
  const panes = [...created.values()].filter((p) => used.has(p.newId));

  return {
    tabs,
    panes,
    activeTabIndex: Math.min(Math.max(0, snapshot.activeTabIndex), Math.max(0, tabs.length - 1)),
  };
}
