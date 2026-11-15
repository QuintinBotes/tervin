/**
 * The 56px band across the top: the mark and the name, the palette pill, and the cluster.
 *
 * The design's own order, left to right, and this file is the composition rather than the
 * band: `design/glow/TopBar` is the three slots, and the grid whose tracks decide what gives
 * way first.
 *
 * **The traffic lights are a fact about the platform and they are paid for here.** The
 * window is `titleBarStyle: Overlay` with a hidden title, so macOS draws three buttons over
 * the top-left of the webview and the design's own 16px inset is where the lockup would
 * start in a window with no system buttons over it. The band's padding is that 16; the
 * spacer below is the three buttons. It carries `data-tauri-drag-region`, which is what
 * makes the window draggable at all: the webview covers the title bar, so the native drag
 * region is not reachable, and it is the *cluster* that carries it rather than the band,
 * because Tauri's handler reads the attribute off the element the press landed on: on the
 * band it would be everywhere the controls are not, which is the gaps, and on the cluster
 * it is the region beside the traffic lights where a person actually reaches for a window.
 *
 * **The pill is the first control in this bar that gives way, and the cluster is the
 * second.** The design draws the pill at 480 by 44 and that is its cap; the bar also holds
 * a cluster, and `design/columns.test.ts` measures the sum against the 1280 the window
 * config now permits. The lockup is rigid, for a reason written beside its rule, so the
 * difference comes out of the pill until the pill is
 * at its own floor and out of the cluster's labels after that. What the measurement holds is
 * that the pill still says its own name and shows its chord at the narrowest window rather
 * than eliding to a glyph.
 *
 * **The right cluster is the design's six, in the design's order**: what a launch will use,
 * the branch, the tokens where a runtime reported any, the daemon's state, what is waiting,
 * and who git would commit as. Each is a component of its own under this directory, because
 * each answers a different question and only one of them is a menu.
 *
 * **There is no tab row, and the design draws one.** It repeated five of the rail's twelve
 * a few hundred pixels from the rail, and the owner asked for one navigation: the rail has
 * all twelve, so the row is the one that went. `SURFACES` is still the one list.
 *
 * **Quiet chrome takes two of the six, and only while they have nothing to report.** The
 * token line is a readout, and a daemon dot that is not red is a statement that nothing is
 * wrong. `appearance.quietChrome` hides those and nothing else here: the agent chip and
 * the identity are controls, the git chip names where a commit would land, and the bell
 * and the two live regions are what is waiting on you.
 *
 * **The waiting chip left with them.** It counted agents in a waiting state and sat beside
 * the controls this cluster replaces; the bell's badge is the count now, and it is a longer
 * list than the chip's: decisions with a deadline on them, agents waiting that have asked
 * nothing, errors since Debug was looked at, and commands that finished out of sight. Two
 * amber counts in one bar would be two answers to one question.
 */

import { TopBar as GlowTopBar } from "../design/glow";
// The derivations and the two live-region sentences are `App.tsx`'s, imported rather than
// copied: two components reading one store is one answer twice, and two components each
// deriving a sentence from a copy of the rule is one answer and a divergence waiting to
// happen.
import { finishedElsewhere, OFF_SCREEN, waitingPhrase } from "../App";
import { Bell } from "./Bell";
import { DefaultAgentChip } from "./DefaultAgentChip";
import { GitChip } from "./GitChip";
import { HealthDot } from "./HealthDot";
import { Identity } from "./Identity";
import { TokenSparkline } from "./TokenSparkline";
import type { Keymap } from "../lib/keymap";
import { Mark } from "../components/Mark";
import { useWorkspace } from "../lib/store";

/**
 * How much of the band the three macOS window buttons take, past its own left inset.
 *
 * 84 is where the design's lockup starts in a window with the buttons over it: the 16px
 * inset the band already has, plus the three of them. So the spacer is the difference, and
 * it is a literal because it is a measurement of the platform rather than a decision this
 * design system makes.
 */
const TRAFFIC_LIGHTS = 68;

/**
 * The palette pill's widest, which is the design's own 480.
 *
 * A cap rather than a width. The pill fills the bar's centre track, which is what the two
 * clusters leave, and this is where it stops growing: a field that took the whole slack
 * would put its placeholder a long way from the magnifier that explains it. The other end is
 * the pill's own min-content, about 172px, which is the width at which it still says its
 * name and shows its chord, and which the centre track's `min-content` base holds it to. So
 * the design's 480 is drawn where the window is wide enough for it, 300 at the standard 1440
 * with the whole cluster beside it, and the floor at the 1280 minimum.
 */
const PALETTE_PILL = 480;

export function TopBar({ keymap, waitingCount }: { keymap: Keymap; waitingCount: number }) {
  const s = useWorkspace();
  // Null when the action has been unbound, and the cap is drawn only when there is a chord
  // to draw: a key cap is a bordered box, and an empty one is a control that says nothing
  // while looking like it should.
  const paletteChord = keymap.keysFor("palette.open");

  return (
    <GlowTopBar
      // The rotor lists landmarks out of position, so "banner" alone is the least useful
      // entry in that list. Named for what it holds rather than for where it sits, which is
      // the rule the other two landmarks in this shell follow.
      label="Command bar"
      left={
        <div
          className="row"
          data-testid="zone-topbar-left"
          // The window's drag handle. On this element rather than on the band, because
          // Tauri reads the attribute off the element the press landed on and this is the
          // strip beside the traffic lights where a person reaches for a window.
          data-tauri-drag-region
          style={{ gap: "var(--sp-4)", paddingLeft: TRAFFIC_LIGHTS }}
        >
          {/* The logo's own lockup, the mark and the product's name beside it, which is
              where the project name that was removed twice used to sit: a fact about the
              application cannot go stale the way a name the focused pane had walked out of
              did.

              **It was one image until 2026-11-15, and that is why the old mark outlived
              the new logo here.** The image held the tilted T and the word in one export,
              so regenerating the app icon changed the Dock and left this. It is the
              `Mark` component and text now, so the window draws the same asset the menu
              bar and the icon are derived from and has no picture of its own to go stale. */}
          <button
            className="lockup"
            data-testid="lockup"
            onClick={() => s.setPalette(true)}
            // The project and the branch used to be in this tooltip as well, and they left
            // with the cluster that had no room for them: the identity draws the project
            // and the git chip draws the branch, both as text on screen rather than as a
            // tooltip on the mark. What is left is what the control does.
            title="Opens the command palette."
            style={{ flex: "0 0 auto" }}
          >
            {/* 32 is the lockup's own height, `--h-32`, so the logo's box fills the button
                and its tile, which is four fifths of the box, sits inside the band with
                room around it. A number because `Mark` takes one; `columns.test.ts` reads
                it from here for the bar's width. */}
            <Mark size={32} />
            {/* The button's whole accessible name: the mark is `aria-hidden`, so the
                control announces "Tervin" once. */}
            <span className="wordmark">Tervin</span>
          </button>
        </div>
      }
      centre={
        // A button drawn as a field, which is the design's and is not a lie about what it
        // is: pressing it opens the palette, where the typing happens. An `<input>` here
        // would be a second place to type that forwards its first keystroke somewhere else.
        <button
          className="searchfield"
          data-testid="search-field"
          onClick={() => s.setPalette(true)}
          style={{ width: "100%", maxWidth: PALETTE_PILL, height: "var(--h-44)" }}
        >
          {/* The cap first and no magnifier, which is line 65. The glyph was a picture of
              searching next to the word "Search", and putting it at the head pushed the
              chord to the far end of a 480px control where it read as a footnote to a
              placeholder rather than as the way in. */}
          {paletteChord && <kbd>{paletteChord}</kbd>}
          <span className="grow truncate dim" style={{ textAlign: "left" }}>
            Search commands
          </span>
        </button>
      }
      right={
        <>
          {/* The same sentence as the chip, and the only reason it is written twice: a chip
              that appears is a change nobody is told about. An agent stopping to ask a
              question is the one event in this product that has to reach someone who is not
              looking at the window.

              Polite rather than assertive: the answer is a decision, not an alarm. Empty
              while nothing is waiting, and present in the document either way, which is what
              makes the arrival of the sentence an announcement rather than a new node no
              screen reader was watching. */}
          <span
            data-testid="waiting-announcement"
            role="status"
            aria-live="polite"
            style={OFF_SCREEN}
          >
            {waitingCount > 0 ? waitingPhrase(waitingCount) : ""}
          </span>

          {/* A command that ended somewhere the user is not looking: the second thing in
              this product that happens out of sight and matters, and the one live region a
              screen reader user gets that no sighted user needs. The terminal's own region
              cannot cover it, because xterm clears that region on blur and the pane that
              just finished a build is precisely the pane not narrating it. */}
          <span
            data-testid="finished-announcement"
            role="status"
            aria-live="polite"
            style={OFF_SCREEN}
          >
            {finishedElsewhere(s.finishedBlocks)}
          </span>

          {/* The design's own order, left to right: what a launch will use, the branch,
              the tokens where any were reported, the daemon's state, what is waiting, and
              who git would commit as. Each draws nothing when it has nothing to say, which
              is why the cluster is shorter in a fresh window than in a working one. */}
          {/* Each nested row reserves its facts before the label beside it gets the
              remaining room. The zero bases and intrinsic floors in glow.css make the
              identity, runtime and branch give way in that order without moving controls. */}
          <div className="glow-topbar-facts">
            <div className="glow-topbar-launch">
              <DefaultAgentChip keymap={keymap} />
              <GitChip />
            </div>
            {!s.appearance.quietChrome && <TokenSparkline />}
            <HealthDot />
            <Bell />
          </div>
          <Identity keymap={keymap} />
        </>
      }
    />
  );
}
