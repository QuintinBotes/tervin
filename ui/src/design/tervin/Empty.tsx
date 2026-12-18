/**
 * An empty state on the new system: what is absent, one sentence, and the way out.
 *
 * The same three props as the Glow `Empty` it replaces, so a call site changes its import
 * and nothing else, and `components/empty.dom.test.tsx` keeps reading every `<Empty`
 * call's words out of its attributes. The element carries `data-slot="empty"`, which is
 * what that census and the mounted checks find a new-system empty state by; a hand-written
 * block says the same with `<div data-slot="empty">` or `data-slot="empty-row"`.
 */

import type { ReactNode } from "react";
import { Shortcut } from "@/components/Shortcut";
import { Button } from "@/components/ui/button";

/** How a reader gets out of an empty state. Exactly one of three. */
export type EmptyRoute =
  | {
      kind: "chord";
      /** An id in the bindings table that something actually dispatches. */
      action: string;
      /** The noun phrase that stands in the cap's place when the action is unbound. */
      otherwise: string;
      /** The verb phrase after the cap: "opens a shell", "starts a Thread". */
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

/** The route's line, outside the JSX so the census's brace strip sees one expression. */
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
      <Button variant="outline" size="sm" onClick={route.onPress}>
        {route.label}
      </Button>
    );
  }
  // A colon rather than a dash: the em dash is banned from anything a reader sees.
  return `${route.path}: ${route.because}`;
}

export function Empty({ absent, route, children }: EmptyProps) {
  const line = way(route);
  return (
    <div data-slot="empty" className="tv flex max-w-[62ch] flex-col gap-1.5 p-6 text-sm text-muted-foreground">
      <div className="font-semibold text-foreground">{absent}</div>
      {children}
      <div className="mt-1 text-foreground">{line}</div>
    </div>
  );
}
