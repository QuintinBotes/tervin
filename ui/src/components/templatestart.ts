/**
 * Open a template whose questions are answered, and start the commands its review listed (#982).
 *
 * The commands go through `lib/steprunner.ts`, one run for each pane, so each is put to Tervin Rules
 * and submitted as the line that was read. What may stand for that is the one argument that module
 * has: every command was on screen, whole, before the press.
 */

import { WORKTREE_TAB, byWindow, starts, takeOpening, type WindowOpening } from "../lib/templates";
import type { LaunchConfiguration } from "../lib/layouts";
import * as api from "../lib/api";
import { describeStepRun, livePorts, startStepRun, type StepRun } from "../lib/steprunner";
import type { SavedPane } from "../lib/session";
import { defaultPaneFields, describeError, newPaneCwd, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { readyForLine } from "./CommandFileSheet";
import { paneAtPrompt, stepPaneAccess } from "./TerminalPane";

/**
 * Open every window of an answered template, and start its commands when `start` says they were read.
 *
 * `root` is the folder or the worktree it opens in: a pane whose own folder is not there opens at it.
 */
export function openAnswered(config: LaunchConfiguration, start: boolean, root: string | null): void {
  const [here, ...others] = byWindow(config);
  for (const layout of others) {
    const opening: WindowOpening = { layout, start, root };
    void api
      .windowNew(JSON.stringify(opening))
      .catch((e: unknown) => useWorkspace.getState().pushNotice(describeError(e)));
  }
  openHere(here, start, root);
}

function openHere(config: LaunchConfiguration, start: boolean, root: string | null): void {
  const before = useWorkspace.getState();
  before.setSurface("terminal");
  before.openLayout(config);
  const { panes } = useWorkspace.getState();
  const opened = Object.values(panes).filter((pane) => !before.panes[pane.id]);
  if (root !== null) {
    useWorkspace.setState((s) => ({
      panes: { ...s.panes, ...Object.fromEntries(opened.map((p) => [p.id, { ...p, fallbackCwd: root }])) },
    }));
  }
  if (!start) return;
  for (const pane of opened) {
    const command = pane.pendingCommand;
    // What is not started keeps the offer a layout always made: see `starts`.
    if (!command || !starts({ id: pane.id, title: pane.title, cwd: pane.cwd, remote: pane.remote, command })) continue;
    before.clearPendingCommand(pane.id);
    void startIn(pane.id, command, pane.name ?? pane.title);
  }
}

/** How often a pane whose tab was never shown is looked at again. Its shell starts when it is. */
const NOT_SHOWN_MS = 500;

async function startIn(paneId: string, command: string, title: string): Promise<void> {
  const notStarted = (reason: string) =>
    useWorkspace.getState().pushNotice(t("template.notStarted", { command, title, reason }));
  // Its shell is asked for when its tab is first shown. One that was asked for and did not start is
  // told from one nobody has looked at by having been connecting, which a look in between can miss.
  let asked = false;
  const stop = useWorkspace.subscribe((s) => {
    asked ||= s.panes[paneId]?.connecting === true;
  });
  try {
    while (stepPaneAccess.observe(paneId).kind === "no-shell") {
      const pane = useWorkspace.getState().panes[paneId];
      // Closed, or ended, before it was ever at a prompt: there is nothing left to say it about.
      if (!pane || pane.exited) return;
      if (asked && !pane.connecting) return notStarted(t("template.noShell"));
      await new Promise((resolve) => setTimeout(resolve, NOT_SHOWN_MS));
    }
  } finally {
    stop();
  }
  const unready = await readyForLine(paneId);
  if (unready) return notStarted(unready);

  const live = livePorts(stepPaneAccess);
  let last: StepRun | null = null;
  let sent = false;
  const run = startStepRun(
    {
      name: title,
      paneId,
      cwd: useWorkspace.getState().panes[paneId]?.cwd ?? null,
      steps: [{ name: null, command }],
      // A person pressed for it, and a layout is not a file whose runs are listed.
      origin: null,
    },
    {
      ...live,
      async submit(...step) {
        // In the same turn as the write: the line would join whatever was typed meanwhile.
        if (!paneAtPrompt(paneId)) throw new Error(t("commandFile.typed"));
        const written = live.submit(...step);
        if (!written) throw new Error(t("commandFile.tabEnded"));
        await written;
        sent = true;
      },
      // Not in the store, which holds one sequence at a time: a template that starts three servers
      // would show the last and hold every workflow back until it ended.
      report: (now) => {
        last = now;
      },
    },
  );
  await run.outcome;
  // Once it is sent, how it went is the pane's to show.
  if (!sent && last) notStarted(describeStepRun(last));
}

/** Open what this window was made for, and answer the folder its first pane starts in otherwise. */
export async function openWindowOpening(): Promise<{ opened: boolean; cwd?: string }> {
  const opening = await takeOpening().catch((e: unknown) => {
    useWorkspace.getState().pushNotice(describeError(e));
    return null;
  });
  if (opening?.layout) openHere(opening.layout, opening.start === true, opening.root ?? null);
  return { opened: opening?.layout !== undefined && useWorkspace.getState().tabs.length > 0, cwd: opening?.cwd };
}

/** Another window, starting where this one is working when Settings says so. */
export function newWindow(): void {
  const s = useWorkspace.getState();
  // The new window reads the setting itself; only this one knows which pane has the focus.
  const opening: WindowOpening | null =
    s.appearance.newWindowFolder === "focused" ? { cwd: newPaneCwd(s, "window") } : null;
  void api
    .windowNew(opening && JSON.stringify(opening))
    .catch((e: unknown) => s.pushNotice(describeError(e)));
}

/** Ask for a new Git worktree, for one tab running the default terminal profile in it. */
export function openWorktreeTab(): void {
  const s = useWorkspace.getState();
  const { program, args, env, profileId, title, remote } = defaultPaneFields(s);
  const [shell] = WORKTREE_TAB.panes as [SavedPane];
  // A profile that opens a shell on another machine cannot open one in a folder of this one.
  const pane = remote ? shell : { ...shell, title: title ?? shell.title, program, args, env, profileId };
  s.openLayout({ ...WORKTREE_TAB, panes: [pane] });
}

/**
 * Open what Settings says ⌘T opens, or answer false where that is a terminal.
 *
 * A layout that is gone opens a terminal and says so: the key always gives a tab.
 */
export function openChosenTab(terminal: () => void): boolean {
  const { appearance, openLayout, refreshLayouts } = useWorkspace.getState();
  const wanted = appearance.newTabOpens;
  if (wanted === "terminal") return false;
  if (wanted === "worktree") {
    openWorktreeTab();
    return true;
  }
  void (async () => {
    if (!useWorkspace.getState().layouts) await refreshLayouts();
    const { layouts, pushNotice } = useWorkspace.getState();
    const layout = layouts?.configurations.find((config) => config.id === wanted);
    if (layout) return openLayout(layout);
    pushNotice(t("template.chosenGone"));
    terminal();
  })();
  return true;
}
