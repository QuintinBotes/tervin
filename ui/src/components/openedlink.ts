/**
 * What a `tervin://` link shows (#1003).
 *
 * The host decided what the link may name and refused the rest. A link opens a place: a layout is
 * only ever put in the sheet that lists its folders and commands and waits for a press, and
 * nothing here writes to a pane.
 */

import * as api from "../lib/api";
import { describeError, overlayOpen, useWorkspace, type Pane } from "../lib/store";
import { t } from "../lib/strings";

/** One reading of the queue at a time, so a link that is slow to show is not overtaken by the next. */
let reading: Promise<void> = Promise.resolve();

/** Show every link held for this window. Not before the last session is back, which they join. */
export function showWaitingLinks(): Promise<void> {
  return (reading = reading.then(async () => {
    if (!useWorkspace.getState().bootstrapped) return;
    try {
      for (let link = await api.linkNext(); link; link = await api.linkNext()) {
        // What is open may type into the pane in front, or hold what somebody is writing.
        if (somethingOpen()) useWorkspace.getState().pushNotice(t("link.busy"));
        else await openLinked(link);
      }
    } catch (e) {
      useWorkspace.getState().pushNotice(describeError(e));
    }
  }));
}

/** Whether a sheet is open, also one a surface keeps to itself, which `overlayOpen` cannot know. */
const somethingOpen = () =>
  overlayOpen(useWorkspace.getState()) || document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;

/**
 * A plain login shell in `cwd`. Not the default profile, whose program can be an agent or a command:
 * a link never runs one.
 */
const shellIn = (cwd: string): Pane => ({
  id: crypto.randomUUID(),
  title: "Shell",
  cwd,
  // Only so that a folder gone since the host looked is said, and not silently the home folder.
  fallbackCwd: useWorkspace.getState().environment?.project_root,
  threadId: null,
  exited: false,
  exitCode: null,
  bell: false,
});

export async function openLinked(link: api.LinkOpened): Promise<void> {
  const s = useWorkspace.getState();
  try {
    switch (link.kind) {
      case "project":
        // First, and the gap here is wider than the picker's: the payload is a
        // report of a move the host has already made, so the window has been
        // behind since before this event was delivered.
        s.beginProjectSwitch();
        await s.refreshEnvironment();
        // The host's own path, already opened and already contained — the payload
        // is a report of what it did, not a request to do it.
        await s.adoptProject(link.path);
        return;
      case "thread":
        // Loaded from the event store rather than looked up in memory: a link can
        // name a Thread that ended weeks ago, which is exactly the reason to have a
        // link to one. The same route the prompt history's Open Thread takes.
        await s.openStoredThread(link.threadId);
        s.setSurface("agents");
        return;
      case "tab":
        s.setSurface("terminal");
        s.addTab();
        s.addPane(shellIn(link.path));
        return;
      case "settings":
        useWorkspace.setState({ settingsPage: link.page });
        s.setSurface("settings");
        return;
      case "layout": {
        await s.refreshLayouts();
        const now = useWorkspace.getState();
        const layout = now.layouts?.configurations.find((config) => config.id === link.layoutId);
        if (!layout) return s.pushNotice(t("link.layout.unreadable"));
        // Again, after the read: a sheet that changed under a press would open what nobody read.
        if (somethingOpen()) return s.pushNotice(t("link.busy"));
        // Never `openLayout`, which opens one with no question at once.
        useWorkspace.setState({ tabTemplate: layout });
      }
    }
  } catch (e) {
    // The one thing a link may put on the rail, and only because this half is
    // Tervin's own failure rather than the link's: the host already validated the
    // id, so a refusal here is a read that did not work. A refusal of the *link*
    // is logged and never shown — a sentence chosen by whatever sent it would be
    // a web page writing into the workspace.
    s.pushNotice(describeError(e));
  }
}
