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
 * `replayedBanner` and `reattachedNotice` for what a pane says once it knows.
 *
 * ## Why the logic here is pure
 *
 * Everything in this file is a plain function over plain values, so the awkward cases —
 * a truncated file, a layout referring to panes that are not in the snapshot, a tab with
 * no panes left — are tested directly rather than by driving a renderer. A saved session
 * is read from disk on every launch, which makes it exactly the kind of input that has to
 * survive being wrong.
 */

import { shellQuote } from "./filedrop";
import { deserialise, listPanes, serialise, type PaneNode } from "./panes";
import { placeFrom, savedPlaces, savedSpaces, spacesFrom, type Aside, type Space } from "./spaces";
import type { Tab } from "./store";
import { t } from "./strings";

/** The current snapshot format. Bumped when a change would misread an old file. */
export const SESSION_VERSION = 1;

/**
 * The colours a tab can be given, named for the ANSI colour each is drawn in (#572).
 *
 * Names rather than values, so a tab's colour follows the terminal palette and both themes
 * instead of being a hex the theme file does not hold. Magenta is left out because the
 * attention colour is a magenta, and a tab that looks like it is waiting on you is not one.
 */
export const TAB_COLOURS = ["red", "yellow", "green", "cyan", "blue"] as const;
export type TabColour = (typeof TAB_COLOURS)[number];

/** A tab colour read from disk, or undefined for anything that is not one. */
function tabColourFrom(value: unknown): TabColour | undefined {
  return TAB_COLOURS.find((c) => c === value);
}

/** The workspace id the snapshot is stored under. */
export const SESSION_ID = "last-session";

/**
 * The workspace id one window's snapshot is stored under (#330): `main` keeps
 * {@link SESSION_ID}, so a session saved before there were windows is still restored, and
 * each later window has its own. `window::session_id` in the host spells the same rule.
 */
export function sessionIdFor(label: string): string {
  return label === "main" ? SESSION_ID : `${SESSION_ID}@${label}`;
}

/** Whether a workspace row is a later window's saved session. */
export function isWindowSessionId(id: string): boolean {
  return id.startsWith(`${SESSION_ID}@`);
}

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
    t("session.tabsSplitsEachPanesDirectory");
  const storage =
    t("session.recentOutputIsSavedUnencrypted");
  const processes =
    owner === "daemon"
      ? t("session.aPaneWhoseSessionThe")
      : t("session.theProcessesDoNotThey");
  return `${shape} ${processes} ${storage}`;
}

/** A pane that shows a file, by its path: the text is the file's, and is never kept here. */
export interface FileContent {
  kind: "file";
  path: string;
}

/**
 * A pane that shows an agent's conversation, by its Thread's id: what was said is the Thread's, and
 * is never kept here. Not `Pane.threadId`, which names the agent running in a pane's own terminal.
 */
export interface ThreadContent {
  kind: "thread";
  threadId: string;
}

/**
 * A pane that shows a browser page, in a process of its own. `internet` is which of the two kinds of
 * preview it is, for good: one that reached both would be a page's way to a dev server. `address` is
 * as it was typed, or null for an internet page that came back, whose address is not kept.
 */
export interface PageContent {
  kind: "page";
  address: string | null;
  internet: boolean;
}

/** What a pane shows where that is not a terminal, told apart by `kind` (#1029). */
export type PaneContent = FileContent | ThreadContent | PageContent;

/**
 * An address on this machine without what can hold a sign-in token: its query, its fragment and a
 * user name. What is written down, and what an agent is told, is made of this. Null for any other
 * address, which a local preview refuses and which is then written nowhere either.
 *
 * Read as `address` in `preview.rs` reads it and taken apart by the same rules, not by a pattern: a
 * browser takes `http:///me@localhost` for a user name too.
 */
export function plainAddress(address: string): string | null {
  const typed = address.trim();
  const spelled = /^\d+$/.test(typed) ? `localhost:${typed}` : typed;
  try {
    const url = new URL(spelled.includes("://") ? spelled : `http://${spelled}`);
    if (!/^https?:$/.test(url.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return null;
    return `${url.protocol === "https:" ? "https://" : ""}${url.host}${url.pathname === "/" ? "" : url.pathname}`;
  } catch {
    return null;
  }
}

/**
 * `content` as it is written down. Where the person went on the internet is not: an agent can read
 * what is written, and none is told (#940).
 */
const keptContent = (content: PaneContent): PaneContent =>
  content.kind !== "page"
    ? content
    : { ...content, address: content.internet || content.address === null ? null : plainAddress(content.address) };

/** The file this shows, or undefined for a conversation and for a terminal. */
export const fileOf = (content: PaneContent | undefined): string | undefined =>
  content?.kind === "file" ? content.path : undefined;

/** The Thread whose conversation this shows, or undefined for a file and for a terminal. */
export const conversationOf = (content: PaneContent | undefined): string | undefined =>
  content?.kind === "thread" ? content.threadId : undefined;

/**
 * `content` as read from disk. A kind this build does not know is a pane with a terminal, which is
 * also how a build from before there were kinds reads the field, so `SESSION_VERSION` stays where
 * it is.
 */
function contentFrom(raw: unknown): { content?: PaneContent } {
  if (!raw || typeof raw !== "object") return {};
  const { kind, path, threadId, address, internet } = raw as Record<string, unknown>;
  if (kind === "file" && typeof path === "string" && path.startsWith("/")) return { content: { kind, path } };
  if (kind === "thread" && typeof threadId === "string" && threadId) return { content: { kind, threadId } };
  if (kind === "page" && typeof internet === "boolean")
    return { content: { kind, internet, address: !internet && typeof address === "string" ? plainAddress(address) : null } };
  return {};
}

/** One pane, as saved. Only what a fresh pane needs to be started the same way. */
export interface SavedPane {
  id: string;
  /** Absent for a terminal. */
  content?: PaneContent;
  title: string;
  /**
   * A name somebody typed for this pane, when they have.
   *
   * Optional, and written only when set. A snapshot from before panes could be renamed
   * has no such field, and reading its absence as "no name was typed" is the correct
   * reading of a file that never recorded one — which is why `SESSION_VERSION` does not
   * move for this, on exactly the reading `titlePinned` and `backendId` were added
   * under. Refusing an older file would lose four panes over a string.
   *
   * Saved where `Pane.oscTitle` is deliberately not: that belongs to a process which
   * will not exist after a restart, and this belongs to the person, who will.
   */
  name?: string;
  cwd: string;
  /** Set for SSH, tmux and agent panes; absent for a plain shell. */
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
  /** The set of variables it was opened with, by id: no value, and so no secret, is saved. */
  variableSet?: string;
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
  /**
   * The agent session that was seen in this pane, when one was (spec 055, US6).
   *
   * Not the agent: the pane comes back as what it was opened as, and its new shell is not
   * bound to the old Thread. This is only what the restored pane can say about what ran
   * there before, and the id that continues it. Both strings arrived in an OSC payload
   * from a program in the pane and are written into a terminal again on restore, so each
   * is kept only while it is a short token (see `agentToken`), here and in `parseSnapshot`.
   *
   * Optional and written only when set, under the reading `backendId` was added under, so
   * `SESSION_VERSION` does not move.
   */
  agentSession?: AgentSession;
  /**
   * The program this pane was opened with, where no restore runs it: an agent was seen in the
   * pane, or the program can start one (#434).
   *
   * Apart from `program` so that nothing which starts a pane reads it. It runs only when a
   * person types it at the prompt or presses Reconnect on a pane that reached another host.
   */
  heldCommand?: HeldCommand;
}

/** A command a restore kept and did not run. */
export interface HeldCommand {
  program: string;
  args: string[];
  /** Held only because the host could not say which programs are agents, so asked again (#489). */
  unasked?: true;
}

/** Whether a program is `ssh` or `mosh`, the two Tervin opens another machine with. */
export function reachesHost(program: unknown): boolean {
  return typeof program === "string" && /(^|\/)(ssh|mosh)$/.test(program);
}

/** An agent session seen in a pane: which agent, and the id its own resume command takes. */
export interface AgentSession {
  runtimeId: string;
  sessionId: string;
  /**
   * The host saw Codex itself have exactly this session open (#1006). A Codex session known in
   * any other way is named and not offered, because `/new` may have left it.
   */
  open?: true;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** What continues `agent` in a shell on this machine, or null where no command was seen to. */
export function resumeCommand(agent: AgentSession): string | null {
  if (agent.runtimeId === "claude-code") return `claude --resume ${agent.sessionId}`;
  if (agent.runtimeId === "codex" && agent.open && UUID.test(agent.sessionId)) return `codex resume ${agent.sessionId}`;
  return null;
}

/**
 * A runtime id or a session id that is safe to keep and to write into a terminal again.
 *
 * A Claude Code or Codex session id is a UUID, and every runtime id Tervin names is a
 * lowercase slug, so this refuses nothing real. It refuses an escape sequence, a space, a
 * shell metacharacter and anything long, which is what an OSC payload can carry. A leading
 * hyphen too: `claude --resume --some-flag` would hand the CLI a flag the payload chose.
 */
function agentToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._][A-Za-z0-9._-]{0,127}$/.test(value);
}

function agentSessionOf(runtimeId: unknown, sessionId: unknown): AgentSession | null {
  return agentToken(runtimeId) && agentToken(sessionId) ? { runtimeId, sessionId } : null;
}

/** A docked or floating tab's place as saved: `over` names the `id` of another saved tab (#930). */
export type SavedAside = Aside;
export type SavedSpace = Space;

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
  /**
   * The pane filling the tab when it was saved (spec 051, Q8's default: a zoom is part of
   * an arrangement). Optional and written only when set, under the reading `titlePinned`
   * was added under: a file from before has no zoom, which is what its absence says.
   */
  zoomedPaneId?: string;
  /** The colour someone gave the tab (#572). Optional and written only when set. */
  colour?: TabColour;
  /** The group the tab is in, and whether that group is collapsed (#572). Written only when set. */
  group?: string;
  groupCollapsed?: true;
  /** The tab was pinned to the front of the strip (#975). Written only when set. */
  pinned?: true;
  /** The space it is in, and where it stands outside the strip (#930). Written only when set. */
  space?: string;
  aside?: SavedAside;
  /** Its own id, written only where something floats over it. */
  id?: string;
  /** The tab last in front in its space. Not `front`, which is a layout's and about a window. */
  spaceFront?: true;
  /** macOS gets no notice from the tab (#1011). Written only when set. */
  muted?: true;
  /**
   * Which window of a layout the tab opens in (#982): absent for the one it is opened from. Only a
   * layout has it; a session is one window's. An older Tervin opens every tab in one window.
   */
  window?: number;
  /** The tab in front in a window of its own; `activeTabIndex` says it for the first one. */
  front?: true;
}

/** The most windows one layout opens: each is a webview, and nobody arranges more by hand. */
export const MAX_LAYOUT_WINDOWS = 8;

/** `window` as read from disk: 0, the window the layout is opened from, for anything unusable. */
export function windowOf(value: unknown): number {
  return Number.isInteger(value) && (value as number) > 0 && (value as number) < MAX_LAYOUT_WINDOWS
    ? (value as number)
    : 0;
}

export interface SessionSnapshot {
  version: number;
  savedAt: string;
  tabs: SavedTab[];
  panes: SavedPane[];
  activeTabIndex: number;
  /** The spaces its tabs are in, in order (#930). Absent where there are none. */
  spaces?: SavedSpace[];
}

/** The subset of workspace state a snapshot is built from. */
export interface SnapshotSource {
  tabs: Array<{
    id: string;
    title: string;
    titlePinned: boolean;
    root: PaneNode | null;
    activePaneId: string | null;
    zoomedPaneId?: string | null;
    colour?: TabColour;
    group?: string;
    groupCollapsed?: boolean;
    pinned?: boolean;
    muted?: boolean;
    /** Present on a tab drawn from a tmux window, whose name it has unless one was typed. */
    tmuxCc?: { connectionId: string; window: string };
    space?: string;
    aside?: Aside;
  }>;
  spaces?: Space[];
  fronts?: Record<string, string>;
  activeTabId: string | null;
  panes: Record<
    string,
    {
      id: string;
      title: string;
      content?: PaneContent;
      name?: string;
      cwd: string;
      program?: string;
      args?: string[];
      env?: [string, string][];
      variableSet?: string;
      profileId?: string;
      remote?: boolean;
      backendId?: string;
      attachId?: string;
      threadId: string | null;
      codexSession?: string;
      heldCommand?: HeldCommand;
      launchCwd?: string;
      /** Present on a tmux control-mode pane, which a snapshot never keeps. */
      tmuxCc?: { connectionId: string };
    }
  >;
  /** The Threads a pane's `threadId` can name, for the session id an agent reported. */
  threads?: Record<string, { runtimeId: string; resumeId?: string | null }>;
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
  const keptTabs: Tab[] = [];
  let activeTabIndex = 0;

  for (const tab of state.tabs) {
    // Its place among the tabs kept so far. Where it is left out itself, the next one's.
    if (tab.id === state.activeTabId) activeTabIndex = tabs.length;
    if (!tab.root) continue;
    const ids = listPanes(tab.root).filter((id) => {
      const pane = state.panes[id];
      // A tmux control-mode pane is left out: its connection dies with this process
      // while the session lives on under tmux, so the honest restore is the Connections
      // row it can be attached from, not a local shell wearing its title.
      //
      // A pane an agent was seen in is kept (spec 055, G2). `threadId` is written only
      // when an agent somebody started themselves is observed in the pane, and is never
      // cleared, so leaving such panes out lost every pane `claude` had ever run in. The
      // pane was a shell or a program and comes back as one; `agentSession` below is what
      // it can say about the session.
      return pane && !pane.tmuxCc;
    });
    if (ids.length === 0) continue;

    // The tree is filtered to the panes being kept, so a layout can never refer to a
    // pane the snapshot does not carry.
    const pruned = deserialise(serialise(tab.root), (id) => (ids.includes(id) ? id : null));
    if (!pruned) continue;

    ids.forEach((id) => kept.add(id));
    keptTabs.push(tab as Tab);
    tabs.push({
      // A tmux window's name is another machine's text, or another program's, and is not kept.
      title: tab.tmuxCc && !tab.titlePinned ? state.panes[ids[0]!]!.title : tab.title,
      // Written only when true, for the same reason `program` and `remote` are: a
      // snapshot of tabs nobody has renamed stays small and readable.
      ...(tab.titlePinned ? { titlePinned: true } : {}),
      tree: serialise(pruned),
      ...(tab.colour ? { colour: tab.colour } : {}),
      ...(tab.group ? { group: tab.group } : {}),
      ...(tab.group && tab.groupCollapsed ? { groupCollapsed: true as const } : {}),
      ...(tab.pinned ? { pinned: true as const } : {}),
      ...(tab.muted ? { muted: true as const } : {}),
      activePaneId:
        tab.activePaneId && ids.includes(tab.activePaneId) ? tab.activePaneId : (ids[0] ?? null),
      // Only a pane the snapshot carries: a zoom on one that is not coming back is no zoom.
      ...(tab.zoomedPaneId && ids.includes(tab.zoomedPaneId)
        ? { zoomedPaneId: tab.zoomedPaneId }
        : {}),
    });
  }

  savedPlaces(state, keptTabs).forEach((place, at) => Object.assign(tabs[at]!, place));

  return {
    version: SESSION_VERSION,
    savedAt,
    ...savedSpaces(state, keptTabs),
    tabs,
    panes: [...kept].flatMap((id) => {
      const pane = state.panes[id];
      // Only ids that came from `kept` reach here, so this cannot be missing — but the
      // index signature says it can, and asserting would be a lie rather than a check.
      if (!pane) return [];
      // Where an `ssh` was started rather than where its far side last said it was (#531).
      const saved: SavedPane = { id, title: pane.title, cwd: pane.launchCwd ?? pane.cwd };
      // Written only when set, so a snapshot of plain shells stays small and readable.
      if (pane.name) saved.name = pane.name;
      // Nothing below is about a pane that never had a process.
      if (pane.content) return [{ ...saved, content: keptContent(pane.content) }];
      // A session never records the program of a pane an agent was seen in (T040, IPC round 3
      // I9): it can be `claude --resume <id> "<prompt>"`, and a restore would run it with no
      // press. Asked of `threadId` and not of `agentSession` below, which is absent when the
      // Thread was forgotten or its id refused, and the program is the same one. A source with
      // no Threads is a layout, which opens on a press.
      const agentSeen = Boolean((pane.threadId || pane.codexSession) && state.threads);
      if (pane.program && !agentSeen) saved.program = pane.program;
      if (pane.args?.length && !agentSeen) saved.args = pane.args;
      // Not in a layout, which has no restore to hold anything back from.
      if (state.threads && !saved.program) {
        const held = pane.program
          ? { program: pane.program, args: pane.args ?? [] }
          : pane.heldCommand;
        // An agent seen in the pane is an answer of its own.
        if (held) saved.heldCommand = agentSeen ? { program: held.program, args: held.args } : held;
      }
      if (pane.env?.length) saved.env = pane.env;
      if (pane.variableSet) saved.variableSet = pane.variableSet;
      if (pane.profileId) saved.profileId = pane.profileId;
      if (pane.remote) saved.remote = true;
      // A pane in a tab nobody has opened since the launch has not asked for its session yet.
      // Saving nothing would lose a shell that still runs (#992).
      const session = pane.backendId ?? pane.attachId;
      if (session) saved.backendId = session;
      const thread = pane.threadId ? state.threads?.[pane.threadId] : undefined;
      const agent = thread ? agentSessionOf(thread.runtimeId, thread.resumeId) : null;
      if (agent) saved.agentSession = agent;
      // Codex is in front now, whatever agent was seen in the pane before it.
      if (state.threads && pane.codexSession && UUID.test(pane.codexSession)) {
        saved.agentSession = { runtimeId: "codex", sessionId: pane.codexSession, open: true };
      }
      return [saved];
    }),
    // Clamped: the tab in front may be the last one and left out.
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
        ...contentFrom(p.content),
        title: typeof p.title === "string" && p.title ? p.title : "Shell",
        // A string and nothing else, and dropped when it is empty. It is drawn in the
        // well's header where an ordinal would be, so anything that is not text has no
        // meaning here and losing it costs a label rather than a pane.
        ...(typeof p.name === "string" && p.name.trim() ? { name: p.name } : {}),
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
        ...(typeof p.variableSet === "string" && p.variableSet ? { variableSet: p.variableSet } : {}),
        ...(typeof p.profileId === "string" && p.profileId ? { profileId: p.profileId } : {}),
        // A stored command line, which only a launch configuration writes. Kept as a
        // string and nothing else: it is typed at a prompt for a person to read and
        // press Return on, so anything that is not text has no meaning here.
        ...(typeof p.command === "string" && p.command ? { command: p.command } : {}),
        // A pane saved before a profile's `ssh` was marked says so by its program (#486).
        ...(p.remote === true || reachesHost(p.program) ? { remote: true } : {}),
        // A string and nothing else. It is handed straight back to `pty_attach`,
        // which asks a supervisor about it — so a value that is not text has no
        // meaning here and dropping it costs a replay rather than a session.
        ...(typeof p.backendId === "string" && p.backendId ? { backendId: p.backendId } : {}),
        ...agentSessionFrom(p.agentSession),
        ...heldCommandFrom(p.heldCommand),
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
        ...(tabColourFrom(t.colour) ? { colour: tabColourFrom(t.colour) } : {}),
        // A collapse with no group to belong to is dropped with it.
        ...(typeof t.group === "string" && t.group.trim()
          ? { group: t.group.trim(), ...(t.groupCollapsed === true ? { groupCollapsed: true as const } : {}) }
          : {}),
        ...(t.pinned === true ? { pinned: true as const } : {}),
        ...(t.muted === true ? { muted: true as const } : {}),
        ...(windowOf(t.window) ? { window: windowOf(t.window) } : {}),
        ...(t.front === true ? { front: true as const } : {}),
        activePaneId: typeof t.activePaneId === "string" ? t.activePaneId : null,
        ...(typeof t.zoomedPaneId === "string" && t.zoomedPaneId
          ? { zoomedPaneId: t.zoomedPaneId }
          : {}),
        ...placeFrom(t),
      });
    }
  }

  if (tabs.length === 0 || panes.length === 0) return null;

  return {
    version: obj.version,
    savedAt: typeof obj.savedAt === "string" ? obj.savedAt : "",
    ...spacesFrom(obj.spaces),
    tabs,
    panes,
    activeTabIndex:
      typeof obj.activeTabIndex === "number" && obj.activeTabIndex >= 0
        ? Math.min(obj.activeTabIndex, tabs.length - 1)
        : 0,
  };
}

/**
 * Whether a saved session is none: no row, a deleted one, or a window left with no tab. Apart from
 * what {@link parseSnapshot} answers null for, because one it cannot read is not to be written over.
 */
export function holdsNoTab(json: string | null | undefined): boolean {
  if (!json) return true;
  try {
    const { version, tabs } = JSON.parse(json) as Record<string, unknown>;
    return version === SESSION_VERSION && Array.isArray(tabs) && tabs.length === 0;
  } catch {
    return false;
  }
}

/** `agentSession` as read from disk: kept whole or not at all. */
function agentSessionFrom(raw: unknown): { agentSession?: AgentSession } {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const agent = agentSessionOf(r.runtimeId, r.sessionId);
  return agent ? { agentSession: r.open === true ? { ...agent, open: true } : agent } : {};
}

/** `heldCommand` as read from disk: kept only where it names a program. */
function heldCommandFrom(raw: unknown): { heldCommand?: HeldCommand } {
  if (!raw || typeof raw !== "object") return {};
  const { program, args } = raw as Record<string, unknown>;
  if (typeof program !== "string" || !program) return {};
  const words = Array.isArray(args) ? args.filter((a): a is string => typeof a === "string") : [];
  const unasked = (raw as Record<string, unknown>).unasked === true;
  return { heldCommand: { program, args: words, ...(unasked ? { unasked } : {}) } };
}

/** A pane to create while restoring, carrying the saved id it stands in for. */
export interface RestoredPane extends SavedPane {
  /** The new id. */
  newId: string;
  /** The saved id, used to fetch that pane's stored output. */
  restoreKey: string;
  /** Whether `heldCommand` can start an agent, and so is offered in place of being run. */
  offerHeld?: boolean;
}

export interface RestoredTab extends Pick<SavedTab, "space" | "aside" | "id" | "spaceFront"> {
  title: string;
  titlePinned: boolean;
  root: PaneNode;
  activePaneId: string | null;
  /** The new id of the pane that was zoomed, or null. */
  zoomedPaneId: string | null;
  colour?: TabColour;
  group?: string;
  groupCollapsed?: true;
  pinned?: true;
  muted?: true;
  paneIds: string[];
}

export interface RestorePlan {
  tabs: RestoredTab[];
  panes: RestoredPane[];
  activeTabIndex: number;
}

/** Options of `ssh` that take the next word as their value. */
const SSH_VALUE_OPTIONS = "BbcDEeFIiJLlmOoPpQRSWw";

/**
 * The words of an `ssh` command line that can name a program to run on the host: every `-o`
 * value, for `RemoteCommand`, and all that follows the destination. The destination and the
 * other options are names, so a host called `claude` is not the agent.
 */
function sshCommandWords(args: string[]): string[] {
  const words: string[] = [];
  let at = 0;
  for (; at < args.length; at++) {
    const arg = args[at]!;
    if (arg === "--") {
      at++;
      break;
    }
    if (!arg.startsWith("-")) break;
    const letters = [...arg.slice(1)];
    const taking = letters.findIndex((letter) => SSH_VALUE_OPTIONS.includes(letter));
    if (taking === -1) continue;
    const attached = letters.slice(taking + 1).join("");
    const value = attached || (args[++at] ?? "");
    if (letters[taking] === "o") words.push(value);
  }
  return [...words, ...args.slice(at + 1)];
}

/**
 * Whether running this command can start one of `agents`, the program names the host gave
 * (#434).
 *
 * Asked of every word and not only of the program, because `env`, `npx` and `sh -c` reach an
 * agent through their arguments. A match that was no agent costs a press; a miss runs one.
 *
 * shortcut: reads only the command's own words, so an agent behind a script, an alias, a
 * variable or `~/.ssh/config` is missed. Stop running any saved program if that is not enough.
 */
export function startsAgent({ program, args }: HeldCommand, agents: string[]): boolean {
  const names = agents.map((name) => name.toLowerCase());
  const file = (word: string) => word.slice(word.lastIndexOf("/") + 1).toLowerCase();
  if (names.includes(file(program))) return true;
  // Where `env` is named, also as `env -S` reads a word, where these escapes part it, and as it
  // reads one a shell has unescaped first (#484).
  const split = [program, ...args].some((word) => /env/i.test(word));
  const envRead = (word: string) => word.replace(/\\[_cfnrtv]/g, " ");
  const words = (file(program) === "ssh" ? sshCommandWords(args) : [program, ...args]).flatMap(
    (word) =>
      split && word.includes("\\")
        ? [word, envRead(word), envRead(word.replace(/\\([\s\S])/g, "$1"))]
        : [word],
  );
  return words.some((word) => {
    const plain = word.replace(/["'\\]/g, "").toLowerCase();
    const parts = plain.split(/[^a-z0-9._-]+/);
    return names.some(
      (name) =>
        file(word) === name ||
        parts.some(
          (part) =>
            part === name ||
            part.startsWith(`${name}-`) ||
            // An option with its value attached, as `env -Sclaude` has.
            (part.startsWith("-") && part.endsWith(name)),
        ) ||
        // A name the split above cuts apart, such as one holding a space.
        (/[^a-z0-9._-]/.test(name) && plain.includes(name)),
    );
  });
}

/**
 * A held command as one line a shell reads back as the same words, or null where it depends on
 * the shell.
 *
 * `env` goes first where the program itself has to be quoted: PowerShell and nushell take a
 * quoted word in that place for a string and print it.
 *
 * shortcut: null for a word holding a quote or a backslash, which shells write differently.
 * Quote for the pane's own shell once that is known here.
 */
export function heldCommandLine({ program, args }: HeldCommand): string | null {
  if ([program, ...args].some((word) => /['\\]/.test(word))) return null;
  const line = [program, ...args].map(shellQuote).join(" ");
  return shellQuote(program) === program ? line : `env ${line}`;
}

/**
 * Turn a snapshot into the tabs and panes to create.
 *
 * `mayStart` says which saved programs can start an agent: those come back as a shell with the
 * program in `heldCommand`, as do all of them where it answers null, for no answer. A layout
 * passes nothing, because it opens on a press.
 *
 * `freshId` supplies a new pane id per saved pane, because the old ones belong to
 * processes that no longer exist. Tabs whose panes have all been dropped are left out
 * rather than restored empty — an empty tab is a puzzle, not a restored session.
 */
export function planRestore(
  snapshot: SessionSnapshot,
  freshId: (savedPane: SavedPane) => string,
  mayStart: (command: HeldCommand) => boolean | null = () => false,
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
      // One new pane per saved pane, in the first tab whose tree names it: a later reference,
      // in this tab or another, collapses as a missing pane's does. A pane drawn in two tabs
      // is one terminal mounted twice (spec 051 review round 1, finding 26).
      if (created.has(savedId)) return null;
      // The read side of the rule in `buildSnapshot`, for a file that names a program anyway:
      // a pane an agent was seen in comes back as a plain shell (spec 055, T040). Live handback
      // is untouched, since `backendId` is kept.
      // So does one whose program can start an agent, seen or not (#434).
      // Held at a launch where the host could not say, so asked again as the program it was
      // (#489). The held command stays beside it for a shell handed back, which is the pane's
      // and not the command's.
      const { heldCommand: was, ...rest } = saved;
      const asked =
        !saved.program && was?.unasked && !saved.agentSession
          ? {
              ...rest,
              program: was.program,
              args: was.args,
              ...(reachesHost(was.program) ? { remote: true } : {}),
              ...(saved.backendId ? { heldCommand: was } : {}),
            }
          : saved;
      const { program, args, ...plain } = asked;
      const command = program ? { program, args: args ?? [] } : was && { program: was.program, args: was.args };
      const answer = command === undefined ? false : mayStart(command);
      const offerHeld = answer !== false;
      const held = asked.agentSession || (program && offerHeld);
      const unasked = Boolean(program) && answer === null && !asked.agentSession;
      const heldCommand = command && (unasked ? { ...command, unasked: true as const } : command);
      const base = held ? { ...plain, ...(heldCommand ? { heldCommand } : {}) } : asked;
      const pane: RestoredPane = {
        ...base,
        newId: freshId(base),
        restoreKey: savedId,
        ...(offerHeld ? { offerHeld } : {}),
      };
      created.set(savedId, pane);
      idsInTab.push(pane.newId);
      return pane.newId;
    });
    if (!root || idsInTab.length === 0) continue;

    const activeSaved = tab.activePaneId ? created.get(tab.activePaneId) : undefined;
    const zoomedSaved = tab.zoomedPaneId ? created.get(tab.zoomedPaneId) : undefined;
    tabs.push({
      title: tab.title,
      titlePinned: tab.titlePinned === true,
      root,
      activePaneId:
        activeSaved && idsInTab.includes(activeSaved.newId)
          ? activeSaved.newId
          : (idsInTab[0] ?? null),
      zoomedPaneId:
        zoomedSaved && idsInTab.includes(zoomedSaved.newId) ? zoomedSaved.newId : null,
      ...(tab.colour ? { colour: tab.colour } : {}),
      ...(tab.group ? { group: tab.group } : {}),
      ...(tab.groupCollapsed ? { groupCollapsed: true as const } : {}),
      ...(tab.pinned ? { pinned: true as const } : {}),
      ...(tab.space ? { space: tab.space } : {}),
      ...(tab.aside ? { aside: tab.aside } : {}),
      ...(tab.id ? { id: tab.id } : {}),
      ...(tab.spaceFront ? { spaceFront: true as const } : {}),
      ...(tab.muted ? { muted: true as const } : {}),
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
