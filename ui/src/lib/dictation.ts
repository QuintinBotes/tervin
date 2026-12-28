/**
 * Dictation (#1037): one press opens the microphone, and the words wait where they were dictated.
 *
 * The host holds the microphone, the time limit and the password question (`dictation.rs`). What is
 * decided here is where the words go, and that is decided twice: before the microphone opens, and
 * again when the words are put down, because a pane that was at its prompt may be running something.
 *
 * **A pane is dictated into only while its shell is at a prompt.** A program reads a word as keys: a
 * "1" answers an agent's question and "dd" deletes a line in vim. The composer is the way to
 * those, where the words are read before Type is pressed.
 *
 * The words are in this store while they are heard and nowhere else until they are put down.
 */

import { create } from "zustand";
import { backendPaneId, paneAtItsPrompt, paneWriteRefusal, writeToPane } from "../components/TerminalPane";
import * as api from "./api";
import { describeError, NEW_THREAD_DRAFT, useWorkspace } from "./store";
import { t } from "./strings";

export type DictationTarget =
  | { kind: "composer"; threadId: string | null }
  | { kind: "pane"; paneId: string };

export interface Dictating {
  session: string;
  target: DictationTarget;
  /** `asking` until the host says the microphone is open, `closing` once it is told to close it. */
  phase: "asking" | "on" | "closing";
  /** Whether the words are to be thrown away. */
  dropped: boolean;
  heard: string;
  /** The language macOS listens for, once it is known. */
  language: string | null;
}

export const useDictation = create<{ now: Dictating | null }>(() => ({ now: null }));

const current = () => useDictation.getState().now;
const say = (sentence: string) => useWorkspace.getState().pushNotice(sentence);

/** Change the session of that name, if it is still the one there is. */
function change(session: string, next: Partial<Dictating> | null): void {
  const now = current();
  if (now?.session !== session) return;
  useDictation.setState({ now: next && { ...now, ...next } });
}

/** Why words cannot be put there, or null. */
function refusal(target: DictationTarget): string | null {
  const s = useWorkspace.getState();
  if (target.kind === "composer") {
    return target.threadId === null || s.threads[target.threadId] ? null : t("dictation.gone");
  }
  const pane = s.panes[target.paneId];
  if (!pane || pane.exited || pane.supervisorLost) return t("dictation.gone");
  if (pane.secureInput) return t("dictation.password");
  if (!paneAtItsPrompt(target.paneId)) return t("dictation.noPrompt");
  return null;
}

/** Whether the person has gone somewhere else than the place they dictate into. */
function left(target: DictationTarget): boolean {
  const s = useWorkspace.getState();
  if (s.surface !== "terminal" || document.hidden || !s.appearance.dictation) return true;
  if (target.kind === "composer") return s.activeThreadId !== target.threadId;
  return s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId !== target.paneId;
}

function put(target: DictationTarget, text: string): void {
  const refused = refusal(target);
  if (refused !== null) return say(refused);
  const s = useWorkspace.getState();
  if (target.kind === "composer") {
    const draft = s.composerDrafts[target.threadId ?? NEW_THREAD_DRAFT] ?? "";
    return s.setComposerDraft(target.threadId, `${draft}${draft === "" || /\s$/.test(draft) ? "" : " "}${text}`);
  }
  // A spoken "new line" is a space here: a line break at a prompt is a Return.
  const wrote = writeToPane(target.paneId, text.replace(/\s+/g, " "));
  if (wrote !== "written") say(paneWriteRefusal(wrote, t("dictation.gone")));
}

function told(said: api.DictationSaid): void {
  const now = current();
  if (!now || now.session !== said.session) return;
  if (said.kind === "heard") {
    if (now.phase !== "closing") change(said.session, { phase: "on", heard: said.text });
    return;
  }
  if (said.kind === "closed") return change(said.session, { phase: "closing" });
  change(said.session, null);
  if (now.dropped) return;
  const why = said.why;
  if (why.kind === "failed") say(t("dictation.failed", { reason: why.reason }));
  else if (why.kind !== "done") say(t(`dictation.${why.kind}`));
  if (said.text) put(now.target, said.text);
  else if (why.kind === "done") say(t("dictation.nothing"));
}

let feed: Promise<unknown> | null = null;
/** Heard once for the life of the window, and before the first microphone opens. */
function listen(): Promise<unknown> {
  feed ??= new Promise<void>((resolve, reject) => {
    void api.on<api.DictationSaid>("dictation://said", told, () => {
      feed = null;
      reject(new Error(t("dictation.unheard")));
    }).then(() => resolve());
  });
  return feed;
}

async function start(target: DictationTarget): Promise<void> {
  const refused = refusal(target);
  if (refused !== null) return say(refused);
  const pane = target.kind === "pane" ? backendPaneId(target.paneId) : null;
  if (target.kind === "pane" && pane === null) return say(t("dictation.gone"));
  const session = crypto.randomUUID();
  useDictation.setState({
    now: { session, target, phase: "asking", dropped: false, heard: "", language: null },
  });
  try {
    await listen();
    if (current()?.session !== session) return;
    const language = await api.dictationStart(session, pane, useWorkspace.getState().appearance.dictationLanguage);
    const now = current();
    // Taken back while macOS was asking, and the host may have heard that before it heard this.
    if (now?.session !== session) return void (await api.dictationStop(session, false));
    change(session, { language, phase: now.phase === "asking" ? "on" : now.phase });
  } catch (e) {
    const wanted = current()?.session === session;
    change(session, null);
    if (wanted) say(describeError(e));
  }
}

/** Close the microphone. The mark stays until the host has closed it, because it is on until then. */
async function stop(keep: boolean): Promise<void> {
  const now = current();
  if (!now || now.dropped || (now.phase === "closing" && keep)) return;
  const kept = keep && now.phase === "on";
  if (!kept) change(now.session, { dropped: true });
  try {
    await api.dictationStop(now.session, kept);
    if (!kept) change(now.session, null);
  } catch (e) {
    say(t("dictation.stillOn", { reason: describeError(e) }));
    change(now.session, { dropped: false });
  }
}

/** The person's press: on, or off with the words kept. */
export function toggleDictation(target: DictationTarget | null): void {
  if (current()) return void stop(true);
  const s = useWorkspace.getState();
  if (!s.appearance.dictation) return say(t("dictation.off"));
  if (target === null || s.surface !== "terminal") return say(t("dictation.nowhere"));
  void start(target);
}

/** Where the chord dictates: the composer while it has the keyboard, else the pane in front. */
export function dictationTarget(focus: Element | null, paneId: string | null): DictationTarget | null {
  if (focus?.closest('[data-testid="composer"]')) {
    return { kind: "composer", threadId: useWorkspace.getState().activeThreadId };
  }
  return paneId === null ? null : { kind: "pane", paneId };
}

export const dropDictation = () => void stop(false);

/** Escape while the microphone is on throws the words away, and reaches nothing else. */
export function dictationKey(e: KeyboardEvent): boolean {
  if (e.key !== "Escape" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !current()) return false;
  dropDictation();
  return true;
}

function look(): void {
  const now = current();
  if (!now || now.dropped || now.phase === "closing") return;
  const pane = now.target.kind === "pane" ? useWorkspace.getState().panes[now.target.paneId] : undefined;
  if (now.target.kind === "pane" && (!pane || pane.exited || pane.supervisorLost || pane.secureInput)) {
    // In this order: the sentence changes the store, which asks this again.
    void stop(false);
    say(t(pane?.secureInput ? "dictation.password" : "dictation.gone"));
  } else if (left(now.target)) {
    void stop(true);
  }
}

useWorkspace.subscribe(look);
if (typeof document !== "undefined") document.addEventListener("visibilitychange", look);
