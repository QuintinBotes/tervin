/**
 * "Live" or "Scrubbed": a word, and a dot that pulses only while something is happening.
 *
 * The dot is the colour on the word and never the statement. It pulses (`data-live`, which
 * is also what the motion scan reads) only when the caller says the fleet is doing
 * something, which is a different fact from the panel being subscribed to a stream: a
 * playhead sitting on the present of an empty fleet is "Live" and has nothing to animate.
 */

import { Circle } from "lucide-react";
import { cn } from "@/lib/utils";

export function LivePill({
  label,
  active,
  muted,
}: {
  label: string;
  /** Whether anything is arriving now. Only then does the dot pulse. */
  active: boolean;
  /** Drawn in the quiet ink for a state that is a position and not an activity. */
  muted?: boolean;
}) {
  return (
    <span
      data-slot="live-pill"
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap",
        muted ? "text-muted-foreground" : "text-foreground",
      )}
    >
      <Circle
        aria-hidden
        data-live={active ? "" : undefined}
        className={cn(
          "size-2 fill-current",
          muted ? "text-muted-foreground" : "text-primary",
          "data-[live]:animate-pulse data-[live]:[filter:var(--live-filter)]",
        )}
      />
      {label}
    </span>
  );
}
