/**
 * The 56px band across the top: the wordmark, the tab row, the palette pill, and the cluster.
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
 * second.** The design draws the pill at 480 by 44 and that is its cap; the bar also holds a
 * tab row of five and a cluster, and `design/columns.test.ts` measures the sum against the
 * 1280 the window config now permits. The tab row and the lockup are rigid, each for a
 * reason written beside its rule, so the difference comes out of the pill until the pill is
 * at its own floor and out of the cluster's labels after that. What the measurement holds is
 * that the pill still says its own name and shows its chord at the narrowest window rather
 * than eliding to a glyph.
 *
 * **The right cluster is the design's six, in the design's order**: what a launch will use,
 * the branch, the tokens where a runtime reported any, the daemon's state, what is waiting,
 * and who git would commit as. Each is a component of its own under this directory, because
 * each answers a different question and only one of them is a menu.
 *
 * **The waiting chip left with them.** It counted agents in a waiting state and sat beside
 * the controls this cluster replaces; the bell's badge is the count now, and it is a longer
 * list than the chip's: decisions with a deadline on them, agents waiting that have asked
 * nothing, errors since Debug was looked at, and commands that finished out of sight. Two
 * amber counts in one bar would be two answers to one question.
 */

import { Tabs, TopBar as GlowTopBar, type TabItem } from "../design/glow";
// The derivations and the two live-region sentences are `App.tsx`'s, imported rather than
// copied: two components reading one store is one answer twice, and two components each
// deriving a sentence from a copy of the rule is one answer and a divergence waiting to
// happen.
import { finishedElsewhere, OFF_SCREEN, waitingPhrase, TAB_SURFACES } from "../App";
import wordmark from "../assets/tervin-logo.png";
import { Bell } from "./Bell";
import { DefaultAgentChip } from "./DefaultAgentChip";
import { GitChip } from "./GitChip";
import { HealthDot } from "./HealthDot";
import { Identity } from "./Identity";
import { TokenSparkline } from "./TokenSparkline";
import type { Keymap } from "../lib/keymap";
import { useWorkspace, type Surface } from "../lib/store";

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

  // The five, from the one list. A badge here would be a count of what is *inside* a
  // surface, which is a different claim from the rail's amber "waiting on you", and there
  // is no such count in this tree yet: none is drawn rather than the rail's borrowed.
  const tabs: TabItem[] = TAB_SURFACES.map((surface) => ({
    id: surface.id,
    label: surface.label,
  }));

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
          {/* The design's own wordmark, which is where the project name that was removed
              twice used to sit: a fact about the application cannot go stale the way a name
              the focused pane had walked out of did. It replaced the word `tervin` set at
              17px, so what is drawn here is the asset rather than a reconstruction of it.

              **The mark is not beside it, and that is the design's arrangement.** The
              wordmark already has the T in it, so `Tervin.dc.html`'s header draws the image
              alone: the `<svg>` next to it in that file holds only `<defs>` and paints
              nothing. Two marks in one button is what this looked like for one commit. */}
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
            {/* `alt` is the product's name rather than a description of a picture, because
                this image *is* the word: a reader who cannot see it needs the word and
                nothing else. It is also the button's whole accessible name, so the control
                announces "Tervin" once. */}
            <img className="wordmark" src={wordmark} alt="Tervin" />
          </button>

          {/* The second rendering of the one list. Five of the twelve, in the order
              `SURFACES` holds them, and the underline slides between them. */}
          <Tabs
            items={tabs}
            value={s.surface}
            onChange={(id) => s.setSurface(id as Surface)}
          />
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
            <TokenSparkline />
            <HealthDot />
            <Bell />
          </div>
          <Identity keymap={keymap} />
        </>
      }
    />
  );
}
