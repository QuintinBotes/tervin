/**
 * @vitest-environment jsdom
 *
 * An agent that went on while Tervin was closed (#911), as the Deck and the inspector say it. The
 * host's sentences are its own, tested in `crates/tervin-app/tests/thread_held.rs`; this is that they
 * are drawn, that nothing beside one says the agent ended, and that the timeline is whole.
 */

import { storedPage } from "../../storedpage.harness";
import { beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { t } from "../../lib/strings";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { ThreadsColumn } from "./ThreadsColumn";

const ID = "thr_kept";
const LOST =
  "Lost: what held this agent is gone, and the agent is still running as process 41. End it yourself.";

const row = (over: Partial<ThreadView> = {}): ThreadView => ({
  id: ID,
  profileId: "",
  runtimeId: "codex",
  title: "tidy the README",
  state: "idle",
  events: [],
  capabilities: null,
  permissions: null,
  paneId: null,
  info: null,
  storedOnly: true,
  resumable: { can: true },
  interruptedByRestart: { wasDoing: "executing", cwd: "/repo" },
  ...over,
});

const told = (over: Partial<api.HeldThread> = {}): api.HeldThread => ({
  thread_id: ID,
  standing: "lost",
  said: LOST,
  can_stop: false,
  can_resume: false,
  others: false,
  ...over,
});

const event = (id: string, ts: string) =>
  ({ id, ts, thread_id: ID, summary: id, agent: { runtime_id: "codex" }, links: [], payload: { type: "agent.message" } }) as unknown as api.TervinEvent;

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    surface: "terminal",
    threads: { [ID]: row() },
    activeThreadId: null,
    pendingApprovals: [],
    costPoints: {},
    tasks: [],
    threadsLoaded: "loaded",
    notices: [],
  });
});

async function menuItem(name: string): Promise<HTMLElement> {
  // A second press on the button would close it.
  if (!document.querySelector('[role="menuitem"]'))
    fireEvent.click(document.querySelector<HTMLElement>('[aria-label="More actions"]')!);
  return waitFor(() => {
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const found = items.find((item) => item.textContent === name);
    if (!found) throw new Error(`no ${name} in the menu`);
    return found;
  });
}

const off = (item: HTMLElement) =>
  item.hasAttribute("data-disabled") || item.getAttribute("aria-disabled") === "true";

it("a_lost_agent_is_drawn_in_the_hosts_words_and_nothing_beside_them_says_it_ended", async () => {
  vi.spyOn(api, "threadsTakeBack").mockResolvedValue([told()]);
  await useWorkspace.getState().takeBackThreads();
  render(<ThreadsColumn />);
  const card = document.querySelector(`[data-threads-card="${ID}"]`)!;
  expect(card.textContent).toContain(LOST);
  const drawn = card.outerHTML.replaceAll(LOST, "");
  expect(drawn).not.toMatch(/did not survive|exited|ended|failed/i);
  // Neither Stop nor Resume, because each would be a claim about a process nobody can reach.
  expect(off(await menuItem("Kill"))).toBe(true);
  expect(off(await menuItem("Resume"))).toBe(true);
  expect(t("inspector.state.disconnected")).not.toMatch(/exited|ended|failed/i);
});

it("one_another_build_holds_can_be_stopped_and_not_resumed", async () => {
  const said =
    "Held by another build of Tervin. That build can go on with it; this one can only stop it. Stopping it from here loses what it printed since Tervin closed.";
  const read = vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([event("before", "2026-12-26T10:00:00Z")]));
  vi.spyOn(api, "threadsTakeBack").mockResolvedValue([told({ standing: "other_build", said, can_stop: true })]);
  const stop = vi.spyOn(api, "threadStop").mockResolvedValue({ kind: "none" } as api.WorktreeOutcome);
  vi.spyOn(api, "threadInfo").mockResolvedValue(null);
  await useWorkspace.getState().takeBackThreads();
  render(<ThreadsColumn />);
  expect(off(await menuItem("Resume"))).toBe(true);
  fireEvent.click(await menuItem("Kill"));
  expect(stop).not.toHaveBeenCalled();
  // What the press loses, in the question itself.
  await waitFor(() => expect(document.querySelector('[data-testid="threads-kill-confirm"]')?.parentElement?.textContent).toContain(said));
  fireEvent.click(await waitFor(() => {
    const found = [...document.querySelectorAll("button")].find((b) => b.textContent === t("thread.end"));
    if (!found) throw new Error("not asked");
    return found;
  }));
  await waitFor(() => expect(stop).toHaveBeenCalledWith(ID));
  await waitFor(() => expect(useWorkspace.getState().threads[ID]!.kept).toBeUndefined());
  await waitFor(() => expect(read).toHaveBeenCalled());
});

it("one_that_is_gone_is_offered_a_resume_once_the_host_put_its_record_back", async () => {
  useWorkspace.setState({ threads: { [ID]: row({ resumable: { can: false, why: "no record" } }) } });
  vi.spyOn(api, "threadsTakeBack").mockResolvedValue([told({ standing: "ended", can_resume: true })]);
  await useWorkspace.getState().takeBackThreads();
  expect(useWorkspace.getState().threads[ID]!.resumable).toEqual({ can: true });
});

it("events_from_before_the_quit_are_still_on_the_timeline_after_it", async () => {
  const before = event("before", "2026-12-26T10:00:00Z");
  const away = event("away", "2026-12-26T10:05:00Z");
  const read = vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([before]));
  // As the host does it: the session is announced and its events begin while the call is out.
  vi.spyOn(api, "threadsTakeBack").mockImplementation(async () => {
    const s = useWorkspace.getState();
    s.upsertThread(row({ profileId: "kept", state: "executing", storedOnly: false, interruptedByRestart: undefined }));
    s.appendThreadEvent(away);
    return [told({ standing: "back", said: "This agent went on while Tervin was closed.", can_stop: true })];
  });
  await useWorkspace.getState().takeBackThreads();
  expect(read).toHaveBeenCalledOnce();
  const { threads, notices } = useWorkspace.getState();
  expect(threads[ID]!.events.map((e) => e.id)).toEqual(["before", "away"]);
  expect(threads[ID]!.kept).toBeUndefined();
  expect(notices.join()).toContain("1 agent went on while Tervin was closed.");
});

it("an_agent_something_else_had_meanwhile_is_said_by_name", async () => {
  vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([]));
  vi.spyOn(api, "threadsTakeBack").mockResolvedValue([
    told({ standing: "back", said: "Something else took it over meanwhile.", others: true }),
  ]);
  await useWorkspace.getState().takeBackThreads();
  expect(useWorkspace.getState().notices.join()).toContain("tidy the README: Something else took it over");
});

it("a_look_that_failed_says_an_agent_may_still_be_running", async () => {
  vi.spyOn(api, "threadsTakeBack").mockRejectedValue(new Error("no permission"));
  await useWorkspace.getState().takeBackThreads();
  expect(useWorkspace.getState().notices.join()).toContain("one may still be running: no permission");
});

it("reads the list again for an agent that a command left while the window was opening", async () => {
  useWorkspace.setState({ threads: {} });
  vi.spyOn(api, "threadsTakeBack").mockResolvedValue([told()]);
  const recent = vi.fn(async () => useWorkspace.setState({ threads: { [ID]: row() } }));
  const before = useWorkspace.getState().loadRecentThreads;
  useWorkspace.setState({ loadRecentThreads: recent });
  await useWorkspace.getState().takeBackThreads();
  useWorkspace.setState({ loadRecentThreads: before });
  expect(recent).toHaveBeenCalledTimes(1);
  expect(useWorkspace.getState().threads[ID]!.kept?.said).toBe(LOST);
});
