/**
 * @vitest-environment jsdom
 *
 * A Board launch returns a Task, so its Thread reaches the window through the host's
 * announcement. Drive the real App subscriptions and store; only the absent Tauri
 * boundary is supplied here. This does not claim to launch a desktop agent in jsdom.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";

const THREAD = "thr_board_launch";
const CWD = "/worktrees/thr_board_launch";
let listeners: Map<string, Set<(payload: unknown) => void>>;

function launched(): api.ThreadLaunched {
  return {
    thread_id: THREAD,
    profile_id: "claude-work",
    runtime_id: "claude-code",
    task_title: "TERV-12: Compose the launch",
    cwd: CWD,
    placement: {
      kind: "isolated",
      tier: "worktree" as const,
      worktree: { path: CWD, cwd: CWD, repo: "/project", branch: "tervin/TERV-12" },
    },
    attachment_notices: [],
    capabilities: {
      tier: "structured",
      plan_mode: { level: "unknown" },
      resume: { level: "supported" },
      fork: { level: "unknown" }, hold: { level: "unknown" }, compact: { level: "unknown" },
      tool_events: { level: "supported" },
      file_edits: { level: "supported" },
      native_permission_bridge: { level: "supported" },
      mcp: { level: "unknown" },
      hooks: { level: "unknown" },
      subagents: { level: "unknown" },
      reasoning_text: { level: "unknown" },
      image_input: { level: "unknown" },
      cost_reporting: { level: "unknown" },
      model_selection: { level: "supported" },
      remote_execution: { level: "unknown" },
      multi_turn: { level: "supported" },
      concurrent_turns: { level: "supported" },
      steer: { level: "unknown" },
      channel_relay: { level: "unknown" },
      skills: { level: "unknown" },
      interrupt: { level: "supported" },
    },
    permissions: {
      mode: "default",
      tervin_can_intercept: true,
      explanation: "The running runtime consults Tervin before acting.",
      denials: [],
    },
  };
}

function event(id: string, type: string): api.TervinEvent {
  return {
    id,
    thread_id: THREAD,
    ts: "2026-09-16T09:00:00Z",
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "structured" },
    project: "project",
    cwd: CWD,
    summary: type,
    raw: null,
    links: [],
    payload: { type },
  };
}

async function emit(name: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(name) ?? []) handler(payload);
  });
}

beforeAll(() => {
  installBrowserGaps();
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  useWorkspace.setState({ heldThreadEvents: {}, queuedPrompts: {} });
  listeners = new Map();
  vi.spyOn(api, "on").mockImplementation((name, handler) => {
    const handlers = listeners.get(name) ?? new Set();
    handlers.add(handler as (payload: unknown) => void);
    listeners.set(name, handlers);
    return Promise.resolve(() => handlers.delete(handler as (payload: unknown) => void));
  });
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-tasklaunch",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "threadInfo").mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a Thread feed the host refuses to subscribe (#396)", () => {
  it("says_so_once_and_offers_a_reload", async () => {
    vi.mocked(api.on).mockImplementation((name, _handler, onFailed) => {
      if (name.startsWith("thread://")) onFailed?.();
      return Promise.resolve(() => {});
    });
    await mountApp();

    const said = useWorkspace.getState().toasts.filter((toast) => toast.action?.label === "Reload");
    expect(said).toHaveLength(1);
    expect(said[0]!.tone).toBe("bad");
  });
});

describe("a Task's launched Thread reaching the window", () => {
  it("registers_the_announced_runtime_with_its_capabilities_and_worktree", async () => {
    await mountApp();
    const payload = launched();
    await emit("thread://launched", payload);

    const thread = useWorkspace.getState().threads[THREAD];
    expect(thread, "the host announcement must create a managed Thread").toBeDefined();
    if (!thread) throw new Error("the announced Thread is missing");
    expect(thread).toMatchObject({
      id: THREAD,
      profileId: payload.profile_id,
      runtimeId: payload.runtime_id,
      title: payload.task_title,
      state: "starting",
      capabilities: payload.capabilities,
      permissions: payload.permissions,
      placement: payload.placement,
    });
    expect(thread.placement?.kind).toBe("isolated");
    if (thread.placement?.kind === "isolated") {
      expect(thread.placement.worktree.cwd).toBe(payload.cwd);
    }
    expect(thread.paneId).toBeFalsy();
    expect(thread.storedOnly).toBeFalsy();
    expect(thread.interruptedByRestart).toBeUndefined();
    expect(api.threadInfo).toHaveBeenCalledWith(THREAD);
  });

  it("keeps_early_and_late_events_and_never_restarts_a_completed_thread_on_registration", async () => {
    await mountApp();
    const early = event("evt_early", "thread.started");
    const late = event("evt_late", "thread.completed");
    await emit("thread://event", early);
    await emit("thread://state", { threadId: THREAD, state: "completed" });
    expect(useWorkspace.getState().threads[THREAD]).toBeUndefined();
    expect(useWorkspace.getState().heldThreadEvents[THREAD]?.state).toBe("completed");

    await emit("thread://launched", launched());
    expect(useWorkspace.getState().threads[THREAD]?.state).toBe("completed");
    await emit("thread://event", late);
    await emit("thread://launched", launched());
    const thread = useWorkspace.getState().threads[THREAD];
    if (!thread) throw new Error("the announced Thread is missing");
    expect(thread.events.map((entry) => entry.id)).toEqual([early.id, late.id]);
    expect(thread.state, "a repeated launch announcement must not overwrite completion").toBe(
      "completed",
    );
    expect(useWorkspace.getState().heldThreadEvents[THREAD]).toBeUndefined();
  });

  it("a_second_registration_keeps_the_registrys_newer_answer", async () => {
    // #397. The answer `thread_info` gave after the first registration is newer than the
    // launch-time values a second registration of the same launch carries.
    const payload = launched();
    const answered = { ...payload.permissions, mode: "plan" };
    const info = {
      thread_id: THREAD,
      profile_id: payload.profile_id,
      runtime_id: payload.runtime_id,
      running: true,
      capabilities: payload.capabilities,
      permissions: answered,
    } as unknown as api.ThreadInfo;
    vi.mocked(api.threadInfo).mockResolvedValue(info);
    await mountApp();
    await emit("thread://launched", payload);
    await vi.waitFor(() => expect(useWorkspace.getState().threads[THREAD]?.info).toBe(info));

    vi.mocked(api.threadInfo).mockReturnValue(new Promise(() => {}));
    await emit("thread://launched", launched());
    const thread = useWorkspace.getState().threads[THREAD]!;
    expect(thread.info).toBe(info);
    expect(thread.permissions?.mode).toBe("plan");
  });

  it("replaces_a_disk_snapshot_with_the_hosts_observed_live_session", async () => {
    await mountApp();
    const payload = launched();
    act(() => {
      useWorkspace.getState().upsertThread({
        id: THREAD,
        profileId: "",
        runtimeId: payload.runtime_id,
        title: payload.task_title,
        state: "interrupted",
        events: [],
        capabilities: null,
        permissions: null,
        info: null,
        storedOnly: true,
        interruptedByRestart: { wasDoing: "executing", cwd: CWD },
      });
    });
    expect(useWorkspace.getState().threads[THREAD]?.interruptedByRestart).toBeDefined();
    await emit("thread://launched", payload);

    expect(useWorkspace.getState().threads[THREAD]).toMatchObject({
      state: "starting",
      storedOnly: false,
      capabilities: payload.capabilities,
      placement: payload.placement,
    });
    expect(useWorkspace.getState().threads[THREAD]?.interruptedByRestart).toBeUndefined();
  });

  it("registers_a_fork_as_idle_and_under_its_parent_because_nothing_was_sent_to_it", async () => {
    await mountApp();
    await emit("thread://launched", { ...launched(), state: "idle", parent: "thr_parent", on_task: false });
    expect(useWorkspace.getState().threads[THREAD]).toMatchObject({
      state: "idle",
      parentId: "thr_parent",
      onTask: false,
    });
  });
});
