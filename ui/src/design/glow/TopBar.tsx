/**
 * The 56px band, as three slots and nothing else.
 *
 * This component is layout. It draws no search pill, no git chip, no bell and no avatar,
 * and that is the whole design of it: every one of those needs a store, a keymap lookup or
 * a git poll, and a bar that reached for those would make the one piece of chrome every
 * surface sits under impossible to render in a test without the whole workspace behind it.
 * Phase 2b fills the slots.
 *
 * **The band is a grid, and its three tracks are what gives way, in order.** The left slot is
 * rigid, the centre takes what the two clusters leave and stops at its own min-content, and
 * the cluster gives up its labels only after that. The pill is centred in the centre track,
 * which is between the two clusters rather than on the window: they are different widths, so
 * a track between them has a middle of its own. `.glow-topbar` in `glow.css` carries the
 * argument for a grid rather than a flex row with shrink factors.
 *
 * **`role="banner"` and not a bare `<header>` nested somewhere.** The element only carries
 * that role implicitly when it is not inside another landmark, and this one is drawn at the
 * root of the window, so the role is written rather than assumed.
 */

import type { ReactNode } from "react";

export interface TopBarProps {
  /** The window controls, the mark, and whatever else is fixed to the left edge. */
  left: ReactNode;
  /** The search pill. One thing, filling the track the two clusters leave. */
  centre: ReactNode;
  /** The status cluster: the default model, git, tokens, the daemon dot, the bell, the account. */
  right: ReactNode;
  /**
   * What the rotor calls this landmark.
   *
   * The role is written above and the name is the caller's, because a name is copy: a rotor
   * lists landmarks out of position, so "banner" on its own is the least useful entry in
   * that list, and the word that makes it useful is the product's rather than the library's.
   * Optional, so a page with one bar and nothing to disambiguate is not forced to invent a
   * second name for it.
   */
  label?: string;
}

export function TopBar({ left, centre, right, label }: TopBarProps) {
  return (
    <header className="glow-topbar" role="banner" aria-label={label}>
      <div className="glow-topbar-left">{left}</div>
      <div className="glow-topbar-centre">{centre}</div>
      <div className="glow-topbar-right">{right}</div>
    </header>
  );
}
