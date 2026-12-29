/**
 * Putting back together the lines a program broke at the edge of the terminal (#978).
 *
 * A line the terminal wrapped is one line already. This is for a program that counted the
 * columns itself and wrote a line break there, which leaves one piece of evidence: the line
 * fills the width exactly and the text goes on at the very start of the next. Nothing less is
 * joined. A program that breaks between words, or inside a margin, leaves nothing that tells its
 * breaks from its lines.
 */

/** A rule or a table's edge fills the width because it was drawn to, and nothing follows on. */
const DRAWN = /[\u2500-\u259f|]$|([-=_*#~+.])\1\1$/;

/**
 * `lines` with every such break taken out, and how many there were.
 *
 * `width` measures text in cells. `lead` is the column the first line starts at, for a
 * selection that begins partway along one.
 */
export function rejoin(
  lines: readonly string[],
  columns: number,
  width: (text: string) => number,
  lead = 0,
): { text: string; joined: number } {
  let text = "";
  let joined = 0;
  lines.forEach((line, i) => {
    text += line;
    const next = lines[i + 1];
    if (next === undefined) return;
    const full = width(line) + (i === 0 ? lead : 0) === columns;
    if (full && /^[^\s\u2500-\u259f|]/.test(next) && /\S$/.test(line) && !DRAWN.test(line)) joined += 1;
    else text += "\n";
  });
  return { text, joined };
}
