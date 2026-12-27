/**
 * Says on the notice rail that a command asks for a password in a tab not on screen (#976).
 *
 * The macOS banner is the host's and only while Tervin is behind another app; this is the half
 * for a person who is in Tervin and looking at something else, and quiet hours do not reach it.
 * Tervin's own words and the tab's number: a title is the program's text.
 */
import { listPanes } from "./panes";
import { placeWords } from "./spaces";
import { passwordWaits, useWorkspace } from "./store";
import { t } from "./strings";

/**
 * How long a pane has to have been asking. The host waits the same second, for programs that
 * switch the echo off for a moment as they start.
 */
const ASKING_FOR_MS = 1000;

const waiting = new Map<string, ReturnType<typeof setTimeout>>();
const said = new Map<string, string>();

type State = ReturnType<typeof useWorkspace.getState>;

function sentence(state: State, paneId: string): string | null {
  for (const tab of state.tabs) {
    const pane = tab.root ? listPanes(tab.root).indexOf(paneId) : -1;
    if (pane !== -1) return t("app.notice.passwordAsked", { at: placeWords(state, tab, pane + 1) });
  }
  return null;
}

function say(paneId: string): void {
  waiting.delete(paneId);
  const state = useWorkspace.getState();
  const text = passwordWaits(state, paneId) ? sentence(state, paneId) : null;
  if (!text) return;
  said.set(paneId, text);
  state.pushNotice(text);
}

useWorkspace.subscribe((state, previous) => {
  if (
    state.panes === previous.panes &&
    state.tabs === previous.tabs &&
    state.spaces === previous.spaces &&
    state.activeTabId === previous.activeTabId &&
    state.surface === previous.surface
  ) {
    return;
  }
  for (const id of new Set([...Object.keys(state.panes), ...waiting.keys(), ...said.keys()])) {
    if (passwordWaits(state, id)) {
      if (!waiting.has(id) && !said.has(id)) {
        waiting.set(id, setTimeout(() => say(id), ASKING_FOR_MS));
      }
      // Its tab moved while it waits: the number said is the one to go to.
      const before = said.get(id);
      const now = before === undefined ? null : sentence(state, id);
      if (before !== undefined && now && now !== before) {
        said.set(id, now);
        if (state.notices.includes(before)) state.replaceNotice(before, now);
      }
      continue;
    }
    // Answered, looked at, or gone.
    clearTimeout(waiting.get(id));
    waiting.delete(id);
    const text = said.get(id);
    said.delete(id);
    if (text) state.clearNotice(text);
  }
});
