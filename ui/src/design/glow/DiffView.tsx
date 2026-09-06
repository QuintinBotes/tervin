/**
 * A diff, unified or side by side, with the agent that wrote each hunk named on it.
 *
 * **Attribution is the reason this component exists rather than a feature of it.** A diff in
 * a product where five agents write to one branch is unreadable without knowing which of
 * them wrote a line, and `docs/AGENTS.md`'s whole account of a review turns on it. So
 * `attribution` is a required prop and returning `null` from it is the caller saying *nobody
 * knows*, which draws no badge. It is not optional, because a call site that forgot it would
 * render a diff that looks complete and quietly answers the one question the surface is
 * for.
 *
 * **The badge is a word and a colour, never a colour alone.** Five roles is five hues nobody
 * has a key for; `Reviewer` beside the dot is what makes it readable, and the colour arrives
 * as `.glow-role-*` so the badge draws in `currentColor` and the border is a mix of it.
 *
 * **The tints are the chrome's own diff pair.** `--tervin-diff-add` and `--tervin-diff-del`
 * are the two tokens `applyChrome` writes for this and for nothing else, and they were the
 * last two names on `design/tokens.test.ts`'s defined-but-unread list. Each is already a
 * `color-mix` at 14% under every chrome, so the row's fill is the token itself rather than a
 * mix of a mix, and the three chromes disagree about the hue in a way a component must never
 * have to know: Paper's red is `#D77D79` and Glow's is `#F0716B`.
 *
 * **The container sits on `--tervin-well-alt`, which is the alt-screen floor.**
 * `Components.dc.html` draws it on its own `--wellalt`, so the second reader of the darkest
 * value any chrome writes is the design file's choice rather than this component's. It fits
 * the token's own argument rather than stretching it: a diff is somebody's source, read the
 * way a full-screen program's grid is read, and the floor is how the product says a surface
 * is being read that way. `themes.ts` records it at `wellAlt` and `docs/DESIGN.md` where the
 * two wells are argued.
 *
 * **The line is set in the *terminal's* face and not the chrome's.** `--font-mono` and not
 * `--font-meta`, which is the opposite call `.glow-field` makes about a variable's name and
 * is right for the same reason turned around: a variable's name is Tervin's chrome, and a
 * line of somebody's source is theirs, so it is set in the face they chose to read source
 * in.
 *
 * **Side by side is one grid rather than two scrolling panes.** Two panes that scroll
 * independently are a diff nobody can read across, which is the defect the layout exists to
 * avoid; the rows are one element split into two columns, so the halves cannot drift.
 */

import type { ReactNode } from "react";

export type HunkKind = "context" | "add" | "del";

export interface DiffLine {
  /** The line number in the file this side of the diff belongs to. */
  n: string;
  /** Unified git diffs retain both numberings; other callers can supply just n. */
  oldN?: string;
  /** A separate sign column when text is raw source without a leading marker. */
  sign?: string;
  /** The text, including its leading marker: `+ const sanitized = …`. */
  text: string;
  kind: HunkKind;
}

export interface DiffHunk {
  id: string;
  /** The lines, in file order. In side-by-side these are the left column. */
  lines: DiffLine[];
  /** The right column, where the caller has paired the two sides. */
  after?: DiffLine[];
}

/** Who wrote a hunk, and the role whose colour says so. */
export interface Attribution {
  agent: string;
  /** One of the five role ids, which is the class that carries the colour. */
  colour: "planner" | "coder" | "tester" | "reviewer" | "custom";
}

export interface DiffViewProps {
  hunks: DiffHunk[];
  mode: "unified" | "side-by-side";
  /**
   * Who wrote this hunk, or `null` where nobody knows.
   *
   * Required rather than optional. A diff with no attribution is the state this component
   * exists to remove, and `null` is a caller saying so on purpose.
   */
  attribution: (hunkId: string) => Attribution | null;
}

/** One line, in the shape both modes share. */
// Fifty pixels with eleven of padding holds five digits at the meta rung.
// design/columns.test.ts measures this bound against the bundled mono face.
const GUTTER = 50;
const GUTTER_PADDING = 11;
// Thirteen leaves a mono sign clear of the first source character at the meta rung.
const SIGN_COLUMN = 13;
const NUMBER_STYLE = { width: GUTTER, paddingRight: GUTTER_PADDING };

function Line({ line, badge }: { line: DiffLine; badge?: ReactNode }) {
  return (
    <>
      {line.oldN !== undefined && <span className="glow-diff-gutter" style={NUMBER_STYLE}>{line.oldN}</span>}
      <span className="glow-diff-gutter" style={NUMBER_STYLE}>{line.n}</span>
      {line.sign !== undefined && <span className="glow-diff-sign" style={{ width: SIGN_COLUMN }}>{line.sign}</span>}
      <span className="glow-diff-line">{line.text}</span>
      {badge}
    </>
  );
}

/** The tint class for a line, or nothing where it is context. */
function tint(kind: HunkKind): string {
  return kind === "context" ? "" : ` is-${kind}`;
}

export function DiffView({ hunks, mode, attribution }: DiffViewProps) {
  const split = mode === "side-by-side";

  return (
    <div className={`glow-diff${split ? " is-split" : ""}`}>
      {hunks.map((hunk) => {
        const by = attribution(hunk.id);
        // One badge per hunk and not per line: a hunk is the unit an agent wrote and a
        // badge on every line of a twenty-line change is twenty copies of one fact.
        const badge = by ? (
          <span className={`glow-diff-agent glow-role-${by.colour}`}>
            <span className="dot glow-diff-agent-dot" aria-hidden="true" />
            {by.agent}
          </span>
        ) : null;

        return hunk.lines.map((line, index) => {
          const right = hunk.after?.[index];
          return (
            <div
              // The tint is on the row in unified and on each half in side by side. A row
              // class in split mode would paint the untouched half of the pair the same
              // green as the change beside it, which is the one thing a two-column diff has
              // to get right.
              key={`${hunk.id}-${index}`}
              className={`glow-diff-row${split ? "" : tint(line.kind)}`}
            >
              {split ? (
                <>
                  {/* The badge goes on the hunk's first row whichever half is drawn there.
                      It sat on the right half alone until a review found what that costs: a
                      hunk that begins with a pure deletion has no right-hand line at all, so
                      the one thing this component exists to say went missing for exactly the
                      change a reviewer is most likely to be reading. */}
                  <span className={`glow-diff-side${tint(line.kind)}`}>
                    <Line line={line} badge={index === 0 && !right ? badge : undefined} />
                  </span>
                  <span className="glow-diff-rule" aria-hidden="true" />
                  <span className={`glow-diff-side${right ? tint(right.kind) : ""}`}>
                    {right ? <Line line={right} badge={index === 0 ? badge : undefined} /> : null}
                  </span>
                </>
              ) : (
                <Line line={line} badge={index === 0 ? badge : undefined} />
              )}
            </div>
          );
        });
      })}
    </div>
  );
}
