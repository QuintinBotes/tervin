/**
 * @vitest-environment jsdom
 *
 * Proofmesh's staleness and its watch sidecar (#343): the host's line is drawn as it is, the
 * sidecar shows its whole command line and memory budget before it is started, and it starts
 * and stops only on a press. The host side is tested in `proofmesh_watch.rs`.
 */

import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../lib/api";
import { ProofmeshFresh } from "./ProofmeshFresh";

const FRESH = (over: Partial<api.ProofmeshFreshness["watch"]> = {}, line = "Proofmesh: 1 commit behind (snapshot at 0123456)."): api.ProofmeshFreshness => ({
  project: "/code/app",
  state: "behind",
  line,
  watch: {
    command: "/opt/bin/proofmesh watch repo_a",
    running: false,
    note: "Off. Tervin does not keep this project's snapshot fresh until you start it.",
    last: null,
    budget: "Each index it runs may hold up to 24 GB per language adapter.",
    ...over,
  },
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const flush = () => act(async () => { await Promise.resolve(); });

it("draws_the_staleness_and_the_sidecars_command_and_budget_and_starts_nothing_unpressed", async () => {
  vi.spyOn(api, "proofmeshFreshness").mockResolvedValue(FRESH());
  const start = vi.spyOn(api, "proofmeshWatchStart");
  render(<ProofmeshFresh />);
  await flush();
  const box = screen.getByTestId("proofmesh-fresh").textContent!;
  expect(box).toContain("Proofmesh: 1 commit behind (snapshot at 0123456).");
  expect(box).toContain("Runs: /opt/bin/proofmesh watch repo_a");
  expect(box).toContain("24 GB");
  expect(start).not.toHaveBeenCalled();
});

it("a_press_starts_the_watch_and_a_second_stops_it", async () => {
  vi.spyOn(api, "proofmeshFreshness").mockResolvedValue(FRESH());
  const start = vi.spyOn(api, "proofmeshWatchStart").mockResolvedValue(
    FRESH({ running: true, note: "Running: it indexes again when the working tree changes.", last: "current snap_1" }, "Proofmesh: current at 0123456."),
  );
  const stop = vi.spyOn(api, "proofmeshWatchStop").mockResolvedValue(FRESH({ note: "Stopped by you." }));
  render(<ProofmeshFresh />);
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Keep it fresh" }));
  await flush();
  expect(start).toHaveBeenCalledWith("/code/app");
  const box = screen.getByTestId("proofmesh-fresh").textContent!;
  expect(box).toContain("Proofmesh: current at 0123456.");
  expect(box).toContain("Proofmesh said: current snap_1");
  fireEvent.click(screen.getByRole("button", { name: "Stop keeping it fresh" }));
  await flush();
  expect(stop).toHaveBeenCalledOnce();
  expect(screen.getByTestId("proofmesh-fresh").textContent).toContain("Stopped by you.");
});

it("a_refused_start_says_why_and_a_project_proofmesh_does_not_know_cannot_be_started", async () => {
  vi.spyOn(api, "proofmeshFreshness").mockResolvedValue(FRESH());
  vi.spyOn(api, "proofmeshWatchStart").mockRejectedValue(new Error("This repository's own configuration names a diff program (diff.conv.textconv)"));
  render(<ProofmeshFresh />);
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Keep it fresh" }));
  await flush();
  expect(screen.getByRole("alert").textContent).toContain("diff.conv.textconv");

  cleanup();
  vi.spyOn(api, "proofmeshFreshness").mockResolvedValue({ ...FRESH({ command: null }), state: "unknown", line: "Proofmesh: Proofmesh does not know this project." });
  render(<ProofmeshFresh />);
  await flush();
  expect((screen.getByRole("button", { name: "Keep it fresh" }) as HTMLButtonElement).disabled).toBe(true);
});

it("a_read_slower_than_the_interval_is_drawn_and_the_next_waits_for_it", async () => {
  vi.useFakeTimers();
  try {
    let answer!: (value: api.ProofmeshFreshness) => void;
    const read = vi.spyOn(api, "proofmeshFreshness").mockImplementation(() => new Promise((r) => { answer = r; }));
    render(<ProofmeshFresh />);
    await act(async () => { vi.advanceTimersByTime(90_000); });
    expect(read).toHaveBeenCalledTimes(1);
    await act(async () => { answer(FRESH()); });
    expect(screen.getByTestId("proofmesh-fresh").textContent).toContain("1 commit behind");
    await act(async () => { vi.advanceTimersByTime(30_000); });
    expect(read).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
