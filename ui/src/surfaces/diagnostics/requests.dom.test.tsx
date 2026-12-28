/**
 * @vitest-environment jsdom
 *
 * The requests Tervin made, as Diagnostics lists them (#1019). What gets a row, and that none holds
 * more than a host, is held in `crates/tervin-app/tests/nothing_leaves_this_machine.rs`.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as api from "../../lib/api";
import * as cover from "../../lib/cover";
import { useWorkspace } from "../../lib/store";
import { DebugSurface } from "./DebugSurface";

const row = (id: number, over: Partial<api.RequestRow>): api.RequestRow => ({
  id, at: "2026-12-28T09:00:00Z", feature: "model_endpoint", to: "https://models.example:443",
  by: { kind: "tervin" }, ended: "answered", sent: 120, received: 4096, ...over,
});

let answer: api.Requests | Error;
const scrolled = vi.fn();
beforeEach(() => {
  scrolled.mockReset();
  Element.prototype.scrollIntoView = scrolled;
  Element.prototype.hasPointerCapture = () => false;
  answer = {
    kept: 200,
    features: [
      { feature: "model_endpoint", label: "Model endpoints", gone: 0 },
      { feature: "git_push", label: "Git push", gone: 3 },
      { feature: "orbit", label: "Orbit", gone: 0 },
    ],
    requests: [
      row(4, { ended: "no_connection", sent: 0, received: 0 }),
      row(3, { feature: "orbit", to: null, by: { kind: "program", name: "orbit" }, ended: "asked", sent: null, received: null }),
      row(2, { feature: "git_push", to: "ssh://github.com", by: { kind: "program", name: "git" }, ended: "asked", sent: null, received: null }),
      row(1, {}),
    ],
  };
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string) => command !== "requests_read" ? Promise.reject(new Error(`unstubbed command: ${command}`))
      : answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
  };
  useWorkspace.setState({ surface: "diagnostics", panes: {}, environment: null, tasks: [], wantedRequests: false });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

const card = () => screen.getByTestId("diagnostics-requests");
const rows = () => screen.queryAllByTestId("request-row").map((each) => [...each.children].map((cell) => cell.textContent));
async function choose(label: string) {
  fireEvent.click(within(card()).getByRole("combobox", { name: "Show requests for" }));
  const row = await screen.findByRole("option", { name: label });
  // Base UI commits a row on a click that follows a pointer press on the same row.
  fireEvent.pointerDown(row);
  fireEvent.click(row);
}

describe("the requests Tervin made", () => {
  it("a_program_tervin_asked_is_never_drawn_as_a_request_it_saw_or_counted", async () => {
    render(<DebugSurface />);
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(rows().map((cells) => cells.slice(1))).toEqual([
      ["Model endpoints", "https://models.example:443", "no connection", "0", "0"],
      ["Orbit", "asked orbit; Tervin does not know which host it reached, if any", "not seen by Tervin", "not counted", "not counted"],
      ["Git push", "asked git to reach ssh://github.com", "not seen by Tervin", "not counted", "not counted"],
      ["Model endpoints", "https://models.example:443", "answered", "120", "4096"],
    ]);
    expect(card().textContent).toContain("what agents, shells and the programs Tervin asks send by themselves");
    expect(screen.getByTestId("requests-gone").textContent).toContain("Git push: 3 older requests are no longer listed");
  });

  it("the_filter_and_the_copy_are_of_the_same_rows", async () => {
    const copied = vi.spyOn(cover, "copyText").mockResolvedValue(true);
    render(<DebugSurface />);
    await waitFor(() => expect(rows()).toHaveLength(4));
    await choose("Git push");
    await waitFor(() => expect(rows()).toHaveLength(1));
    fireEvent.click(within(card()).getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(card().textContent).toContain("Copied 1 request."));
    const lines = copied.mock.calls[0]![0].split("\n");
    expect(lines).toEqual([
      "When\tFor\tWhere to\tHow it ended\tBytes sent\tBytes read",
      "2026-12-28T09:00:00Z\tGit push\tasked git to reach ssh://github.com\tnot seen by Tervin\tnot counted\tnot counted",
    ]);
  });

  it("rows_that_are_not_drawn_are_counted_and_a_list_that_cannot_be_read_says_so", async () => {
    answer = { ...(answer as api.Requests), requests: Array.from({ length: 205 }, (_, i) => row(205 - i, {})) };
    render(<DebugSurface />);
    await waitFor(() => expect(rows()).toHaveLength(200));
    expect(card().textContent).toContain("The newest 200 of 205.");

    answer = new Error("no answer");
    fireEvent.click(within(card()).getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(card().textContent).toContain("The requests could not be read: no answer"));
    // Never the sentence that says nothing was sent.
    expect(card().textContent).not.toContain("sent nothing");
  });

  it("asking_for_the_group_reads_it_again_and_brings_it_into_view_once", async () => {
    const all = answer as api.Requests;
    answer = { ...all, requests: [] };
    render(<DebugSurface />);
    await waitFor(() => expect(card().textContent).toContain("sent nothing"));
    answer = all;
    act(() => useWorkspace.getState().showRequests());
    await waitFor(() => expect(document.activeElement).toBe(card()));
    expect(scrolled).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(useWorkspace.getState()).toMatchObject({ surface: "diagnostics", wantedRequests: false });
  });
});
