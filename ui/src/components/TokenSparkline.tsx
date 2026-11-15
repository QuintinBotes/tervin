/**
 * The shape of the tokens the running agents are spending, or nothing at all.
 *
 * **The absence is the claim.** A sparkline here says a runtime reported tokens; a flat
 * line would say it reported zero, and those are different facts about the world. A Claude
 * Code hook reports no usage, an ACP agent may or may not, and a runtime can price the work
 * in dollars without counting tokens at all, so the line is drawn only where
 * `costPoints` has points, and drawn for nobody else. The Glow `Sparkline` writes "no
 * tokens reported" for a series it cannot draw, which is right inside a chart and wrong in
 * a 56px band: the bar's own rule is that a field with nothing behind it draws no element.
 *
 * **Running Threads only, and their series summed.** One line per agent in a 40px box
 * would be four lines nobody can tell apart, and the sum is the thing a person glancing at
 * the bar is asking about: how much is being spent right now. A Thread that has finished
 * still has its series in the store and is not in this sum, because what it spent is
 * history and history belongs on a chart with an axis.
 *
 * Aligned at the newest end rather than the oldest: two agents that started an hour apart
 * have series of different lengths, and lining them up from the left would add this
 * minute's tokens to last hour's.
 */

import { Sparkline } from "../design/glow";
import { useWorkspace, type CostPoint, type ThreadView } from "../lib/store";
import { deckGroup } from "../lib/threadstate";

/**
 * The design's own box for the top bar's line, 40 by 20.
 *
 * Written here because an `<svg>`'s width and height are attributes on the element and a
 * component drawing a path has to know the box it is drawing into. Smaller than the Glow
 * stat chip's 60 by 24: that one sits inside a chip with a number beside it, and this one
 * is a mark in a band.
 */
const WIDTH = 40;
const HEIGHT = 20;

/**
 * Every running Thread's series added point by point, normalised to 0..1, or null.
 *
 * Null covers three different absences and they are one answer here: nothing is running,
 * nothing running reported tokens, and only one point has arrived. The third is not
 * pedantry: a single reading cannot be a line, and the arithmetic that draws one divides
 * by `length - 1`.
 */
function runningTokens(
  threads: Record<string, ThreadView>,
  costPoints: Record<string, CostPoint[]>,
): number[] | null {
  const live = Object.entries(threads)
    .filter(([, thread]) => deckGroup(thread.state) === "working")
    .map(([id]) => costPoints[id])
    .filter((points): points is CostPoint[] => Array.isArray(points) && points.length > 0);
  if (live.length === 0) return null;

  // The deltas alone, and the stamps beside them deliberately unread. This band has 40
  // pixels and no axis of any kind, so the one thing it can honestly say is the shape of
  // what is being spent; `surfaces/terminal/tokenline.ts` is where a reading's own moment
  // is drawn, in a box that has room to be wrong about it.
  const length = Math.max(...live.map((points) => points.length));
  const summed = new Array<number>(length).fill(0);
  for (const points of live) {
    const offset = length - points.length;
    for (let i = 0; i < points.length; i++) {
      summed[offset + i] = (summed[offset + i] ?? 0) + points[i]!.delta;
    }
  }
  if (summed.length < 2) return null;

  // Against the tallest point rather than against a fixed ceiling: there is no number of
  // tokens per turn that means "full", so the only honest vertical scale is the series'
  // own. A run of zeroes divides by one and draws along the floor, which is what "the
  // runtime reported no new tokens" looks like and is a reading rather than an absence.
  const peak = Math.max(...summed);
  return summed.map((value) => (peak > 0 ? value / peak : 0));
}

export function TokenSparkline() {
  const threads = useWorkspace((s) => s.threads);
  const costPoints = useWorkspace((s) => s.costPoints);

  const series = runningTokens(threads, costPoints);
  if (!series) return null;

  return (
    <span data-testid="token-sparkline" style={{ display: "inline-flex", flex: "none" }}>
      <Sparkline
        series={series}
        width={WIDTH}
        height={HEIGHT}
        // The design's own stroke, which is the cyan-to-violet gradient. No chrome token
        // carries it in a form a stroke can read, so it is declared inside the SVG as a
        // paint server, the way `components/Mark.tsx` declares the mark's fill, and the two
        // stops are the colours the design's gradient runs between: `--tervin-role-coder`,
        // the design's cyan under every chrome, read through the Coder role because no
        // chrome token carries that hue alone, and `--tervin-accent`, Glow's violet and each
        // flat chrome's own accent. Colour references and never literals.
        //
        // **A gradient here is a state and not decoration**, which is what lets it past
        // decision 1. This element exists only while a running Thread is reporting tokens,
        // so what carries the blend is a live readout by construction; `colour` below is the
        // fallback the library uses when no stops are passed, and nothing here passes none.
        gradient={["var(--tervin-role-coder)", "var(--tervin-accent)"]}
        colour="var(--tervin-accent)"
      />
    </span>
  );
}
