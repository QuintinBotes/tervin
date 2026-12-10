/**
 * Where each commit of a history sits, and the lines between one row and the next.
 *
 * Commits arrive children before parents. A lane is the commit it is waiting for: the one
 * a child drawn above it named as a parent.
 */

export interface LaneRow {
  /** The lane this row's commit is drawn in. */
  lane: number;
  /** Lines over the row's upper half, from the row above, and its lower half, to the one below. */
  lines: { half: "upper" | "lower"; from: number; to: number }[];
  /** How many lanes the row draws. */
  width: number;
}

export function laneRows(commits: { sha: string; parents: string[] }[]): LaneRow[] {
  const waiting: (string | null)[] = [];
  const free = () => {
    const at = waiting.indexOf(null);
    return at === -1 ? waiting.push(null) - 1 : at;
  };
  return commits.map(({ sha, parents }) => {
    const lines: LaneRow["lines"] = [];
    const held = waiting.indexOf(sha);
    const lane = held === -1 ? free() : held;
    waiting.forEach((other, at) => {
      if (other !== null) lines.push({ half: "upper", from: at, to: other === sha ? lane : at });
      if (other === sha) waiting[at] = null;
    });
    const above = waiting.length;
    waiting.forEach((other, at) => {
      if (other !== null) lines.push({ half: "lower", from: at, to: at });
    });
    parents.forEach((parent, nth) => {
      let to = waiting.indexOf(parent);
      if (nth === 0 && to > lane) {
        // The leftmost child keeps the parent, so the trunk stays at the left.
        for (const line of lines) if (line.half === "lower" && line.from === to) line.to = lane;
        waiting[to] = null;
        to = -1;
      }
      if (to === -1) {
        to = nth === 0 ? lane : free();
        waiting[to] = parent;
      }
      lines.push({ half: "lower", from: lane, to });
    });
    while (waiting.length > 0 && waiting.at(-1) === null) waiting.pop();
    return { lane, lines, width: Math.max(lane + 1, above, waiting.length) };
  });
}
