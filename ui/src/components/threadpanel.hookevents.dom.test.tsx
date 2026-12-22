/**
 * @vitest-environment jsdom
 *
 * The events Tervin's own hook is registered on, drawn from the server's evidence.
 *
 * From Claude Code 2.1.325 Tervin registers six events (spec 029, review-gate D4). Each is
 * "registered, not consulted yet" until a valid call for it reaches Tervin's server, and
 * "fired" after, read from `tervin_hook_events[].fired` and from nothing else. The other
 * thing that looks like evidence is not: the runtime echoes a hook's command line only
 * when it blocked, so a Tervin hook that answered with silence leaves a `HookRun` with
 * `is_tervin: false` (review-gate F16). The `Stop` run below is the one recorded from
 * Claude Code 2.1.325 under Tervin's own settings file (spec 029 research R14).
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

/** The six, in the order the settings file registers them. */
const REGISTERED = [
  "PreToolUse",
  "PermissionRequest",
  "SubagentStart",
  "SubagentStop",
  "Stop",
  "TaskCompleted",
];

/** A silent Tervin `Stop`, as the runtime reported it: no command line, no stderr. */
const SILENT_STOP: api.HookRun = {
  name: "Stop",
  event: "Stop",
  exit_code: 0,
  outcome: "success",
  message: null,
  is_tervin: false,
};

function info(
  events: api.TervinHookEvent[],
  runs: api.HookRun[] = [],
): api.ThreadInfo {
  return {
    thread_id: "thr_hooks",
    profile_id: "p_claude",
    runtime_id: "claude",
    running: true,
    accepts_input: true,
    turn_active: false,
    capabilities: null,
    metadata: { hook_runs: runs, modes: [], tervin_hook_events: events },
    permissions: null,
    diagnostics: [],
  } as unknown as api.ThreadInfo;
}

function mount(threadInfo: api.ThreadInfo) {
  vi.spyOn(api, "threadInfo").mockResolvedValue(threadInfo);
  useWorkspace.setState({
    activeThreadId: "thr_hooks",
    threads: {
      thr_hooks: {
        id: "thr_hooks",
        profileId: "p_claude",
        runtimeId: "claude",
        title: "hooks",
        state: "idle",
        events: [],
        capabilities: null,
        // What a gated Claude session reports; the strip these rows sit in is drawn under it.
        permissions: {
          mode: "auto",
          tervin_can_intercept: true,
          explanation: "Tervin Rules gate this session through a PreToolUse hook.",
          denials: [],
        },
        paneId: null,
        info: threadInfo,
      } as unknown as ThreadView,
    },
  });
  return render(<ThreadPanel />);
}

/** Each drawn row as `event: state`, in order. */
function rows(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll("[data-testid='thread-hook-event']")).map((row) => {
    const [event, state] = Array.from(row.querySelectorAll("span")).map((s) => s.textContent);
    return `${event}: ${state}`;
  });
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    threads: {},
    activeThreadId: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    composerDrafts: {},
    queuedPrompts: {},
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
  });
});

describe("the events Tervin's hook is registered on", () => {
  it("the_hook_list_says_registered_not_consulted_until_an_event_fires", () => {
    const { container } = mount(info(REGISTERED.map((event) => ({ event, fired: false }))));
    expect(rows(container)).toEqual(
      REGISTERED.map((event) => `${event}: registered, not consulted yet`),
    );
  });

  it("the_hook_list_wraps_rather_than_taking_a_line_each_from_the_timeline", () => {
    const { container } = mount(info(REGISTERED.map((event) => ({ event, fired: false }))));
    const first = container.querySelector("[data-testid='thread-hook-event']")!;
    expect(first.parentElement!.className).toContain("flex-wrap");
    expect(first.parentElement!.children).toHaveLength(REGISTERED.length);
  });

  it("a_fired_event_is_marked_fired", () => {
    const { container } = mount(
      info(REGISTERED.map((event) => ({ event, fired: event === "PreToolUse" }))),
    );
    expect(rows(container)).toEqual(
      REGISTERED.map((event) =>
        event === "PreToolUse" ? "PreToolUse: fired" : `${event}: registered, not consulted yet`,
      ),
    );
  });

  it("an_event_the_server_saw_is_fired_though_its_hook_run_carries_no_tervin_marker", () => {
    const { container, getByText } = mount(
      info(
        REGISTERED.map((event) => ({ event, fired: event === "Stop" })),
        [SILENT_STOP],
      ),
    );
    expect(rows(container)).toContain("Stop: fired");
    // The run is counted without being claimed for anyone: the stream cannot tell a
    // silent Tervin run from a silent hook of the user's (review round 3, finding 1).
    getByText("1 hook run completed");
    expect(container.textContent).not.toContain("your hooks");
  });

  it("a_host_that_sent_no_hook_events_draws_no_rows", () => {
    // An older host, or a runtime Tervin registers nothing on: nothing to claim.
    const { container } = mount(info([]));
    expect(rows(container)).toEqual([]);
  });
});
