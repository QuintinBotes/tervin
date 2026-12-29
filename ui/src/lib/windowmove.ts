/**
 * Moving a running tab or pane to another window (#980).
 *
 * The host decides whose pane it is (`crates/tervin-app/src/pane_move.rs`) and this file is what
 * the two windows do about it. The window giving a pane away keeps its terminal until the host
 * says the other one has it, so a move that fails leaves the pane as it was. The window receiving
 * one draws all of it first and takes it last, so it is never asked to draw output it is not
 * ready for.
 *
 * What a pane has drawn is read and written by `terminal/paneparcel.ts`. This file does not know
 * what is in it, and hands `TerminalPane` the few things it has to wait on.
 */

import * as api from "./api";
import { withoutRecord } from "./layoutundo";
import { deserialise, leaf, listPanes, serialise } from "./panes";
import { describeError, useWorkspace, type ClipboardRequest, type Pane, type RunningBlock, type Tab } from "./store";
import { t } from "./strings";
import type { PackedPane, PackedScreen } from "../terminal/paneparcel";
import { BASES, DRAFTS, unsavedFiles } from "../components/drafts";
import { conversationOf, fileOf } from "./session";
import { beginSend, draftSent, isSending } from "./threadsend";

/** What `TerminalPane` does for a pane that is leaving. */
export interface Leaving {
  /** Every command of the pane has met its record, or that has been waited for long enough. */
  settled: (paneId: string) => Promise<void>;
  /** What the pane has drawn, read in one go. Null for a pane with no terminal. */
  pack: (paneId: string) => { state: PackedPane; screen: PackedScreen } | null;
  /** The session is another window's: taking the pane down here must not end it. */
  letGo: (paneId: string) => void;
}

/** A tab, or one pane of one. */
export type MoveWhat = { tabId: string } | { paneId: string };

interface Sent {
  tab: Omit<Tab, "id" | "groupCollapsed" | "tmuxCc" | "space" | "aside">;
  panes: {
    pane: Pane;
    backendId: string | null;
    /** Null for a pane that shows a file or a conversation, which has drawn nothing. */
    state: PackedPane | null;
    /** The unsaved text of the file it shows, and what that edit began on. */
    unsaved?: { text: string; base?: string };
    /** What is typed and not sent to the Thread whose conversation it shows. */
    draft?: string;
    running: RunningBlock[];
    /** Questions of its programs that nobody has answered. Closing the pane here drops them. */
    clipboard: ClipboardRequest[];
  }[];
}

/** Longer than the host holds a pane (`HOLD_LIMIT`), so its answer is the one that is given. */
const GIVE_UP_MS = 16_000;

/**
 * How long the receiving window may take to draw. Under the host's 15 seconds, so that this
 * window takes its half-made tab away and says why before the pane goes back.
 */
const DRAW_MS = 12_000;

const within = <T>(ms: number, what: Promise<T>, why: () => string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(why())), ms);
  });
  return Promise.race([what, late]).finally(() => clearTimeout(timer));
};

// ------------------------------------------------------------ giving a pane away

/** Panes on their way out, and what to ask again when the host says one is held. */
const holding = new Map<string, () => void>();

/** The last move the host said each pane was held for. */
const heldFor = new Map<string, number>();

/** Host events about a pane that is leaving, until it is known whose they are. */
const waiting = new Map<string, (() => void)[]>();

/** The pane's terminal has read everything the host sent before it held the pane. */
export function paneHeld(paneId: string, move: number): void {
  heldFor.set(paneId, move);
  holding.get(paneId)?.();
}

/**
 * Act on a host event about `paneId`, unless the pane is on its way out: then once it is known
 * to be staying, or never. The window it went to hears the same event and is the one that acts.
 */
export function whenHere(paneId: string, act: () => void): void {
  const queue = waiting.get(paneId);
  if (queue) queue.push(act);
  else act();
}

const tabOf = (tabs: Tab[], what: MoveWhat): Tab | undefined =>
  "tabId" in what
    ? tabs.find((tab) => tab.id === what.tabId)
    : tabs.find((tab) => tab.root && listPanes(tab.root).includes(what.paneId));

/** A message to this Thread is on its way or held, and it is this window that sends it. */
const sendsFromHere = (threadId: string | undefined): boolean =>
  threadId !== undefined &&
  (isSending(threadId) || (useWorkspace.getState().queuedPrompts[threadId]?.length ?? 0) > 0);

/** Why this cannot be moved now, in words, or null. `to` null is a new window. */
function whyNotMoved(what: MoveWhat, to: string | null): string | null {
  const { tabs, panes, paneAttachments } = useWorkspace.getState();
  const tab = tabOf(tabs, what);
  if (!tab?.root) return t("windowMove.nothing");
  const all = listPanes(tab.root);
  const ids = "paneId" in what ? [what.paneId] : all;
  const moved = ids.flatMap((id) => panes[id] ?? []);
  if (tab.tmuxCc || moved.some((pane) => pane.tmuxCc)) return t("windowMove.tmux");
  if (moved.some((pane) => pane.supervisorLost)) return t("windowMove.lost");
  if (moved.some((pane) => !pane.content && !pane.backendId && !pane.exited)) return t("windowMove.starting");
  if (!moved.some((pane) => pane.backendId || pane.content)) return t("windowMove.ended");
  if (moved.some((pane) => sendsFromHere(conversationOf(pane.content)))) return t("windowMove.sending");
  if (moved.some((pane) => paneAttachments[conversationOf(pane.content) ?? ""]?.length)) return t("windowMove.attached");
  if (to === null && tabs.length === 1 && ids.length === all.length) return t("windowMove.only");
  return null;
}

/**
 * Move a tab or a pane to the window `to`, or to a new one. Answers the window it went to, or
 * null where it stayed, which it says.
 */
export async function moveToWindow(what: MoveWhat, to: string | null, leaving: Leaving): Promise<string | null> {
  const say = (why: string) => useWorkspace.getState().pushNotice(why);
  const refused = whyNotMoved(what, to);
  if (refused) {
    say(refused);
    return null;
  }
  const { tabs, panes } = useWorkspace.getState();
  const from = tabOf(tabs, what)!;
  const whole = !("paneId" in what) || listPanes(from.root!).length === 1;
  const ids = whole ? listPanes(from.root!) : [(what as { paneId: string }).paneId];
  if (ids.some((id) => holding.has(id))) return null;

  // The draft goes along, so nothing sends it from here meanwhile.
  const sendable = beginSend(...ids.flatMap((id) => conversationOf(panes[id]?.content) ?? []))!;
  for (const id of ids) holding.set(id, () => {});
  const stay = () => {
    sendable();
    for (const id of ids) {
      holding.delete(id);
      const queue = waiting.get(id);
      waiting.delete(id);
      queue?.forEach((act) => act());
    }
  };
  let move: { id: number; window: string } | null = null;
  let sent: Sent["panes"] = [];
  try {
    move = await api.paneMoveBegin(ids.flatMap((id) => panes[id]?.backendId ?? []), to);
    // By this move: the host can say so before its own answer is back, and the word for a move
    // that failed can be read late, with output after it that this terminal has not drawn.
    const { id: number } = move;
    const held = (id: string) =>
      new Promise<void>((resolve) => {
        const look = () => void (heldFor.get(id) === number && resolve());
        holding.set(id, look);
        look();
      });
    await within(GIVE_UP_MS, Promise.all(ids.filter((id) => panes[id]?.backendId).map(held)), () =>
      t("windowMove.busy"),
    );
    await Promise.all(ids.filter((id) => !panes[id]?.content).map(leaving.settled));
    // Read in one turn, so nothing is drawn between two panes, or after the first is read.
    const now = tabOf(useWorkspace.getState().tabs, { paneId: ids[0]! });
    if (whole && String(now?.root && listPanes(now.root)) !== String(ids)) throw new Error(t("windowMove.changed"));
    const parcel = pack(from, ids, whole, leaving);
    if (!parcel) throw new Error(t("windowMove.nothing"));
    sent = parcel.sent;
    for (const id of ids) waiting.set(id, []);
    await api.paneMoveSend(move.id, parcel.bytes);
  } catch (e) {
    if (move) void api.paneMoveGiveUp(move.id, describeError(e)).catch(() => {});
    stay();
    say(t("windowMove.failed", { why: describeError(e) }));
    return null;
  }
  for (const id of ids) {
    if (!panes[id]?.content) leaving.letGo(id);
    holding.delete(id);
  }
  takeDown(ids);
  forgetSent(sent);
  sendable();
  for (const id of ids) waiting.delete(id);
  // It closes with no question, which text that is kept here and was not sent has to be asked about.
  if (useWorkspace.getState().tabs.length === 0 && unsavedFiles().length === 0) {
    if (holdsMessage()) say(t("windowMove.unsentKept"));
    else void api.paneMoveEmptied().catch(() => {});
  }
  return move.window;
}

/** Something typed, held or attached for an agent is in this window and nowhere else. */
function holdsMessage(): boolean {
  const { composerDrafts, queuedPrompts, stagedAttachments, paneAttachments } = useWorkspace.getState();
  return (
    Object.values(composerDrafts).some((text) => text.trim()) ||
    [stagedAttachments, ...Object.values(queuedPrompts), ...Object.values(paneAttachments)].some((some) => some.length > 0)
  );
}

/**
 * The unsaved text that went along is the other window's now. Kept here where this window still
 * shows the file, and where something was typed after it was read for the move.
 */
function forgetSent(sent: Sent["panes"]): void {
  const { tabs, panes, openFiles, activeThreadId } = useWorkspace.getState();
  for (const { pane, unsaved, draft } of sent) {
    const threadId = conversationOf(pane.content);
    // Not where this window still has a box for it: the pane of another tab, or the composer.
    const selected = threadId === activeThreadId && tabs.length > 0;
    if (threadId && draft && !selected && !Object.values(panes).some((one) => conversationOf(one.content) === threadId)) {
      draftSent(threadId, draft);
    }
    const path = fileOf(pane.content);
    if (!path || !unsaved || openFiles.includes(path)) continue;
    if (Object.values(panes).some((one) => fileOf(one.content) === path)) continue;
    if (DRAFTS.get(path) === unsaved.text) DRAFTS.delete(path);
    else useWorkspace.getState().pushNotice(t("windowMove.typedSince", { path }));
  }
}

/** Take these panes off this window's tabs, and leave whatever was opened beside them meanwhile. */
function takeDown(ids: string[]): void {
  const { tabs, closeTab, removePane } = useWorkspace.getState();
  const tab = tabOf(tabs, { paneId: ids[0]! });
  const alone = tab?.root && listPanes(tab.root).every((id) => ids.includes(id));
  withoutRecord(() => (alone ? closeTab(tab.id) : ids.forEach(removePane)));
}

/** The window the pointer let go over, or null for none of Tervin's, which asks for a new one. */
export async function windowUnderPointer(): Promise<string | null> {
  const windows = await api.paneMoveWindows().catch(() => []);
  return windows.find((other) => other.under_pointer)?.label ?? null;
}

/** A parcel: the length of the description, the description, then each pane's two screens. */
function pack(from: Tab, ids: string[], whole: boolean, leaving: Leaving): { bytes: Uint8Array<ArrayBuffer>; sent: Sent["panes"] } | null {
  const { panes, runningBlocks, clipboardRequests, tabs, composerDrafts } = useWorkspace.getState();
  const now = tabs.find((tab) => tab.id === from.id);
  if (!now?.root) return null;
  const screens: Uint8Array[] = [];
  const sent: Sent["panes"] = [];
  for (const id of ids) {
    const pane = panes[id];
    const drawn = pane?.content ? null : leaving.pack(id);
    if (!pane || (!drawn && !pane.content)) return null;
    // What belongs to this window's own start of the pane, or is asked again where it arrives.
    const { attachId: _a, restoreKey: _r, reopened: _o, connecting: _c, backendId, ...record } = pane;
    // Two for each pane, empty for one that is no terminal: they are found again by their place.
    screens.push(drawn?.screen.normal ?? new Uint8Array(), drawn?.screen.rest ?? new Uint8Array());
    const path = fileOf(pane.content);
    const text = path && DRAFTS.get(path);
    const draft = composerDrafts[conversationOf(pane.content) ?? ""];
    sent.push({
      pane: { ...record, bell: false },
      backendId: backendId ?? null,
      state: drawn?.state ?? null,
      ...(path && text !== undefined ? { unsaved: { text, base: BASES.get(path) } } : {}),
      ...(draft ? { draft } : {}),
      running: Object.values(runningBlocks).filter((block) => block.paneId === id),
      clipboard: clipboardRequests.filter((request) => request.paneId === id),
    });
  }
  // Its space and what it floats over are this window's, whose tab ids can be other tabs' there: a
  // docked or floating pane arrives as a tab, in the space on screen (#930).
  const { id: _id, groupCollapsed: _g, tmuxCc: _t, space: _s, aside: _a, ...kept } = now;
  const tab: Sent["tab"] = whole
    ? kept
    : {
        title: panes[ids[0]!]?.title ?? "Shell",
        titlePinned: false,
        root: leaf(ids[0]!),
        activePaneId: ids[0]!,
        zoomedPaneId: null,
      };
  const said = new TextEncoder().encode(JSON.stringify({ tab, panes: sent } satisfies Sent));
  const parts = [said, ...screens];
  const out = new Uint8Array(parts.reduce((n, part) => n + 4 + part.length, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const part of parts) {
    view.setUint32(at, part.length);
    out.set(part, at + 4);
    at += 4 + part.length;
  }
  return { bytes: out, sent };
}

function unpack(bytes: ArrayBuffer): Sent & { screens: PackedScreen[] } {
  const view = new DataView(bytes);
  const parts: Uint8Array[] = [];
  for (let at = 0; at < bytes.byteLength; ) {
    const length = view.getUint32(at);
    parts.push(new Uint8Array(bytes, at + 4, length));
    at += 4 + length;
  }
  const sent = JSON.parse(new TextDecoder().decode(parts[0])) as Sent;
  return { ...sent, screens: sent.panes.map((_, i) => ({ normal: parts[1 + 2 * i]!, rest: parts[2 + 2 * i]! })) };
}

// --------------------------------------------------------------- taking one in

/** A pane on its way into this window, for the component that draws it. */
export interface ArrivingPane {
  /** The host's id for its session, or null for one that had ended. */
  backendId: string | null;
  state: PackedPane;
  screen: PackedScreen;
  /**
   * The pane is drawn and its events are heard. Resolves once the pane is this window's, with
   * whether it is reading a password; its output comes down `channel` from then on, what was
   * held first. Rejects where the move failed, and the pane goes away again.
   */
  ready: (channel: api.OutputChannel | null) => Promise<boolean>;
  /** It could not be drawn, so the whole move goes back now rather than when time is up. */
  failed: (why: unknown) => void;
}

const arrivals = new Map<string, ArrivingPane>();

/** What `paneId` was in the window it came from, if it is arriving from one. */
export function arrivingPane(paneId: string): ArrivingPane | undefined {
  return arrivals.get(paneId);
}

let open: () => void = () => {};
const opened = new Promise<void>((resolve) => {
  open = resolve;
});

/**
 * Tell the host this window takes parcels. Answers whether it was opened for one, and then it
 * opens no pane and restores no session of its own.
 */
export async function listenForMoves(): Promise<boolean> {
  await api.on<number>("pane-move://arriving", (move) => void opened.then(() => arrive(move)));
  return api.paneMoveListening().catch(() => false);
}

/** This window's own tabs are there, so one from another can join them. */
export function takeMoves(): void {
  open();
}

async function arrive(move: number): Promise<void> {
  let tabId: string | null = null;
  let ids: string[] = [];
  /** Unsaved text this window has only from the move, and gives up with it. */
  const drafts: [path: string, text: string][] = [];
  const typed: [threadId: string, text: string][] = [];
  try {
    const { tab, panes, screens } = unpack(await api.paneMoveParcel(move));
    ids = panes.map(({ pane }) => pane.id);
    for (const { pane, unsaved, draft } of panes) {
      const threadId = conversationOf(pane.content);
      const { composerDrafts, setComposerDraft } = useWorkspace.getState();
      if (threadId && draft && composerDrafts[threadId] !== draft) {
        if (composerDrafts[threadId]) throw new Error(t("windowMove.typedThere"));
        setComposerDraft(threadId, draft);
        typed.push([threadId, draft]);
      }
      const path = fileOf(pane.content);
      if (!path || !unsaved || DRAFTS.get(path) === unsaved.text) continue;
      // One window holds one text of a file. Two different ones cannot be made into one here.
      if (DRAFTS.has(path)) throw new Error(t("windowMove.fileEditedThere", { path }));
      if (unsaved.base !== undefined) BASES.set(path, unsaved.base);
      DRAFTS.set(path, unsaved.text);
      drafts.push([path, unsaved.text]);
    }
    const channels: [string, api.OutputChannel][] = [];
    let left = panes.filter(({ pane }) => !pane.content).length;
    let taken!: (secure: string[]) => void;
    let failed!: (why: unknown) => void;
    const answer = new Promise<string[]>((resolve, reject) => {
      taken = resolve;
      failed = reject;
    });
    const drawn = new Promise<void>((resolve, reject) => {
      // A file or a conversation has nothing to hand over: it is read again here.
      if (left === 0) resolve();
      panes.forEach(({ pane, backendId, state }, i) => {
        if (state === null) return;
        arrivals.set(pane.id, {
          backendId,
          state,
          screen: screens[i]!,
          ready: async (channel) => {
            if (backendId && channel) channels.push([backendId, channel]);
            left -= 1;
            if (left === 0) resolve();
            return (await answer).includes(backendId ?? "");
          },
          failed: reject,
        });
      });
    });
    const store = useWorkspace.getState();
    const id = (tabId = store.addTab());
    const { pinned, group, root, ...rest } = tab;
    // Node ids are counted per window, so the ones it came with can be another split's here.
    const tree = deserialise(serialise(root!), (paneId) => paneId);
    useWorkspace.setState((s) => ({
      tabs: s.tabs.map((at) => (at.id === id ? { ...at, ...rest, root: tree } : at)),
      panes: { ...s.panes, ...Object.fromEntries(panes.map(({ pane }) => [pane.id, pane])) },
      clipboardRequests: [...s.clipboardRequests, ...panes.flatMap((p) => p.clipboard)],
      runningBlocks: {
        ...s.runningBlocks,
        ...Object.fromEntries(panes.flatMap((p) => p.running.map((block) => [block.blockId, block]))),
      },
    }));
    if (group) store.setTabGroup(id, group);
    if (pinned) store.setTabsPinned([id], true);
    // A tab nothing has drawn yet mounts only on the Terminal surface.
    store.setSurface("terminal");
    try {
      await within(DRAW_MS, drawn, () => t("windowMove.notDrawn"));
      taken(await api.paneMoveTake(move, channels));
    } catch (e) {
      // Handled here for every pane; a pane that never asked would leave it unhandled.
      answer.catch(() => {});
      failed(e);
      throw e;
    }
  } catch (e) {
    void api.paneMoveGiveUp(move, describeError(e)).catch(() => {});
    // After the panes have heard, so none of them still holds a session that is not its own.
    await new Promise((resolve) => setTimeout(resolve));
    if (tabId) takeDown(ids);
    for (const [threadId, text] of typed) draftSent(threadId, text);
    for (const [path, text] of drafts) {
      // Typed in since: the other window has only what it sent.
      if (DRAFTS.get(path) === text) DRAFTS.delete(path);
      else if (DRAFTS.has(path)) useWorkspace.getState().pushNotice(t("windowMove.typedSince", { path }));
    }
  } finally {
    for (const id of ids) arrivals.delete(id);
  }
}
