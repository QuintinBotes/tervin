/**
 * @vitest-environment jsdom
 *
 * Review's Reach section (#340): one press asks Proofmesh what the checkout's committed change
 * reaches, and every line is drawn as Proofmesh's, with its snapshot and commit. A refusal
 * says why and draws no "no impact" result. The host side is tested in `proofmesh.rs`.
 */

import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../../lib/api";
import { ReachSection } from "../../design/tervin/ReviewGit";
import { useReach } from "./useReach";

function Harness({ root }: { root: string | null }) {
  return <ReachSection reach={useReach(root)} />;
}

const REACH: api.ProofmeshReach = {
  base: "456c84077e65dbc0", head: "179420110f9a8d41",
  snapshot: "snap_ee76", commit: "179420110f9a8d413de4",
  changed_symbols: 1, dependents: 2, neither_count: 1,
  neither: [{ name: "caller", path: "src/b.ts", line: 2, relation: "calls", basis: "inferred",
    on_name: "core", on_path: "src/a.ts", on_line: 1 }],
  tests: ["src/c.test.ts"], tests_incomplete: ["a dynamic import"],
  limitations: ["A rename is one deleted symbol and one added."], uncommitted: true,
};

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("asks nothing until pressed, then draws each untested dependent as Proofmesh's", async () => {
  const asked = vi.spyOn(api, "proofmeshReach").mockResolvedValue(REACH);
  render(<Harness root="/wt/thr_1" />);
  expect(asked).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Check what this change reaches (Proofmesh)" }));
  expect(asked).toHaveBeenCalledWith("/wt/thr_1");
  expect((await screen.findByTestId("review-reach-banner")).textContent).toBe(
    "1 dependent is neither changed nor tested, of 2 that the 1 changed symbol has, per Proofmesh at snapshot snap_ee76 (17942011).");
  expect((screen.getByTestId("review-reach-row")).textContent).toBe(
    "src/b.ts:2caller calls core (src/a.ts:1), which changed; neither changed nor tested. Basis: inferred.");
  expect(screen.getByText(/Uncommitted work here is not covered/)).toBeTruthy();
  expect(screen.getByText("Tests that reach this change, per Proofmesh: src/c.test.ts.")).toBeTruthy();
  expect(screen.getByText("The list may miss tests: a dynamic import")).toBeTruthy();
  expect(screen.getByText("A rename is one deleted symbol and one added.")).toBeTruthy();
});

it("an answer is drawn with how stale Proofmesh's snapshot is (#343)", async () => {
  vi.spyOn(api, "proofmeshReach").mockResolvedValue(REACH);
  const fresh = vi.spyOn(api, "proofmeshFreshness").mockResolvedValue({
    project: "/code/app",
    state: "behind", line: "Proofmesh: 2 commits behind (snapshot at 1794201).",
    watch: { command: null, running: false, note: "Off.", last: null, budget: "" },
  });
  render(<Harness root="/wt/thr_1" />);
  expect(fresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Check what this change reaches/ }));
  await screen.findByTestId("review-reach-banner");
  expect(await screen.findByText("Proofmesh: 2 commits behind (snapshot at 1794201).")).toBeTruthy();
});

it("the project is asked for as null, and a refusal says which and draws no result", async () => {
  const asked = vi.spyOn(api, "proofmeshReach").mockRejectedValue({ code: "proofmesh", message: "Proofmesh does not know this project." });
  render(<Harness root="" />);
  fireEvent.click(screen.getByRole("button", { name: /Check what this change reaches/ }));
  expect(asked).toHaveBeenCalledWith(null);
  expect((await screen.findByRole("alert")).textContent).toBe("Proofmesh could not answer: Proofmesh does not know this project.");
  expect(screen.queryByTestId("review-reach-banner")).toBeNull();
  expect(screen.queryByText(/no test/)).toBeNull();
});

it("is not offered where no checkout is on screen", () => {
  render(<Harness root={null} />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("only the latest press is drawn, and clearing drops what was drawn", async () => {
  let settleFirst!: (value: api.ProofmeshReach) => void;
  const asked = vi.spyOn(api, "proofmeshReach")
    .mockReturnValueOnce(new Promise((resolve) => { settleFirst = resolve; }))
    .mockResolvedValueOnce({ ...REACH, snapshot: "snap_new" });
  let reach!: ReturnType<typeof useReach>;
  function Held() { reach = useReach("/wt/thr_1"); return <ReachSection reach={reach} />; }
  render(<Held />);
  act(() => reach.clear());
  fireEvent.click(screen.getByRole("button", { name: /Check what this change reaches/ }));
  act(() => reach.clear());
  fireEvent.click(screen.getByRole("button", { name: /Check what this change reaches/ }));
  expect(asked).toHaveBeenCalledTimes(2);
  expect((await screen.findByTestId("review-reach-banner")).textContent).toContain("snap_new");
  await act(async () => settleFirst({ ...REACH, snapshot: "snap_old" }));
  expect(screen.getByTestId("review-reach-banner").textContent).toContain("snap_new");
  act(() => reach.clear());
  expect(screen.queryByTestId("review-reach-banner")).toBeNull();
});
