/**
 * Dictation (#1037): one press opens the microphone, and the words wait where they were dictated.
 *
 * The host holds the microphone, the time limit and the password question (`dictation.rs`). What is
 * decided here is where the words go, and that is decided twice: before the microphone opens, and
 * again when the words are put down, because a pane that was at its prompt may be running something. The
 * second time the host looks too, in `dictation_type`.
 *
 * **A pane is dictated into only while its shell is at a prompt.** A program reads a word as keys: a
 * "1" answers an agent's question and "dd" deletes a line in vim. The composer is the way to
 * those, where the words are read before Type is pressed.
 *
 * The words are in this store while they are heard and nowhere else until they are put down.
 */

import { create } from "zustand";
import { backendPaneId, paneAtItsPrompt, paneWriteRefusal, writeAtPrompt } from "../components/TerminalPane";
import * as api from "./api";
import { describeError, NEW_THREAD_DRAFT, useWorkspace } from "./store";
import { t } from "./strings";

export type DictationTarget =
  | { kind: "composer"; threadId: string | null }
  | { kind: "pane"; paneId: string };

export interface Dictating {
  session: string;
  target: DictationTarget;
  /** The shell behind a pane, which another can take the place of. */
  shell: string | null;
  /** Where the person was when they pressed. */
  from: string;
  /** `on` from just before the microphone opens until the host says it is closed. */
  phase: "asking" | "on" | "closing";
  /** Whether the words are to be thrown away. Never taken back, whatever becomes of the stop. */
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

/** The surface, the pane and the agent in front: a change of any is the person going elsewhere. */
function place(): string {
  const s = useWorkspace.getState();
  const paneId = s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId;
  return JSON.stringify([s.surface, paneId, s.activeThreadId]);
}

function put({ target, shell }: Dictating, text: string): void {
  const refused = refusal(target);
  if (refused !== null) return say(refused);
  const s = useWorkspace.getState();
  if (target.kind === "composer") {
    const draft = s.composerDrafts[target.threadId ?? NEW_THREAD_DRAFT] ?? "";
    const words = text.replace(/[^\P{Cc}\n]+/gu, " ");
    return s.setComposerDraft(target.threadId, `${draft}${draft === "" || /\s$/.test(draft) ? "" : " "}${words}`);
  }
  if (backendPaneId(target.paneId) !== shell) return say(t("dictation.gone"));
  // A spoken "new line" is a space here: a line break at a prompt is a Return.
  const wrote = writeAtPrompt(target.paneId, text.replace(/\s+/g, " ").trim());
  if (typeof wrote === "string") say(paneWriteRefusal(wrote, t("dictation.gone")));
  else wrote.catch((e) => say(describeError(e)));
}

function told(said: api.DictationSaid): void {
  const now = current();
  if (!now || now.session !== said.session) return;
  if (said.kind === "heard") {
    return change(said.session, { heard: said.text });
  }
  if (said.kind === "closed") return change(said.session, { phase: "closing" });
  change(said.session, null);
  // A window put away and brought back was not looking.
  const why = said.why;
  if (now.dropped || why.kind === "window") return;
  if (why.kind === "failed") say(t("dictation.failed", { reason: why.reason }));
  else if (why.kind !== "done") say(t(`dictation.${why.kind}`));
  if (said.text) put(now, said.text);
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
  const shell = target.kind === "pane" ? backendPaneId(target.paneId) : null;
  if (target.kind === "pane" && shell === null) return say(t("dictation.gone"));
  const session = crypto.randomUUID();
  const wanted = () => current()?.session === session && !current()!.dropped;
  useDictation.setState({
    now: { session, target, shell, from: place(), phase: "asking", dropped: false, heard: "", language: null },
  });
  try {
    await listen();
    if (!wanted()) return;
    const language = await api.dictationStart(session, shell, useWorkspace.getState().appearance.dictationLanguage);
    // Taken back while macOS was asking, and the host may have heard that before it heard this.
    if (!wanted()) return void (await api.dictationStop(session, false));
    // The mark first and the microphone second, so that it is never on with the mark saying otherwise.
    change(session, { language, phase: "on" });
    await api.dictationOpen(session);
  } catch (e) {
    if (!wanted()) return;
    change(session, null);
    say(describeError(e));
  }
}

/**
 * Close the microphone, and answer whether it is. The mark stays until the host has closed it, because
 * it is on until then.
 */
async function stop(keep: boolean): Promise<boolean> {
  const now = current();
  if (!now || (keep && now.phase === "closing")) return true;
  const { session } = now;
  const kept = keep && now.phase === "on" && !now.dropped;
  if (!kept) change(session, { dropped: true });
  try {
    const known = await api.dictationStop(session, kept);
    if (!kept) change(session, null);
    // It had ended already. Its last event may still be on the way, and holds the words.
    else if (!known) setTimeout(() => change(session, null), 500);
    return true;
  } catch (e) {
    say(t("dictation.stillOn", { reason: describeError(e) }));
    return false;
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
  if (!now || now.dropped) return;
  const s = useWorkspace.getState();
  if (now.target.kind === "pane") {
    const pane = s.panes[now.target.paneId];
    if (!pane || pane.exited || pane.supervisorLost || pane.secureInput) {
      const why = pane?.secureInput ? "dictation.password" : "dictation.gone";
      return void stop(false).then((closed) => closed && say(t(why)));
    }
  }
  if (document.hidden || !s.appearance.dictation || place() !== now.from) void stop(true);
}

useWorkspace.subscribe(look);
if (typeof document !== "undefined") document.addEventListener("visibilitychange", look);
