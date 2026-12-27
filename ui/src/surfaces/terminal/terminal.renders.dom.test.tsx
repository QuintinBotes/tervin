/**
 * @vitest-environment jsdom
 *
 * An agent's event is not a reason to draw a pane again (spec 037, User Story 9, scenario 4).
 *
 * A Thread streaming for hours appends an event every few hundred milliseconds, and the store
 * holds both. A surface that subscribes to the whole store re-renders on each one, and the
 * terminal surface draws every pane: so each event used to run every `TerminalPane`'s render,
 * which has nothing to show for an agent's message.
 *
 * Counted on the real component through the real store: `TerminalPane` is wrapped, not
 * replaced, so every pane is still the real one with its real terminal, and the wrapper only
 * counts the calls. Its own file because `vi.mock` applies to the whole file it is in.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../../app.harness";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

/** Renders of each pane, by the pane id the UI made. */
const renders = new Map<string, number>();

vi.mock("../../components/TerminalPane", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../components/TerminalPane")>();
  return {
    ...real,
    TerminalPane: (props: Parameters<typeof real.TerminalPane>[0]) => {
      renders.set(props.paneId, (renders.get(props.paneId) ?? 0) + 1);
      return real.TerminalPane(props);
    },
  };
});

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  // jsdom has no layout; the Thread column scrolls its newest row into view.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a pane and what a program puts on it", () => {
  it("a_badge_from_an_extension_is_in_its_header_and_renders_no_pane", async () => {
    const send = new Map<string, (now: api.ContributionsSnapshot) => void>();
    vi.spyOn(api, "on").mockImplementation(((event: string, handler: never) => {
      send.set(event, handler);
      return Promise.resolve(() => {});
    }) as typeof api.on);
    const { container } = await mountApp();
    const [id] = Object.keys(useWorkspace.getState().panes);
    act(() => useWorkspace.setState((s) => ({ panes: { ...s.panes, [id!]: { ...s.panes[id!]!, backendId: "host-1" } } })));
    renders.clear();
    const badge = { target: "host-1", text: "dev", tone: "neutral" as const };
    act(() =>
      send.get(api.EXTENSION_CONTRIBUTIONS_EVENT)!({
        seq: 1,
        groups: [{ sidecar: "dev.cluster", status: null, badges: [badge], rows: [], forms: [], ended: null }],
      }),
    );
    const head = container.querySelector(`[data-pane="${id}"] [data-testid="pane-head"]`);
    expect(head!.textContent).toContain("From the extension dev.cluster: dev");
    expect([...renders.values()]).toEqual([]);
  });
});

describe("a pane and an agent's event", () => {
  it("one_agent_event_renders_no_pane", async () => {
    await mountApp();
    act(() => {
      useWorkspace.getState().upsertThread({
        id: "thr_stream",
        profileId: "claude",
        runtimeId: "claude-code",
        title: "a long session",
        state: "reading",
        events: [],
        capabilities: null,
        permissions: null,
        info: null,
      });
    });
    const panes = Object.keys(useWorkspace.getState().panes);
    expect(panes.length, "the workspace opened no pane, so there is nothing to count").toBeGreaterThan(0);
    expect(
      panes.every((id) => (renders.get(id) ?? 0) > 0),
      "a pane was never drawn, so a count of zero below would prove nothing",
    ).toBe(true);

    renders.clear();
    act(() => {
      useWorkspace.getState().appendThreadEvent({
        id: "evt-stream-1",
        thread_id: "thr_stream",
        ts: "2026-11-16T09:00:00Z",
        agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "structured" },
        project: "/repo",
        cwd: "/repo",
        summary: "Reading the scanner",
        raw: null,
        links: [],
        payload: { type: "agent.message", text: "Reading the scanner." },
      });
    });

    // Not "at most once": nothing a pane draws comes from a Thread's events, so the claim
    // that holds is none. A pane that reads one later (a ring for a waiting Thread) does so
    // through its own selector, which answers the same for this event.
    expect(useWorkspace.getState().threads["thr_stream"]?.events).toHaveLength(1);
    for (const id of panes) {
      expect(renders.get(id) ?? 0, `pane ${id} was drawn again for an agent's message`).toBe(0);
    }
  });
});

// A `TerminalPane`'s cleanup closes its PTY, so a layout change that remounts one kills the
// program in it. The element is the evidence: React keeps it for a mount it kept.
describe("a pane and the columns around it", () => {
  it("no_column_or_tab_position_remounts_a_pane", async () => {
    await mountApp();
    const pane = document.querySelector("[data-pane]");
    expect(pane).not.toBeNull();
    const set = useWorkspace.getState().setAppearance;
    for (const change of [
      { explorerVisible: true },
      { explorerSide: "right" },
      { explorerSide: "left" },
      { explorerVisible: false },
      { tabBarPosition: "left" },
      { tabBarPosition: "right" },
      { tabBarPosition: "bottom" },
      { tabBarPosition: "top" },
    ] as const) {
      act(() => set(change));
      expect(document.querySelector("[data-pane]"), JSON.stringify(change)).toBe(pane);
    }
  });
});
