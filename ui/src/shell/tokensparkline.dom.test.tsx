/**
 * @vitest-environment jsdom
 *
 * The token line, and the absence that is the whole point of it.
 *
 * A sparkline in this bar says a runtime reported tokens. A flat line would say it reported
 * zero, and those are different facts about the world: a Claude Code hook reports no usage
 * at all, and a runtime can price the work in dollars without counting tokens. So the claim
 * under test is mostly negative: nothing running, nothing reported, one reading only, and
 * a finished Thread's history all draw no element.
 *
 * The series comes out of the store the way it does in the product, by appending real
 * `cost.updated` events through `appendThreadEvent`, rather than by writing `costPoints`
 * directly: the delta arithmetic is the half that can be wrong, and a test that set the
 * series by hand would be drawing a picture of its own fixture.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";
import { TokenSparkline } from "./TokenSparkline";

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_1",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "apply the pending migration",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
    ...over,
  };
}

/**
 * A `cost.updated` carrying exactly the fields a runtime reported and no others.
 *
 * `CostSnapshot` skips every field the runtime did not fill, so an absent figure is absent
 * from the JSON rather than null or zero. That is what makes "reported no tokens" a shape
 * this test can state.
 */
function costUpdated(threadId: string, snapshot: Record<string, number>): api.TervinEvent {
  return {
    id: `evt_${Math.random().toString(36).slice(2)}`,
    thread_id: threadId,
    ts: new Date().toISOString(),
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "1" },
    project: "proj",
    cwd: "/Users/dev/proj",
    summary: "Usage updated",
    raw: null,
    links: [],
    payload: { type: "cost.updated", snapshot },
  } as unknown as api.TervinEvent;
}

/** Report usage on a Thread, as the runtime does: cumulative totals, one per turn. */
function report(threadId: string, totals: number[]): void {
  act(() => {
    for (const total of totals) {
      useWorkspace.getState().appendThreadEvent(costUpdated(threadId, { input_tokens: total }));
    }
  });
}

function line(): SVGElement | null {
  const { container } = render(<TokenSparkline />);
  return container.querySelector("svg");
}

beforeEach(() => {
  useWorkspace.setState({ threads: {}, costPoints: {} });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the token sparkline", () => {
  it("draws_a_line_once_a_running_thread_has_reported_tokens_more_than_once", () => {
    useWorkspace.setState({ threads: { thr_1: thread() } });
    report("thr_1", [100, 260, 400]);

    const svg = line()!;
    expect(svg).not.toBeNull();
    // A path with real coordinates rather than the `M NaN NaN` a one-point series
    // produces, which draws nothing while looking like it drew something.
    expect(svg.querySelector("path")?.getAttribute("d")).toMatch(/^M[\d. ]+L/);
  });

  it("strokes_the_line_with_the_designs_two_stop_gradient_rather_than_a_flat_accent", () => {
    // The design strokes this line cyan to violet, and the product drew it flat because no
    // chrome writes a gradient a stroke can read. The mark had already answered that: a
    // `<linearGradient>` of two token stops declared inside the SVG. A blend on an idle
    // element would be the decoration decision 1 refuses, and this element is not idle:
    // there is no sparkline at all unless a running Thread is reporting tokens, which every
    // other test in this file is about.
    useWorkspace.setState({ threads: { thr_1: thread() } });
    report("thr_1", [100, 260, 400]);

    const svg = line()!;
    const stops = [...svg.querySelectorAll("linearGradient stop")];
    // Token references at both ends. A literal here would be a colour written into a
    // component, which is the one thing the design directory refuses outright.
    expect(stops.map((stop) => stop.getAttribute("stop-color"))).toEqual([
      "var(--tervin-role-coder)",
      "var(--tervin-accent)",
    ]);

    // And the line reads that definition rather than a colour of its own, matched against
    // the id the gradient actually declares: a stroke pointing at a paint server that is
    // not there paints nothing, and the line would simply vanish.
    const id = svg.querySelector("linearGradient")!.getAttribute("id");
    expect(id).toBeTruthy();
    expect(svg.querySelector("path")!.getAttribute("stroke")).toBe(`url(#${id})`);
  });

  it("gives_two_sparklines_on_one_page_a_paint_server_each", () => {
    // The id is per instance for a reason a single mounted component cannot show: a paint
    // server is addressed across the whole document, so two lines sharing one id means the
    // second definition answers for both.
    useWorkspace.setState({ threads: { thr_1: thread() } });
    report("thr_1", [100, 260, 400]);

    const { container } = render(
      <>
        <TokenSparkline />
        <TokenSparkline />
      </>,
    );
    const ids = [...container.querySelectorAll("linearGradient")].map((node) =>
      node.getAttribute("id"),
    );
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("draws_nothing_at_all_when_no_runtime_has_reported_tokens", () => {
    useWorkspace.setState({ threads: { thr_1: thread() } });

    // Not a flat line and not the words the Glow sparkline writes inside a chart: a field
    // with nothing behind it draws no element in this band.
    const { container } = render(<TokenSparkline />);
    expect(container.textContent).toBe("");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("draws_nothing_for_a_runtime_that_priced_the_work_without_counting_tokens", () => {
    useWorkspace.setState({ threads: { thr_1: thread() } });
    // Codex reports usage and Claude Code reports both; a snapshot with money and no token
    // field is the shape that must not become a series of zeroes.
    act(() =>
      useWorkspace.getState().appendThreadEvent(costUpdated("thr_1", { total_cost_usd: 0.42 })),
    );

    expect(useWorkspace.getState().costPoints.thr_1).toBeUndefined();
    expect(line()).toBeNull();
  });

  it("draws_nothing_from_a_single_reading", () => {
    useWorkspace.setState({ threads: { thr_1: thread() } });
    report("thr_1", [100]);

    expect(line()).toBeNull();
  });

  it("leaves_a_finished_threads_history_out_of_the_sum", () => {
    // What a Thread spent is history the moment it stops, and history belongs on a chart
    // with an axis rather than in a 40px mark that reads as "right now".
    useWorkspace.setState({ threads: { thr_1: thread({ state: "completed" }) } });
    report("thr_1", [100, 260, 400]);

    expect(useWorkspace.getState().costPoints.thr_1).toHaveLength(3);
    expect(line()).toBeNull();
  });

  it("forgets_a_threads_series_when_the_thread_itself_is_forgotten", async () => {
    // **A leak that was invisible by construction, which is the kind that survives a
    // review.** Every reader of `costPoints` starts from `threads` and looks the series up
    // by id, so an orphaned key draws nothing, changes nothing and shows up nowhere; a
    // window left open for a day forgetting Threads as it goes simply kept every one of
    // their series. Asserted on the store rather than through the component for the same
    // reason: there is nothing on screen that could ever have said so.
    useWorkspace.setState({ threads: { thr_1: thread() } });
    report("thr_1", [100, 260]);
    expect(useWorkspace.getState().costPoints.thr_1).toHaveLength(2);

    // The host answers with how many events it removed, which nothing here reads.
    vi.spyOn(api, "threadForget").mockResolvedValue(2);
    await act(async () => {
      await useWorkspace.getState().forgetThread("thr_1");
    });

    expect(useWorkspace.getState().costPoints).toEqual({});
  });

  it("keeps_a_series_that_a_failed_delete_put_its_thread_back_for", async () => {
    // The other half, and the reason the series is captured before the optimistic delete
    // rather than dropped outright: a row that comes back with no history behind it would
    // be a Thread quietly stripped of its measurements by a delete that did not happen.
    useWorkspace.setState({ threads: { thr_1: thread() } });
    report("thr_1", [100, 260]);

    vi.spyOn(api, "threadForget").mockRejectedValue(new Error("the database is locked"));
    await act(async () => {
      await useWorkspace.getState().forgetThread("thr_1");
    });

    expect(useWorkspace.getState().threads.thr_1).toBeTruthy();
    expect(useWorkspace.getState().costPoints.thr_1).toHaveLength(2);
  });

  it("keeps_deltas_rather_than_totals_and_bounds_them_at_sixty_points", () => {
    useWorkspace.setState({ threads: { thr_1: thread() } });
    // Cumulative totals climbing by a hundred each turn. The series is the rate, so every
    // point after the first is the same number.
    report(
      "thr_1",
      Array.from({ length: 70 }, (_, i) => (i + 1) * 100),
    );

    const points = useWorkspace.getState().costPoints.thr_1!;
    expect(points).toHaveLength(60);
    expect(points.every((point) => point.delta === 100)).toBe(true);
  });
});
