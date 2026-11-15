/**
 * Data shapes the hooks hand to presentational components, moved off the Glow library.
 *
 * Phase 8 deletes `design/glow`, and a hook that imports a type from it breaks with it.
 * These are the same shapes the Glow components took, minus anything that only described
 * how Glow drew them, so a hook keeps its descriptions and a redrawn component reads them.
 */

import type { ReactNode } from "react";

/** A button a hook describes and a component draws. `primary` is the one action in a view. */
export type ActionProps = {
  variant: "primary" | "ghost" | "danger";
  onClick: () => void;
  children: ReactNode;
  /** The accessible name, for a control whose child is a glyph rather than a word. */
  label?: string;
  title?: string;
  /** `aria-pressed`, for a toggle. */
  pressed?: boolean;
  describedBy?: string;
  testId?: string;
} & ({ disabled?: false; disabledReason?: never } | { disabled: true; disabledReason: string });

/** The states a status word draws. Each is drawn as a glyph and a word, never a colour alone. */
export type StateWord =
  | "running"
  | "waiting"
  | "done"
  | "failed"
  | "paused"
  | "held"
  | "draft"
  | "clarifying"
  | "approved"
  | "executing";

/** Which state a card is in. */
export type CardState = "idle" | "running" | "waiting" | "selected" | "disabled";
