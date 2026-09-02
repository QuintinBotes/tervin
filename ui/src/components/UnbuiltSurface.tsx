/**
 * What a surface on the rail says while it has not been written yet.
 *
 * The v3 shell draws twelve surfaces and four of them are built by later phases. There
 * were two other ways to spend the interval and both are worse. Leaving them off the rail
 * re-creates the defect CLAUDE.md records — a surface bound to a chord and named nowhere,
 * which is the one a search cannot find — and drawing a rail item that switches to a blank
 * rectangle is the silent disabled control `docs/DESIGN.md` rejects by name.
 *
 * So the surface is real, reachable, and honest about being empty: it says the tree does
 * not have it and names the section of the specification that describes what will be
 * there. That route is a `path` rather than a chord or a control, because there is nothing
 * to press: nothing a reader can do from here builds the surface, and offering a key that
 * moved them somewhere else would be advice about a different problem.
 *
 * **Nothing here claims a capability.** No counts, no chips, no controls — the whole of
 * the surface is the absence and the reference, because every other element would be a
 * picture of a feature the tree does not have.
 *
 * Each entry leaves with the phase that writes its surface, and the last one takes this
 * file with it.
 */

import { Empty } from "../design/glow/Empty";
import type { Surface } from "../lib/store";

/** The specification every one of these sentences points at. */
const SPEC = "docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md";

/** A surface the rail offers, the specification describes, and this tree does not have. */
interface Unbuilt {
  surface: Surface;
  /** The name on the rail, repeated here so the sentence reads as the label does. */
  label: string;
  /** Which phase of the v3 build writes it, from the specification's section 14. */
  phase: string;
}

/**
 * The four, in rail order.
 *
 * Specs is deliberately not among them: it is drawn by `PlanSurface` until phase 3 folds
 * the plan review into it, so it has content rather than an absence.
 */
export const UNBUILT: Unbuilt[] = [
  { surface: "overview", label: "Overview", phase: "phase 5" },
  { surface: "board", label: "Board", phase: "phase 3" },
  { surface: "runs", label: "Runs", phase: "phase 3" },
  { surface: "insights", label: "Insights", phase: "phase 5" },
];

/**
 * The absence for a surface, or null where the tree has one.
 *
 * Exported so `App.tsx` asks this question rather than keeping a second list of ids: the
 * switch renders whatever this returns, and a surface added to `UNBUILT` needs no edit
 * anywhere else.
 */
export function unbuilt(surface: Surface): Unbuilt | null {
  return UNBUILT.find((entry) => entry.surface === surface) ?? null;
}

export function UnbuiltSurface({ surface }: { surface: Surface }) {
  const entry = unbuilt(surface);
  if (!entry) return null;
  return (
    <div
      className="grow col"
      data-testid={`unbuilt-${entry.surface}`}
      style={{ minWidth: 0, minHeight: 0 }}
    >
      <Empty
        absent={`The ${entry.label} surface is not built in this tree yet`}
        route={{
          kind: "path",
          path: `${SPEC} section 6`,
          because: `${entry.phase} of the v3 build adds it`,
        }}
      />
    </div>
  );
}
