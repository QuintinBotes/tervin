import { expect, it } from "vitest";
import { laneRows } from "./graphLanes";

it("a_branch_takes_a_lane_of_its_own_and_gives_it_back_where_it_joined", () => {
  // joined <- main, task; both <- base
  const rows = laneRows([
    { sha: "joined", parents: ["main", "task"] },
    { sha: "task", parents: ["base"] },
    { sha: "main", parents: ["base"] },
    { sha: "base", parents: [] },
  ]);
  expect(rows.map((r) => r.lane)).toEqual([0, 1, 0, 0]);
  expect(rows[0]!.lines).toEqual([{ half: "lower", from: 0, to: 0 }, { half: "lower", from: 0, to: 1 }]);
  // The task's lane bends into the trunk, which `base` is drawn in.
  expect(rows[2]!.lines).toContainEqual({ half: "lower", from: 1, to: 0 });
  expect(rows[3]!.lines).toEqual([{ half: "upper", from: 0, to: 0 }]);
  expect(rows.map((r) => r.width)).toEqual([2, 2, 2, 1]);
});
