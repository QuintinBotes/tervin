/**
 * @vitest-environment jsdom
 *
 * What the Thread panel says of events it does not show, and how it gets them (spec 037 US9).
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";
import { storedPage } from "../storedpage.harness";
import { ThreadPanel } from "./ThreadPanel";

const event = (id: string, type = "agent.message"): api.TervinEvent =>
  ({ id, thread_id: "thr_long", ts: "2026-12-22T09:00:00Z", summary: `row ${id}`, payload: { type, text: id } }) as unknown as api.TervinEvent;

function show(events: api.TervinEvent[], extra: Partial<ThreadView> = {}) {
  useWorkspace.setState({
    activeThreadId: "thr_long",
    threads: {
      thr_long: {
        id: "thr_long",
        profileId: "p",
        runtimeId: "codex",
        title: "long",
        state: "idle",
        events,
        capabilities: null,
        permissions: null,
        paneId: null,
        info: null,
        ...extra,
      } as unknown as ThreadView,
    },
  });
  render(<ThreadPanel />);
}

const rows = () =>
  [...document.querySelectorAll('[data-testid="thread-event"]')].map((row) => /row (\S+)/.exec(row.textContent ?? "")?.[1]);
const line = () => screen.queryByTestId("thread-earlier")?.textContent ?? null;
const press = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: "Show earlier events" })));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  useWorkspace.setState({ notices: [] });
  vi.spyOn(api, "threadInfo").mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a Thread longer than what is held", () => {
  it("the_panel_says_how_many_earlier_events_it_does_not_show", () => {
    show([event("e4")], { eventsOmitted: 1200, eventsBefore: "e4" });
    expect(line()).toContain("1,200 earlier events are not shown.");
  });

  it("the_panel_says_how_many_stored_events_could_not_be_read", () => {
    show([event("e4")], { eventsUnreadable: 2 });
    expect(line()).toBe("2 stored events could not be read.");
  });

  it("the_panel_says_nothing_of_coverage_when_it_holds_the_whole_stored_thread", () => {
    show([event("e4")], { eventsOmitted: 0, eventsBefore: null, eventsUnreadable: 0 });
    expect(line()).toBeNull();
  });

  it("asking_for_earlier_events_loads_the_page_above_and_says_when_there_are_no_more", async () => {
    // e1 to e6 are stored; e2 is a plan, which is held whatever its age.
    const read = vi
      .spyOn(api, "threadEvents")
      .mockResolvedValueOnce(storedPage([event("e3"), event("e4")], { before: "e3" }))
      .mockResolvedValueOnce(storedPage([event("e1"), event("e2", "plan.proposed")], { unreadable: 1 }));
    show([event("e2", "plan.proposed"), event("e5"), event("e6")], { eventsOmitted: 3, eventsBefore: "e5" });
    expect(rows()).toEqual(["e2", "e5", "e6"]);

    await press();
    expect(read).toHaveBeenLastCalledWith("thr_long", 500, [], "e5");
    expect(rows()).toEqual(["e2", "e3", "e4", "e5", "e6"]);
    expect(line()).toContain("1 earlier event is not shown.");

    await press();
    expect(read).toHaveBeenLastCalledWith("thr_long", 500, [], "e3");
    expect(rows()).toEqual(["e1", "e2", "e3", "e4", "e5", "e6"]);
    expect(line()).toBe("There are no earlier events. 1 stored event could not be read.");
    // The store holds what it held: what was asked for is this panel's alone.
    expect(useWorkspace.getState().threads.thr_long!.events).toHaveLength(3);
  });

  it("events_left_out_while_earlier_ones_are_open_leave_no_gap_until_none_of_them_are_held", async () => {
    vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([event("e1")]));
    show([event("e2"), event("e3")], { eventsOmitted: 1, eventsBefore: "e2" });
    await press();
    const now = (events: api.TervinEvent[], eventsOmitted: number, eventsBefore: string) =>
      act(() =>
        useWorkspace.setState((s) => ({
          threads: { thr_long: { ...s.threads.thr_long!, events, eventsOmitted, eventsBefore } },
        })),
      );
    // A live event arrives and the cap leaves e2 out of the store.
    now([event("e3"), event("e4")], 2, "e3");
    expect(rows()).toEqual(["e1", "e2", "e3", "e4"]);
    expect(line()).toBe("There are no earlier events.");
    // Now what was left out runs past what this panel copied, so it says so instead.
    now([event("e5"), event("e6")], 4, "e5");
    expect(rows()).toEqual(["e5", "e6"]);
    expect(line()).toContain("4 earlier events are not shown.");
  });

  it("earlier_events_that_cannot_be_read_say_why_and_can_be_asked_for_again", async () => {
    vi.spyOn(api, "threadEvents").mockRejectedValue(new Error("that event is no longer stored"));
    show([event("e5")], { eventsOmitted: 3, eventsBefore: "e5" });
    await press();
    expect(useWorkspace.getState().notices.join(" ")).toContain("that event is no longer stored");
    expect(rows()).toEqual(["e5"]);
    expect(screen.getByRole("button", { name: "Show earlier events" })).toHaveProperty("disabled", false);
  });

  it("a_row_that_could_not_be_read_is_not_also_counted_as_not_shown", async () => {
    vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([event("e3")], { unreadable: 1, before: "e3" }));
    show([event("e5")], { eventsOmitted: 4, eventsBefore: "e5" });
    await press();
    expect(line()).toContain("2 earlier events are not shown. 1 stored event could not be read.");
  });

  it("one_press_goes_on_past_events_that_are_held_already", async () => {
    const read = vi
      .spyOn(api, "threadEvents")
      .mockResolvedValueOnce(storedPage([event("e2", "tool.requested"), event("e3", "tool.requested")], { before: "e2" }))
      .mockResolvedValueOnce(storedPage([event("e1")]));
    show([event("e2", "tool.requested"), event("e3", "tool.requested"), event("e4")], {
      eventsOmitted: 1,
      eventsBefore: "e4",
    });
    await press();
    expect(read).toHaveBeenCalledTimes(2);
    expect(rows()).toEqual(["e1", "e2", "e3", "e4"]);
  });

  it("older_events_are_reached_past_newest_ones_nobody_can_read", async () => {
    const read = vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([event("e1"), event("e2")]));
    show([event("e1")], { eventsOmitted: 1, eventsBefore: "e_unreadable", eventsUnreadable: 2 });
    await press();
    expect(read).toHaveBeenLastCalledWith("thr_long", 500, [], "e_unreadable");
    expect(rows()).toEqual(["e1", "e2"]);
  });

  it("the_reasoning_meter_does_not_come_back_when_what_ended_it_is_left_out", () => {
    const beat = { ...event("beat", "reasoning.progress"), payload: { type: "reasoning.progress", estimated_tokens: 40 } };
    show([beat, event("e9", "command.output")]);
    expect(screen.queryByTestId("thread-reasoning-meter")).not.toBeNull();
    cleanup();
    show([beat, event("e9", "command.output")], { eventsOmitted: 1, eventsBefore: "e9" });
    expect(screen.queryByTestId("thread-reasoning-meter")).toBeNull();
  });
});
