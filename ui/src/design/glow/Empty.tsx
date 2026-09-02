/**
 * What a surface says when there is nothing in it, and the way out.
 *
 * The product-wide rule is `components/empty.dom.test.tsx`'s: *an empty state describes the
 * next action in one sentence and offers the shortcut that performs it.* The alternative is
 * a dead end: "Nothing here." tells a reader the software is working and gives them
 * nowhere to go. This component is that rule written as a type. `route` is a union of
 * three, so an empty state with no way out is unwritable rather than merely discouraged.
 *
 * **Three routes, and the third is the honest one rather than a loophole.**
 *
 * - `chord` prints the reader's *own* binding through `Shortcut`, which reads the merged
 *   keymap and refuses to draw a cap for an action nothing dispatches. It carries an
 *   `otherwise` for the unbound case, because a sentence that only parses when the key
 *   exists is a sentence half-written.
 * - `control` is a button on screen beside the words. The ghost variant, because an empty
 *   state is not the one action on the page.
 * - `path` is for where neither exists, because Tervin *refuses* to write the thing that
 *   would fill the list: `.tervin/` is read and never written, and the audit log is the
 *   rules engine's. `because` is required there, so the sentence says why there is no button
 *   rather than looking unfinished.
 *
 * **The box is `base.css`'s `.empty` and not a Glow class of its own.** That class is what
 * the product-wide scan finds every empty state by, and a rename here would have taken
 * forty of them out of the census in one commit. What Glow adds is the two lines inside:
 * the absence at the subsection rung in 600, and the route under it at the control rung in
 * the second ink.
 */

import type { ReactNode } from "react";
import { Shortcut } from "../../components/Shortcut";
import { Button } from "./Button";

/** How a reader gets out of an empty state. Exactly one of three. */
export type EmptyRoute =
  | {
      kind: "chord";
      /** An id in the bindings table that something actually dispatches. */
      action: string;
      /** The noun phrase that stands in the cap's place when the action is unbound. */
      otherwise: string;
      /**
       * The verb phrase after the cap: "opens a shell", "starts a Thread".
       *
       * The caller's, because it is the only part of the sentence that is about the
       * surface. A fixed verb here would make every empty state in the product claim the
       * chord does the same thing, and it would be right about exactly one of them.
       */
      does: string;
    }
  | { kind: "control"; label: string; onPress: () => void }
  | {
      kind: "path";
      path: string;
      /** Why there is no control: the refusal, in words. */
      because: string;
    };

export interface EmptyProps {
  /** What is absent, as a noun phrase: "Nothing on the board yet". */
  absent: string;
  route: EmptyRoute;
  /** One sentence about the domain, between the absence and the way out. */
  children?: ReactNode;
}

/**
 * The route's line, built outside the returned JSX.
 *
 * Not for readability: `components/empty.dom.test.tsx` reads every `.empty` block in the
 * product as source and strips balanced `{…}` out of it to find the prose somebody wrote.
 * Nested braces inside that block defeat the strip and leave residue, so this element is
 * one expression by the time it reaches the markup. The scan is the reason; the tidier
 * `return` is a side effect.
 */
function way(route: EmptyRoute): ReactNode {
  if (route.kind === "chord") {
    return (
      <>
        <Shortcut action={route.action} otherwise={route.otherwise} /> {route.does}
      </>
    );
  }
  if (route.kind === "control") {
    return (
      <Button variant="ghost" size="form" onClick={route.onPress}>
        {route.label}
      </Button>
    );
  }
  // A colon rather than the dash the design file draws: the em dash is banned from
  // anything a reader sees, which `design/emdash.test.ts` holds over every string literal
  // and every piece of JSX text in the product.
  return `${route.path}: ${route.because}`;
}

export function Empty({ absent, route, children }: EmptyProps) {
  const line = way(route);
  return (
    <div className="empty">
      <div className="glow-empty-absent">{absent}</div>
      {children}
      <div className="glow-empty-route">{line}</div>
    </div>
  );
}
