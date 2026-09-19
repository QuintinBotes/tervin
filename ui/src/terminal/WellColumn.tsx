/**
 * Form C of the Block well, drawn: a finished Block as a DOM card above the live grid.
 *
 * **A prototype built to be measured.** Nothing in the shipped tree imports this; form A
 * ships and is untouched. `wellc.ts` says why it exists and `docs/PERFORMANCE.md`'s section
 * "The glass well, form C" is what it was built for.
 *
 * The header is the product's own `BlockHeader`, not a stand-in, so the header half of a
 * card's cost is the real header's. What is a stand-in is everything else: a card is a
 * `div` per row and a `span` per run, with the geometry the design asks for and none of the
 * behaviour a card would need — no collapse, no copy control, no diff ground, no
 * scroll-into-view. A prototype that drew those would be answering a question nobody asked
 * yet, which is whether the interface is good; the question is what the rows cost.
 */

import { memo } from "react";

import type { BlockStatus } from "../lib/api";
import { BlockHeader } from "./BlockHeader";
import type { CardC, CellRun } from "./wellc";

/** One run, as the span that draws it. */
const Run = memo(function Run({ run }: { run: CellRun }) {
  const style: React.CSSProperties = {};
  if (run.fg) style.color = run.fg;
  if (run.bg) style.background = run.bg;
  if (run.bold) style.fontWeight = 600;
  if (run.dim) style.opacity = 0.6;
  if (run.italic) style.fontStyle = "italic";
  if (run.underline) style.textDecoration = "underline";
  if (run.strike) style.textDecoration = run.underline ? "underline line-through" : "line-through";
  // A run with no attribute at all draws no element: the common case in a terminal is
  // unstyled text, and a span that carries no style is a node the card pays for and the
  // reader cannot see. This is what keeps the element count near one per row rather than
  // one per attribute change nobody made.
  const bare =
    !run.fg && !run.bg && !run.bold && !run.dim && !run.italic && !run.underline && !run.strike;
  return bare ? <>{run.text}</> : <span style={style}>{run.text}</span>;
});

/** One finished Block. */
export const BlockCardC = memo(function BlockCardC({ card }: { card: CardC }) {
  return (
    <div className="wellc-card" data-block={card.blockId} data-testid="wellc-card">
      <div className="wellc-head">
        <BlockHeader
          command={card.command}
          status={card.status as BlockStatus}
          durationMs={card.durationMs}
          collapsed={false}
          agent={false}
          role={null}
          beganBeforeScrollback={false}
          rows={card.rows.length}
          filledRows={null}
          onToggle={() => {}}
        />
      </div>
      <div className="wellc-rows">
        {card.rows.map((row, index) => (
          // The index is the key because a row *is* its position in the Block: these cards
          // are read once and never re-ordered, so there is no identity for a key to track.
          // An empty row draws no character at all: its height is the stylesheet's, and a
          // blank-looking glyph in the source is exactly what the glyph census exists to
          // stop — the first version of this line used U+00A0 and was caught by it.
          <div className="wellc-row" key={index}>
            {row.map((run, r) => (
              <Run run={run} key={r} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
});

/** The column, oldest Block at the top, the live grid underneath it. */
export function WellC({ cards }: { cards: CardC[] }) {
  return (
    <div className="wellc-list" data-testid="wellc-list">
      {cards.map((card) => (
        <BlockCardC card={card} key={card.blockId} />
      ))}
    </div>
  );
}

/**
 * The prototype's own stylesheet, injected rather than added to `base.css`.
 *
 * `base.css` is the design system's and a prototype has no business in it. The values are
 * the ones the form C question is about: a 12px gap between cards, a 10px corner, and a
 * left gutter that costs the grid no columns, read off `docs/DESIGN.md` rather than
 * invented, so that what is measured is a card the design would recognise rather than a
 * stack of unstyled divs. Every colour is a token the chromes already write; the face and
 * the row height are the terminal's own and are put on the column by `wellc-probe.ts`,
 * because they are measurements of the user's font rather than values this file could know.
 */
export const WELLC_CSS = `
.wellc-column {
  overflow-y: auto;
  overflow-x: hidden;
  padding: 8px 0 4px 0;
  contain: layout;
}
.wellc-list { display: flex; flex-direction: column; gap: 12px; }
.wellc-card {
  border-radius: 10px;
  border: 1px solid var(--tervin-well-line);
  background: var(--tervin-well);
  overflow: hidden;
}
.wellc-head { position: relative; min-height: 1.4em; }
.wellc-rows {
  padding: 2px 8px 6px 14px;
  font: inherit;
  line-height: inherit;
  color: var(--tervin-well-ink);
  white-space: pre;
  tab-size: 8;
  /* base.css sets user-select: none on the body, "selection is enabled per surface, so a
     stray drag never selects chrome", and a card is a surface that has to opt in, the way
     the two other places in that file do. Written here rather than found the hard way: the
     first reading of the selection row took a drag that selected nothing, and the cause was
     this line's absence rather than the boundary the row exists to ask about. */
  user-select: text;
  -webkit-user-select: text;
}
.wellc-row { min-height: 1em; }
`;
