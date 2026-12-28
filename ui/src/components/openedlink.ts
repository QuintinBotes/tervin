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

type MakePane = (cwd: string, place: "tab") => Pane;

/** Show every link held for this window. Not before the last session is back, which they join. */
export async function showWaitingLinks(makePane: MakePane): Promise<void> {
  if (!useWorkspace.getState().bootstrapped) return;
  try {
    for (let link = await api.linkNext(); link; link = await api.linkNext()) await openLinked(link, makePane);
  } catch (e) {
    useWorkspace.getState().pushNotice(describeError(e));
  }
}

export async function openLinked(link: api.LinkOpened, makePane: MakePane): Promise<void> {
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
        // The tab first, as `ctl open-tab` has it: its folder is the link's, not a pane's beside it.
        s.addTab();
        s.addPane(makePane(link.path, "tab"));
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
        // A sheet that changed under a press would open what nobody read.
        if (overlayOpen(now)) return s.pushNotice(t("link.layout.busy", { name: layout.name }));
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
