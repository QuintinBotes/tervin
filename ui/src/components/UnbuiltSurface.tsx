/**
 * What a surface in the switcher says while it has not been written yet.
 *
 * The v3 shell draws twelve surfaces and three of them are built by later phases. There
 * were two other ways to spend the interval and both are worse. Leaving them out of the
 * switcher re-creates the defect CLAUDE.md records, a surface bound to a chord and named
 * nowhere, which is the one a search cannot find; and drawing a switcher item that goes
 * to a blank rectangle is the silent disabled control `docs/DESIGN.md` rejects by name.
 *
 * So the surface is real, reachable, and honest about being empty: it says the tree does
 * not have it and names the section of the specification that describes what will be
 * there. That route is a `path` rather than a chord or a control, because there is nothing
 * to press: nothing a reader can do from here builds the surface, and offering a key that
 * moved them somewhere else would be advice about a different problem.
 *
 * **Nothing here claims a capability.** No counts, no chips, no controls: the whole of
 * the surface is the absence and the reference, because every other element would be a
 * picture of a feature the tree does not have.
 *
 * **The list below holds ids and nothing else, and the label comes from `SURFACES`.** It
 * carried its own copy of the labels for one commit, which is the two-lists defect
 * in miniature: a surface renamed in `SURFACES` would have gone on being called by its
 * old name in the one sentence drawn on its face. `components/empty.dom.test.tsx` holds
 * the other half, that no id here is one `App.tsx` renders a built component for: this
 * component is mounted unconditionally, so an entry left behind would draw the absence
 * over whatever was built.
 *
 * Each entry leaves with the phase that writes its surface, and the last one takes this
 * file with it.
 */

import { SURFACES } from "../App";
import { Empty } from "../design/glow/Empty";
import type { Surface } from "../lib/store";

/** The specification every one of these sentences points at. */
const SPEC = "docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md";

/** A surface the switcher offers, the specification describes, and this tree lacks. */
interface Unbuilt {
  surface: Surface;
  /** Which phase of the v3 build writes it, from the specification's section 14. */
  phase: string;
}

/**
 * The three, in `SURFACES` order.
 *
 * Specs is deliberately not among them: `surfaces/specs/SpecsSurface.tsx` draws the plan
 * review, so it has content rather than an absence. Board was the fourth and left with
 * phase 3's task 8, which is what an entry leaving looks like: the row goes in the same
 * commit as the surface arrives, or the absence is painted over what was built.
 */
export const UNBUILT: Unbuilt[] = [
  { surface: "overview", phase: "phase 5" },
  { surface: "runs", phase: "phase 3" },
  { surface: "insights", phase: "phase 5" },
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
  // Read here rather than at module scope, and that is load-bearing: `App.tsx` imports
  // this file, so this file is evaluated first and `SURFACES` is not yet assigned when
  // the module body runs. At render time the cycle has closed and the list is there.
  const label = SURFACES.find((row) => row.id === entry.surface)?.label;
  // An id this list holds and the one list does not. Nothing rather than "The undefined
  // surface is not built": a sentence naming no surface is worse than a blank rectangle,
  // and `empty.dom.test.tsx` is what turns the state itself into a failure.
  if (label === undefined) return null;
  return (
    <div
      className="grow col"
      data-testid={`unbuilt-${entry.surface}`}
      style={{ minWidth: 0, minHeight: 0 }}
    >
      <Empty
        absent={`The ${label} surface is not built in this tree yet`}
        route={{
          kind: "path",
          path: `${SPEC} section 6`,
          because: `${entry.phase} of the v3 build adds it`,
        }}
      />
    </div>
  );
}
