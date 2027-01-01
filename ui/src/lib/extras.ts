/**
 * Which of Tervin's own screens and outside services are on for the project in front (#1070).
 *
 * The host decides; this holds its answer. Until it has answered, and where it cannot, nothing is
 * off but the services. Only ordinary navigation asks {@link isOff}: what waits on a person opens its screen anyway.
 * A service is the other way about, {@link isServiceOn}: nothing of it is drawn until the host said it is on, and
 * the host reads the switch again at each request.
 */

import { useEffect, useLayoutEffect } from "react";
import { create } from "zustand";
import * as api from "./api";
import { describeError, useWorkspace, type Surface, type WaitingItem } from "./store";

export const useExtras = create<{ now: api.ProjectExtras | null; first: boolean }>()(() => ({ now: null, first: false }));

/** What goes with each screen, by the id of its action or of its row in the palette. */
const GOES_WITH: readonly (readonly [screen: string, ids: RegExp])[] = [
  ["screen:board", /^(screen:board|surface\.board|view\.specs)$/],
  ["screen:agents", /^(screen:agents|surface\.agents|thread\.new|thread\.open\..+|task\.(?!fromBlock$).+)$/],
  ["screen:review", /^(screen:review|surface\.review|view\.review\..+|review\.repository)$/],
  // Its menu is drawn in the message box and would take the keyboard with nothing on screen.
  ["screen:messageBox", /^(screen:messageBox|agent\.profile)$/],
];

/** Whether an action, a palette row or a screen is switched off here. The one place that says so. */
export function isOff(id: string, now = useExtras.getState().now): boolean {
  const screen = GOES_WITH.find(([, ids]) => ids.test(id))?.[0];
  if (screen === undefined || !now) return false;
  return now.screens.some((one) => one.id === screen && !one.on);
}

/** Whether the host said that a service is on for the project in front. */
export const isServiceOn = (id: string, now: api.ProjectExtras | null): boolean =>
  now?.services.some((one) => one.id === id && one.on) ?? false;

/** A screen has its place in the navigation while it is on, and while the person stands on it. */
export const isDrawn = (surface: Surface, here: Surface, now: api.ProjectExtras | null, first = false) =>
  surface === here || (!first && !isOff(`surface.${surface}`, now));

let asked = 0;

async function read(): Promise<void> {
  const mine = ++asked;
  const now = await api.projectExtrasGet().catch(() => null);
  // Two answers can cross, and the later question has the newer one.
  if (mine === asked) useExtras.setState({ now, first: false });
}

/** Switch one for the project that is drawn. The host refuses it, which is false, where another is in front by now. */
export async function switchExtra(project: string, extra: string, on: boolean): Promise<boolean> {
  const done = await api.projectExtrasSet(project, extra, on).then(
    () => true,
    (e) => {
      useWorkspace.getState().pushNotice(describeError(e));
      return false;
    },
  );
  await read();
  return done;
}

const scopeNow = () => {
  const { environment, projectSwitches } = useWorkspace.getState();
  return `${projectSwitches}\u0000${environment?.project_root ?? ""}`;
};

let askedWaiting = 0;

/**
 * Read what waits on a screen that is off: Orbit's questions are otherwise only read by Agents, and
 * verdicts by Review, each while it is mounted.
 */
export async function readHiddenWaiting(): Promise<void> {
  const mine = ++askedWaiting;
  const scope = scopeNow();
  const agents = isOff("screen:agents");
  const review = isOff("screen:review");
  const set = (hiddenWaiting: WaitingItem[]) => useWorkspace.setState({ hiddenWaiting });
  if (!agents && !review) {
    if (useWorkspace.getState().hiddenWaiting.length > 0) set([]);
    return;
  }
  const before = useWorkspace.getState().hiddenWaiting;
  // One that could not be read keeps what it last said: silence would say nothing waits.
  const kept = (from: WaitingItem["from"]) => before.filter((item) => item.from === from);
  const common = { agent: null, paneId: null, threadId: null };
  const [questions, verdicts] = await Promise.all([
    !agents
      ? []
      : api.orbitRuns().then(
          (runs) =>
            runs.flatMap((run) =>
              run.open_questions.map(
                (one): WaitingItem => ({
                  ...common,
                  id: `orbit:${run.run_id}#${one.id}`,
                  from: "orbit",
                  kind: "question",
                  needs: one.question,
                }),
              ),
            ),
          () => kept("orbit"),
        ),
    !review
      ? []
      : api.gateList().then(
          (rows) =>
            rows
              // Approved already, and the merge queue has it.
              .filter(({ queued }) => queued !== "queued" && queued !== "merging")
              .map(
                ({ task }): WaitingItem => ({
                  ...common,
                  id: `verdict:${task.id}`,
                  from: "verdict",
                  kind: "review",
                  needs: task.title,
                }),
              ),
          () => kept("verdict"),
        ),
  ]);
  if (mine === askedWaiting && scope === scopeNow()) set([...questions, ...verdicts]);
}

/** What moves a question or a verdict. The ones Agents, Review and the Board listen to. */
const MOVED = ["board://orbit", "board://handoff", "board://checks", "thread://launched", api.MERGE_EVENT];

/** Mounted once, by the window: the switches of the project in front, and what waits behind them. */
export function useProjectExtras(): void {
  const root = useWorkspace((s) => s.environment?.project_root);
  const switches = useWorkspace((s) => s.projectSwitches);
  const surface = useWorkspace((s) => s.surface);
  const now = useExtras((s) => s.now);
  // Before the first paint: a place that is off would be drawn and taken away again at every launch.
  useLayoutEffect(() => useExtras.setState((s) => ({ first: !s.now })), []);
  useEffect(() => {
    // What the project before this one asks says nothing of this one.
    useExtras.setState((s) => (s.now ? { now: { ...s.now, services: [] } } : s));
    void read();
  }, [root, switches]);
  useEffect(() => {
    const heard = api.on(api.PROJECT_EXTRAS_EVENT, () => void read());
    return () => void heard.then((stop) => stop());
  }, []);

  useEffect(() => {
    // Never what waited in the project before this one.
    if (useWorkspace.getState().hiddenWaiting.length > 0) useWorkspace.setState({ hiddenWaiting: [] });
  }, [root, switches]);
  const hides = isOff("screen:agents", now) || isOff("screen:review", now);
  // Read again at each surface: a verdict given on Review leaves the slot when the person does.
  useEffect(() => {
    void readHiddenWaiting();
  }, [root, switches, surface, now]);
  useEffect(() => {
    if (!hides) return;
    const heard = MOVED.map((name) => api.on(name, () => void readHiddenWaiting()));
    return () => heard.forEach((one) => void one.then((stop) => stop()));
  }, [hides]);
}
