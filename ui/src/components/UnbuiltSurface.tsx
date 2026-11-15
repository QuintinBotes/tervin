/**
 * What a surface in the one list says while it has not been written yet.
 *
 * One of the eight surfaces is not built: Usage, which was Insights until spec 048. The
 * owner's decision is that it is hidden until it is built, so no sidebar row, palette row
 * or chord reaches it, and `SURFACES` marks it `hidden`. This file is what it would draw
 * if something did: the absence, and where the specification for it is.
 *
 * **Nothing here claims a capability.** No counts, no chips, no controls: the whole of
 * the surface is the absence and the reference, because every other element would be a
 * picture of a feature the tree does not have.
 *
 * **The list below holds ids and nothing else, and the label comes from `SURFACES`.** It
 * carried its own copy of the labels for one commit, which is the two-lists defect
 * in miniature. `components/empty.dom.test.tsx` holds the other half, that no id here is
 * one `App.tsx` renders a built component for: this component is mounted unconditionally,
 * so an entry left behind would draw the absence over whatever was built.
 *
 * The entry leaves with the phase that writes the surface, and takes this file with it.
 */

import { SURFACES } from "../App";
import { Empty } from "../design/glow/Empty";
import type { Surface } from "../lib/store";

/** The specification the sentence points at. */
const SPEC = "specs/048-redesign-shadcn/spec.md";

/** A surface the one list holds, the specification describes, and this tree lacks. */
interface Unbuilt {
  surface: Surface;
  /** What the specification says about when it is built. */
  because: string;
}

/** The one, in `SURFACES` order. Its readouts arrive in phase 6; the surface has no phase yet. */
export const UNBUILT: Unbuilt[] = [
  { surface: "usage", because: "it is hidden until a later phase builds it" },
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
          path: `${SPEC}, the second of its decisions for the owner`,
          because: entry.because,
        }}
      />
    </div>
  );
}
