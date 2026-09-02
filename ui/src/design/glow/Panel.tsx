/**
 * The frame every other Glow component sits in.
 *
 * A panel is the design's glass surface: its border, its corner and its fill, with two
 * decisions the call site makes. **Elevation** is how far off the page it is, and it is a
 * rung rather than a shadow because there are three of them and no fourth.
 * **Glass** is whether the backdrop is worth blurring, and it is opt-in for the reason the
 * design gives in its own component sheet: over the flat ground the material is near
 * opaque, and blur that shows nothing still costs a compositing layer per panel.
 *
 * Nothing here reads which chrome is on. `--tervin-glass` resolves to translucent
 * near-black under Glow and to the flat panel colour under Graphite and Paper, and
 * `--tervin-glass-blur` resolves to `none` under both flat chromes, so the `glass` prop is
 * a claim about what is *behind* this panel rather than about which theme is running.
 */

import type { ReactNode } from "react";

export interface PanelProps {
  /**
   * Which elevation rung, or 0 for a panel that sits on the page.
   *
   * 0 is the absence of a shadow rather than a fourth value of one, so it wears no class.
   * `docs/DESIGN.md` publishes the three rungs and what each is for.
   */
  elevation?: 0 | 1 | 2 | 3;
  /** Whether there is something behind this panel worth blurring. */
  glass?: boolean;
  className?: string;
  children?: ReactNode;
}

export function Panel({ elevation = 0, glass = false, className, children }: PanelProps) {
  const classes = ["glow-panel"];
  if (elevation > 0) classes.push(`is-elevated-${elevation}`);
  if (glass) classes.push("is-glass");
  if (className) classes.push(className);
  return <div className={classes.join(" ")}>{children}</div>;
}
