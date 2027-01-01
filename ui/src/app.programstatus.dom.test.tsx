/**
 * @vitest-environment jsdom
 *
 * A program's own status report (OSC 7501), from the event to the tab, the pane head and
 * the pane's spoken name.
 *
 * The claim under test is that the status is drawn as the program's word and never as
 * Tervin's: every place it appears says "reported by the program", it goes when the claim
 * stops standing, and it changes nothing about a Thread. The events are delivered to
 * whatever actually subscribed to `pane://program-status`, in the shape the host emits,
 * so a listener that stopped filtering on the backend's pane id fails here.
 *
 * Not covered here: the bytes becoming the event. `crates/terminal-core` parses them
 * through a real PTY, and the host's one `emit` between that and this has no test of its
 * own. Nor what any of it looks like: jsdom applies no stylesheet.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { threadsNeedingUser, useWorkspace, type Pane, type ThreadView } from "./lib/store";

let listeners: Map<string, Set<(payload: unknown) => void>>;
let spawned: number;

const FIRST_BACKEND = "backend-.";
const PROVENANCE = "reported by the program";
const STATES = ["idle", "working", "done", "blocked", "error"] as const;
type State = (typeof STATES)[number];

function backend(): void {
  listeners = new Map();
  spawned = 0;
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    spawned += 1;
    return {
      pane_id: `backend-${request.cwd ?? ""}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
}

async function settle(ticks = 4): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
  await settle();
}

const reported = (state: State, paneId = FIRST_BACKEND) =>
  emit("pane://program-status", {
    paneId,
    change: { change: "reported", status: { state } },
  } satisfies api.PaneProgramStatusEvent);

async function panesReady(count: number): Promise<void> {
  for (let i = 0; i < 60 && spawned < count; i++) await settle(1);
  if (spawned < count) throw new Error(`only ${spawned} of ${count} panes called pty_spawn`);
  await settle();
}

/** Split, so each pane draws its head. Returns the first pane's id, which has the keyboard. */
async function splitInTwo(): Promise<string> {
  await panesReady(1);
  const second: Pane = {
    id: "pane-/split",
    title: "Shell",
    cwd: "/split",
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
  await act(async () => useWorkspace.getState().splitFocusedPane("row", second));
  await panesReady(2);
  const first = Object.values(useWorkspace.getState().panes).find((p) => p.cwd === ".")!;
  await act(async () => useWorkspace.getState().setActivePane(first.id));
  return first.id;
}

function strip(container: HTMLElement): string {
  const list = container.querySelector('[data-testid="surface-area"] [role="tablist"]');
  if (!list) throw new Error("no tab strip on screen");
  return list.textContent ?? "";
}

function head(container: HTMLElement, paneId: string): string {
  const pane = container.querySelector(`[data-pane="${paneId}"] [data-testid="pane-head"]`);
  if (!pane) throw new Error(`pane ${paneId} draws no head`);
  return pane.textContent ?? "";
}

/** What a screen reader is given as the pane's name. */
function spokenName(container: HTMLElement, paneId: string): string {
  return container
    .querySelector(`[data-pane="${paneId}"]`)!
    .getAttribute("aria-labelledby")!
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});

afterEach(cleanup);

describe("a program's reported status on the pane and its tab", () => {
  it("a_reported_status_is_drawn_with_the_words_reported_by_the_program", async () => {
    backend();
    const { container } = await mountApp();
    const first = await splitInTwo();
    expect(strip(container)).not.toContain(PROVENANCE);

    await reported("working");

    expect(strip(container)).toContain(`working · ${PROVENANCE}`);
    expect(head(container, first)).toContain(`working · ${PROVENANCE}`);
    // The pane beside it reported nothing and says nothing.
    expect(head(container, "pane-/split")).not.toContain(PROVENANCE);
  });

  it("the_session_codex_has_open_is_saved_with_its_pane_and_taken_back_when_it_is_not_known", async () => {
    backend();
    const saved = vi.spyOn(api, "workspaceSave").mockResolvedValue(undefined);
    await mountApp();
    const first = await splitInTwo();
    const session = "01a2c348-1977-7d83-9e15-43e4abe913f6";
    const kept = () => {
      const json = saved.mock.lastCall?.[2];
      const panes = json ? (JSON.parse(json) as { panes: { id: string; agentSession?: unknown }[] }).panes : [];
      return panes.filter((pane) => pane.agentSession).map((pane) => [pane.id, pane.agentSession]);
    };

    await emit("pane://codex-sessions", { [FIRST_BACKEND]: session, "backend-/split": null, elsewhere: session });
    // With no split, folder or output to save it for.
    await vi.waitFor(() => expect(kept()).toEqual([[first, { runtimeId: "codex", sessionId: session, open: true }]]), 5000);

    // A pane the host did not look at keeps what was last seen of it.
    await emit("pane://codex-sessions", { "backend-/split": null });
    expect(useWorkspace.getState().panes[first]?.codexSession).toBe(session);

    // As after /new.
    await emit("pane://codex-sessions", { [FIRST_BACKEND]: null, "backend-/split": null });
    await vi.waitFor(() => expect(kept()).toEqual([]), 5000);
  });

  it("an_agent_tervin_paused_is_said_on_its_pane_its_tab_and_in_its_name_until_it_goes_on", async () => {
    backend();
    const looked = vi.spyOn(api, "paneLookedAt").mockResolvedValue(undefined);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const { container } = await mountApp();
    const first = await splitInTwo();
    // The host lets one go on by this: it is told where the keyboard is, and that it left.
    expect(looked).toHaveBeenLastCalledWith(FIRST_BACKEND);
    vi.mocked(document.hasFocus).mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event("blur")));
    expect(looked).toHaveBeenLastCalledWith(null);

    const paused = (value: boolean) =>
      emit("pane://agent-paused", { paneId: FIRST_BACKEND, paused: value } satisfies api.PaneAgentPausedEvent);
    await paused(true);
    expect(strip(container)).toContain("paused by Tervin");
    expect(head(container, first)).toContain("paused by Tervin");
    expect(spokenName(container, first)).toContain("It goes on when you click here or type");
    expect(head(container, "pane-/split")).not.toContain("paused");

    await paused(false);
    expect(strip(container)).not.toContain("paused");
    expect(head(container, first)).not.toContain("paused");
  });

  it("every_reported_state_is_drawn_in_words", async () => {
    backend();
    const { container } = await mountApp();
    const first = await splitInTwo();

    for (const state of STATES) {
      await reported(state);
      expect(strip(container), state).toContain(`${state} · ${PROVENANCE}`);
      expect(head(container, first), state).toContain(`${state} · ${PROVENANCE}`);
      // One at a time: the report replaced the one before it.
      expect(strip(container).split(PROVENANCE)).toHaveLength(2);
    }
  });

  it("a_report_named_for_another_pane_changes_nothing_here", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await reported("blocked", "backend-some-other-pane");

    expect(strip(container)).not.toContain(PROVENANCE);
    expect(Object.values(useWorkspace.getState().panes).some((p) => p.programStatus)).toBe(false);
  });

  it("a_report_withdrawn_by_the_program_removes_the_label", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await reported("working");
    expect(strip(container)).toContain(PROVENANCE);

    await emit("pane://program-status", {
      paneId: FIRST_BACKEND,
      change: { change: "withdrawn" },
    } satisfies api.PaneProgramStatusEvent);

    expect(strip(container)).not.toContain(PROVENANCE);
  });

  it("a_shell_prompt_ends_a_report_the_program_never_withdrew", async () => {
    // A program killed while it says it is blocked never reports again. The shell's next
    // prompt is the event that ends the claim, and it leaves a `done` to be found.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    const prompt = () =>
      emit("pane://program-status", {
        paneId: FIRST_BACKEND,
        change: { change: "prompt_started" },
      } satisfies api.PaneProgramStatusEvent);

    await reported("blocked");
    await prompt();
    expect(strip(container)).not.toContain(PROVENANCE);

    await reported("done");
    await prompt();
    expect(strip(container)).toContain(`done · ${PROVENANCE}`);
  });

  it("the_status_goes_when_the_process_ends", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await reported("working");
    expect(strip(container)).toContain(PROVENANCE);

    await emit("pane://exited", { paneId: FIRST_BACKEND, exitCode: 0 });

    expect(strip(container)).not.toContain(PROVENANCE);
  });

  it("a_lost_supervisor_removes_the_status_and_says_nothing_finished", async () => {
    backend();
    const { container } = await mountApp();
    const first = await splitInTwo();
    await reported("working");
    expect(strip(container)).toContain(PROVENANCE);

    await emit("pane://supervisor-lost", {
      pane_id: FIRST_BACKEND,
      reason: "the daemon went away",
    });

    // Nothing was observed, so nothing is said: not the claim that stood, and not the
    // word a finished program would have used.
    for (const text of [strip(container), head(container, first)]) {
      expect(text).not.toContain(PROVENANCE);
      expect(text).not.toMatch(/\bdone\b/);
    }
  });
});

describe("what a reported status is not", () => {
  it("a_reported_status_changes_no_thread_state", async () => {
    backend();
    await mountApp();
    const first = await splitInTwo();
    const thread: ThreadView = {
      id: "thr_editing",
      profileId: "profile_1",
      runtimeId: "claude-code",
      title: "Rebuild the index",
      state: "editing",
      events: [],
      capabilities: null,
      permissions: null,
      info: null,
      paneId: null,
      windowPaneId: first,
    };
    await act(async () => useWorkspace.setState({ threads: { [thread.id]: thread } }));
    const before = useWorkspace.getState().threads;
    const waiting = threadsNeedingUser(useWorkspace.getState()).length;

    for (const state of STATES) await reported(state);

    // The same object, not an equal one: no report wrote to the Threads at all, which is
    // what the Agents surface's rows and the top bar's waiting count are drawn from.
    expect(useWorkspace.getState().threads).toBe(before);
    expect(useWorkspace.getState().threads[thread.id]).toBe(thread);
    expect(threadsNeedingUser(useWorkspace.getState())).toHaveLength(waiting);
  });

  it("a_reported_failure_is_stated_in_words_and_not_by_colour_alone", async () => {
    backend();
    const { container } = await mountApp();
    const first = await splitInTwo();

    await reported("error");

    for (const text of [strip(container), head(container, first)]) {
      expect(text).toContain("[✗] error");
      expect(text).toContain(PROVENANCE);
    }
  });

  it("a_screen_reader_entering_the_pane_hears_the_state_and_who_reported_it", async () => {
    backend();
    const { container } = await mountApp();
    const first = await splitInTwo();
    expect(spokenName(container, first)).not.toContain(PROVENANCE);

    await reported("working");

    // On the pane with the keyboard too: this is what the pane is, not a call for someone.
    expect(spokenName(container, first)).toContain("working");
    expect(spokenName(container, first)).toContain(PROVENANCE);
  });

  it("no_glow_and_no_loop_is_drawn_for_a_report_that_is_not_working", async () => {
    // Held by construction, for every state: the label is plain text. No stylesheet has a
    // rule keyed on it, and the element carries no class or inline style that an
    // animation, a gradient or a glow could be hung from.
    const css = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? css(join(dir, entry.name))
          : entry.name.endsWith(".css")
            ? [join(dir, entry.name)]
            : [],
      );
    const sheets = css(join(process.cwd(), "ui/src"));
    expect(sheets.length).toBeGreaterThan(0);
    for (const sheet of sheets) {
      expect(readFileSync(sheet, "utf8"), sheet).not.toContain("program-status");
    }

    backend();
    const { container } = await mountApp();
    await splitInTwo();
    for (const state of ["idle", "done"] as const) {
      await reported(state);
      const labels = [...container.querySelectorAll("[data-program-status]")];
      expect(labels.length, state).toBe(2);
      for (const label of labels) {
        expect(label.getAttribute("data-program-status")).toBe(state);
        expect([...label.classList].filter((c) => c !== "text-muted-foreground")).toEqual([]);
        expect(label.getAttribute("style") ?? "").not.toMatch(/animation|shadow|gradient/);
      }
    }
  });
});
