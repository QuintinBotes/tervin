/**
 * Markdown, parsed to values.
 *
 * ## Why this is here rather than a dependency
 *
 * Rendering a document that arrived with `git clone` inside a webview is the XSS
 * surface `docs/v1/specs/13-security-sweep.md` 13.4 names, and the CSP is the last
 * line rather than the first. The usual shape of the answer is a renderer that emits
 * an HTML string plus a sanitiser that removes the dangerous parts of it — two
 * libraries that have to agree, where being wrong is silent and the failure is remote
 * code in the process that holds the user's terminal.
 *
 * This module removes the class instead of filtering it. It parses to a tree of plain
 * values; `components/MarkdownView.tsx` turns that tree into React elements. There is
 * no HTML string anywhere on the path, so `dangerouslySetInnerHTML` is not called
 * because there is nothing to call it with, and raw HTML in the source is text like
 * any other text — `<script>alert(1)</script>` renders as those twenty-four
 * characters, which is what a viewer should show and what a sanitiser would have
 * deleted without saying so.
 *
 * The subset a viewer needs is small and bounded, which is what makes this a
 * reasonable thing to write rather than take. That is not true of `.gitignore`
 * matching or YAML, where this repository rightly depends on someone else's parser.
 *
 * ## What it understands
 *
 * Headings (ATX and setext), paragraphs, fenced code, indented lists, block quotes,
 * GFM tables, thematic breaks, inline code, links, images, emphasis and strong, hard
 * line breaks, backslash escapes.
 *
 * ## What it does not, stated rather than discovered
 *
 * - **Raw HTML is never rendered as markup.** A line that is only a tag is kept as a
 *   block of its own so the viewer can draw it quietly, but the characters are all
 *   there and none of them become elements.
 * - **Reference links and link definitions.** `[text][ref]` renders as written.
 * - **Footnotes, task-list checkboxes, strikethrough, autolinks in angle brackets,
 *   HTML entities.** All render as the characters in the file.
 * - **Indented code blocks** (four spaces). They collide with list continuation lines
 *   often enough in real documents that supporting one badly is worse than not
 *   supporting it; fenced code is what documents in this repository use.
 *
 * None of these are safety questions. Each is a document that renders plainer than it
 * would elsewhere, never one that renders wrongly.
 *
 * ## Links are classified here, and opened nowhere
 *
 * [`resolveTarget`] decides what a destination is: an external URL, a path, a place in
 * the same document, or a destination Tervin will not open. That decision is a
 * property of the string, so it is tested here rather than through a DOM. The viewer
 * acts on the answer and never on the raw text.
 */

/** What a link destination turns out to be, once it has been read. */
export type MdTarget =
  /** `http:`, `https:` or `mailto:` — the system browser's business, not this one's. */
  | { kind: "external"; url: string }
  /** A path, relative to the document or absolute. The host decides whether to open it. */
  | { kind: "path"; path: string; fragment: string | null }
  /** `#section`, a place in this same document. */
  | { kind: "anchor"; id: string }
  /** Not opened, and the reason is shown rather than the link silently doing nothing. */
  | { kind: "refused"; reason: string };

export type MdInline =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "emphasis"; content: MdInline[] }
  | { kind: "strong"; content: MdInline[] }
  | { kind: "link"; target: MdTarget; content: MdInline[] }
  /** Never fetched. See [`MdBlock`]'s note on images. */
  | { kind: "image"; alt: string; source: string }
  /** An explicit line break — two trailing spaces, or a trailing backslash. */
  | { kind: "break" };

export type MdBlock =
  | { kind: "heading"; level: number; id: string; content: MdInline[] }
  | { kind: "paragraph"; content: MdInline[] }
  /** `closed` is false when the fence ran to the end of the file without a partner. */
  | { kind: "code"; language: string | null; text: string; closed: boolean }
  | { kind: "list"; ordered: boolean; start: number; items: MdBlock[][] }
  | { kind: "quote"; blocks: MdBlock[] }
  | { kind: "table"; header: MdInline[][]; align: MdAlign[]; rows: MdInline[][][] }
  | { kind: "rule" }
  /**
   * A run of lines that are only HTML tags.
   *
   * Not a rendering of them — the text, kept whole, so the viewer can draw it as the
   * source it is instead of as prose. A README that wraps its header in `<div
   * align="center">` should not shout those characters at 14px, and it should not
   * hide them either: what a viewer shows and what the file says have to match.
   */
  | { kind: "html"; text: string };

export type MdAlign = "left" | "center" | "right" | null;

/**
 * How deep nesting is followed before the rest is kept as text.
 *
 * A quote inside a list inside a quote is three, and no document in this repository
 * goes past two. Eight leaves room for one nobody has written yet and bounds the
 * recursion, which matters because the input arrives with a clone: ten thousand `>`
 * characters on one line is a stack overflow in a parser that trusts its input, and a
 * stack overflow in the webview takes the terminal with it.
 */
const MAX_BLOCK_DEPTH = 8;

/**
 * The same bound for emphasis, links and the rest of the inline grammar.
 *
 * Lower than the block bound because inline nesting past three — bold inside a link
 * inside emphasis — is already unusual, and every level costs a scan of the remaining
 * text rather than a scan of the remaining lines.
 */
const MAX_INLINE_DEPTH = 6;

/** Per-document state that has to be shared across the recursion. */
interface Ctx {
  /** Heading slugs already used, so two "## Status" headings get distinct anchors. */
  seen: Map<string, number>;
}

const BLANK = /^[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*([^`]*)$/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const QUOTE = /^ {0,3}>[ ]?/;
const LIST = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(.*)$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
/** A GFM delimiter row: `| --- | :--: |`, with or without the outer pipes. */
const TABLE_DELIM = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
/** A line that is nothing but a tag. Kept as source; see the `html` block. */
const HTML_LINE = /^ {0,3}<\/?[A-Za-z][^>]*>[ \t]*$/;

/** Parse a whole document. */
export function parseMarkdown(source: string): MdBlock[] {
  // A CRLF file is a file someone edited on Windows, not a different format.
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  return parseBlocks(lines, { seen: new Map() }, 0);
}

function parseBlocks(lines: string[], ctx: Ctx, depth: number): MdBlock[] {
  const out: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    if (BLANK.test(line)) {
      i += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1]!;
      const language = fence[2]!.trim() || null;
      const body: string[] = [];
      let closed = false;
      // A closing fence is the same character, at least as long, and carries no info
      // string. Longer opening fences exist so that a document can show a fence.
      const close = new RegExp(
        `^ {0,3}${marker[0] === "`" ? "`" : "~"}{${marker.length},}[ \t]*$`,
      );
      i += 1;
      while (i < lines.length) {
        const candidate = lines[i]!;
        if (close.test(candidate)) {
          closed = true;
          i += 1;
          break;
        }
        body.push(candidate);
        i += 1;
      }
      out.push({ kind: "code", language, text: body.join("\n"), closed });
      continue;
    }

    const atx = ATX.exec(line);
    if (atx) {
      const level = atx[1]!.length;
      // Closing hashes are decoration in ATX headings: `## Title ##`.
      const text = (atx[2] ?? "").replace(/[ \t]+#+[ \t]*$/, "");
      out.push({
        kind: "heading",
        level,
        id: slug(text, ctx.seen),
        content: parseInline(text, 0),
      });
      i += 1;
      continue;
    }

    if (RULE.test(line)) {
      out.push({ kind: "rule" });
      i += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]!)) {
        body.push(lines[i]!.replace(QUOTE, ""));
        i += 1;
      }
      out.push({
        kind: "quote",
        blocks: depth < MAX_BLOCK_DEPTH ? parseBlocks(body, ctx, depth + 1) : plain(body),
      });
      continue;
    }

    const list = LIST.exec(line);
    if (list) {
      const [block, next] = parseList(lines, i, ctx, depth);
      out.push(block);
      i = next;
      continue;
    }

    if (line.includes("|") && i + 1 < lines.length && isDelimiterRow(lines[i + 1]!)) {
      const [block, next] = parseTable(lines, i);
      out.push(block);
      i = next;
      continue;
    }

    if (HTML_LINE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && HTML_LINE.test(lines[i]!)) {
        body.push(lines[i]!.trim());
        i += 1;
      }
      out.push({ kind: "html", text: body.join("\n") });
      continue;
    }

    // A paragraph runs to the first blank line or the first line that starts
    // something else — with one exception, which is a setext underline turning the
    // paragraph so far into a heading.
    const para: string[] = [];
    let heading: number | null = null;
    while (i < lines.length) {
      const candidate = lines[i]!;
      if (BLANK.test(candidate)) break;
      const setext = SETEXT.exec(candidate);
      if (setext && para.length > 0) {
        heading = setext[1]!.startsWith("=") ? 1 : 2;
        i += 1;
        break;
      }
      if (para.length > 0 && startsAnotherBlock(candidate)) break;
      para.push(candidate);
      i += 1;
    }
    const text = para.join("\n").trim();
    if (text.length === 0) continue;
    if (heading !== null) {
      out.push({
        kind: "heading",
        level: heading,
        id: slug(text, ctx.seen),
        content: parseInline(text, 0),
      });
    } else {
      out.push({ kind: "paragraph", content: parseInline(text, 0) });
    }
  }

  return out;
}

/** Whether a line inside a running paragraph begins a different block. */
function startsAnotherBlock(line: string): boolean {
  return (
    FENCE.test(line) || ATX.test(line) || RULE.test(line) || QUOTE.test(line) || LIST.test(line)
  );
}

/** The fallback at the depth bound: everything left, as paragraphs of its own text. */
function plain(lines: string[]): MdBlock[] {
  const text = lines.join("\n").trim();
  return text ? [{ kind: "paragraph", content: [{ kind: "text", text }] }] : [];
}

/**
 * One list, from its first marker to the first line that is not part of it.
 *
 * Items are parsed as blocks, so a fenced code block or a nested list inside an item
 * is the same code path as one at the top level. What decides membership is the
 * column the item's content starts in: a line indented at least that far belongs to
 * the item, and a line that is not indented and is not blank continues the item's
 * last paragraph — the "lazy continuation" every markdown document relies on without
 * knowing it has a name.
 */
function parseList(lines: string[], start: number, ctx: Ctx, depth: number): [MdBlock, number] {
  const first = LIST.exec(lines[start]!)!;
  const markerIndent = width(first[1]!);
  const ordered = /\d/.test(first[2]!);
  const startNumber = ordered ? parseInt(first[2]!, 10) : 1;

  const items: string[][] = [];
  let i = start;

  while (i < lines.length) {
    const marker = LIST.exec(lines[i]!);
    if (!marker) break;
    if (width(marker[1]!) !== markerIndent) break;
    // A `-` list and a `1.` list are two lists even when they touch, because they
    // are drawn differently and numbering one from the other would invent a number.
    if (/\d/.test(marker[2]!) !== ordered) break;
    if (RULE.test(lines[i]!)) break;

    const contentIndent = width(marker[1]!) + marker[2]!.length + width(marker[3]!);
    const item: string[] = [marker[4]!];
    i += 1;

    let blanks = 0;
    while (i < lines.length) {
      const candidate = lines[i]!;
      if (BLANK.test(candidate)) {
        blanks += 1;
        // Two blank lines end a list outright, which is the only way a document can
        // say "this paragraph is not part of the last bullet".
        if (blanks >= 2) break;
        item.push("");
        i += 1;
        continue;
      }
      const indent = leadingWidth(candidate);
      if (indent >= contentIndent) {
        item.push(dedent(candidate, contentIndent));
        blanks = 0;
        i += 1;
        continue;
      }
      // A dedented line ends the item unless it is a lazy paragraph continuation,
      // which needs the previous line to have been text rather than a blank.
      if (blanks === 0 && !startsAnotherBlock(candidate)) {
        item.push(candidate.trim());
        i += 1;
        continue;
      }
      break;
    }

    // Trailing blanks inside an item are separation from the next one, not content.
    while (item.length > 0 && BLANK.test(item[item.length - 1]!)) item.pop();
    items.push(item);

    if (blanks >= 2) break;
  }

  return [
    {
      kind: "list",
      ordered,
      start: startNumber,
      items: items.map((item) =>
        depth < MAX_BLOCK_DEPTH ? parseBlocks(item, ctx, depth + 1) : plain(item),
      ),
    },
    i,
  ];
}

/** A GFM table: a header row, a delimiter row that sets alignment, then body rows. */
function parseTable(lines: string[], start: number): [MdBlock, number] {
  const header = splitRow(lines[start]!);
  const align = splitRow(lines[start + 1]!).map(alignmentOf);
  const rows: MdInline[][][] = [];
  let i = start + 2;
  while (i < lines.length && lines[i]!.includes("|") && !BLANK.test(lines[i]!)) {
    const cells = splitRow(lines[i]!);
    // Ragged rows are normal in hand-written tables. Padded rather than dropped: a
    // row the viewer refuses to draw is a row the reader never learns exists.
    while (cells.length < header.length) cells.push("");
    rows.push(cells.slice(0, header.length).map((cell) => parseInline(cell, 0)));
    i += 1;
  }
  return [
    {
      kind: "table",
      header: header.map((cell) => parseInline(cell, 0)),
      align: header.map((_, n) => align[n] ?? null),
      rows,
    },
    i,
  ];
}

function isDelimiterRow(line: string): boolean {
  return line.includes("-") && TABLE_DELIM.test(line);
}

function alignmentOf(cell: string): MdAlign {
  const text = cell.trim();
  const left = text.startsWith(":");
  const right = text.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
}

/**
 * Split a table row on its cell boundaries.
 *
 * Hand-written rather than a regex with a lookbehind, because the thing that has to
 * be got right is `\|` inside a cell — a table of shell commands in this repository's
 * own README has one in `curl … | sh`.
 */
function splitRow(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let i = 0;
  const text = line.trim();
  const body = text.startsWith("|") ? text.slice(1) : text;
  while (i < body.length) {
    const ch = body[i]!;
    if (ch === "\\" && i + 1 < body.length) {
      current += body[i + 1];
      i += 2;
      continue;
    }
    if (ch === "|") {
      cells.push(current.trim());
      current = "";
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }
  if (current.trim().length > 0 || cells.length === 0) cells.push(current.trim());
  return cells;
}

/** A tab counts as four columns, which is what every list in a document assumes. */
function width(text: string): number {
  let n = 0;
  for (const ch of text) n += ch === "\t" ? 4 : 1;
  return n;
}

function leadingWidth(line: string): number {
  return width(line.slice(0, line.length - line.trimStart().length));
}

function dedent(line: string, columns: number): string {
  let removed = 0;
  let i = 0;
  while (i < line.length && removed < columns) {
    const ch = line[i]!;
    if (ch === " ") removed += 1;
    else if (ch === "\t") removed += 4;
    else break;
    i += 1;
  }
  return line.slice(i);
}

/**
 * A heading's anchor, in GitHub's shape so a table of contents copied from there works.
 *
 * Lower-cased, punctuation dropped, spaces to hyphens, and a numeric suffix when a
 * document uses the same heading twice — which `README.md` does, and without the
 * suffix its second "Notes" would jump to its first.
 */
export function slug(text: string, seen?: Map<string, number>): string {
  const base =
    text
      .toLowerCase()
      .replace(/[`*_~[\]()<>#]/g, "")
      .trim()
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .replace(/\s+/g, "-") || "section";
  if (!seen) return base;
  const used = seen.get(base) ?? 0;
  seen.set(base, used + 1);
  return used === 0 ? base : `${base}-${used}`;
}

/**
 * Decide what a link destination is.
 *
 * An allow-list of schemes, never a search for the dangerous ones. A blacklist answers
 * a different question every time a platform gives a scheme a meaning — `javascript:`
 * is the one everybody remembers, and `data:`, `vbscript:` and `file:` are each their
 * own version of the same problem. Three schemes are opened; everything with a colon
 * before its first slash is refused by name, and the name is shown so a reader knows a
 * link was there rather than wondering why the words are not clickable.
 *
 * The viewer never puts any of this in an `href`. That is belt and braces on purpose:
 * this function is the decision, and an anchor that cannot navigate is the reason a
 * mistake in it cannot become navigation.
 */
export function resolveTarget(raw: string): MdTarget {
  const href = raw.trim();
  if (href.length === 0) {
    return { kind: "refused", reason: "This link has no destination." };
  }
  // A control character in a destination is either an encoding accident or an attempt
  // to break a check that reads the string differently from whatever consumes it.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(href)) {
    return { kind: "refused", reason: "This link's destination contains control characters." };
  }
  if (href.startsWith("#")) {
    return { kind: "anchor", id: href.slice(1).toLowerCase() };
  }
  if (href.startsWith("//")) {
    // `//host/path` is a URL that inherits the page's scheme. There is no page scheme
    // worth inheriting here, and reading it as a path would silently look for a
    // directory named after somebody's domain.
    return {
      kind: "refused",
      reason: "This link starts with // and names a host rather than a path.",
    };
  }
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(href);
  if (scheme) {
    const name = scheme[1]!.toLowerCase();
    if (name === "http" || name === "https" || name === "mailto") {
      return { kind: "external", url: href };
    }
    return { kind: "refused", reason: `${name}: is not a scheme Tervin opens.` };
  }
  // A path, with a fragment that belongs to the document at the far end rather than
  // to the filesystem. Split rather than dropped so `DESIGN.md#tokens` opens the file.
  const hash = href.indexOf("#");
  const path = hash === -1 ? href : href.slice(0, hash);
  const fragment = hash === -1 ? null : href.slice(hash + 1).toLowerCase();
  if (path.length === 0) {
    return { kind: "anchor", id: fragment ?? "" };
  }
  return { kind: "path", path: decodeSpaces(path), fragment };
}

/**
 * `%20` back to a space, and nothing else.
 *
 * `decodeURIComponent` on a whole path is how `%2e%2e%2f` becomes `../`, and this
 * string is on its way to a filesystem. A space is the one escape documents actually
 * carry, because a file name with a space in it cannot be written any other way.
 */
function decodeSpaces(path: string): string {
  return path.replace(/%20/g, " ");
}

/**
 * Inline content, scanned left to right.
 *
 * One pass with an explicit cursor rather than a chain of regex replacements: a
 * replacement chain cannot know that the `*` it is looking at is inside a code span,
 * and `` `a * b` `` in a document is not emphasis.
 */
export function parseInline(source: string, depth: number): MdInline[] {
  const out: MdInline[] = [];
  let text = "";
  let i = 0;

  const flush = () => {
    if (text.length > 0) {
      out.push({ kind: "text", text });
      text = "";
    }
  };

  while (i < source.length) {
    const ch = source[i]!;

    if (ch === "\\" && i + 1 < source.length) {
      const next = source[i + 1]!;
      if (next === "\n") {
        // A trailing backslash is a hard break, which is the half of the rule that
        // survives an editor stripping trailing whitespace.
        flush();
        out.push({ kind: "break" });
        i += 2;
        continue;
      }
      if (/[\\`*_{}[\]()#+\-.!|>~]/.test(next)) {
        text += next;
        i += 2;
        continue;
      }
      text += ch;
      i += 1;
      continue;
    }

    if (ch === "\n") {
      // Two spaces before the newline is the other spelling of a hard break; anything
      // else is a soft break, which is a space, because the source wraps at a column
      // the reader's window knows nothing about. Read before the flush, since the
      // trailing spaces are still sitting in the pending text.
      const hard = text.endsWith("  ");
      text = text.replace(/[ \t]+$/, "");
      flush();
      out.push(hard ? { kind: "break" } : { kind: "text", text: " " });
      i += 1;
      continue;
    }

    if (ch === "`") {
      const run = countRun(source, i, "`");
      const close = findRun(source, i + run, "`", run);
      if (close !== -1) {
        flush();
        // One space either side is stripped, which is how a code span holds a
        // backtick: `` ` `` is a backtick, not an empty span beside a space.
        let inner = source.slice(i + run, close);
        if (inner.startsWith(" ") && inner.endsWith(" ") && inner.trim().length > 0) {
          inner = inner.slice(1, -1);
        }
        out.push({ kind: "code", text: inner.replace(/\n/g, " ") });
        i = close + run;
        continue;
      }
      text += ch;
      i += 1;
      continue;
    }

    if (ch === "!" && source[i + 1] === "[") {
      const parsed = readLink(source, i + 1);
      if (parsed) {
        flush();
        out.push({ kind: "image", alt: parsed.label, source: parsed.destination });
        i = parsed.end;
        continue;
      }
    }

    if (ch === "[") {
      const parsed = readLink(source, i);
      if (parsed) {
        flush();
        out.push({
          kind: "link",
          target: resolveTarget(parsed.destination),
          content:
            depth < MAX_INLINE_DEPTH
              ? parseInline(parsed.label, depth + 1)
              : [{ kind: "text", text: parsed.label }],
        });
        i = parsed.end;
        continue;
      }
    }

    if (ch === "*" || ch === "_") {
      const run = countRun(source, i, ch);
      const marks = run >= 2 ? 2 : 1;
      if (canOpen(source, i, ch)) {
        const close = findEmphasisClose(source, i + marks, ch, marks);
        if (close !== -1) {
          const inner = source.slice(i + marks, close);
          flush();
          const content: MdInline[] =
            depth < MAX_INLINE_DEPTH
              ? parseInline(inner, depth + 1)
              : [{ kind: "text", text: inner }];
          out.push(marks === 2 ? { kind: "strong", content } : { kind: "emphasis", content });
          i = close + marks;
          continue;
        }
      }
      text += source.slice(i, i + run);
      i += run;
      continue;
    }

    text += ch;
    i += 1;
  }

  flush();
  return out;
}

/** How many of `ch` start at `at`. */
function countRun(source: string, at: number, ch: string): number {
  let n = 0;
  while (at + n < source.length && source[at + n] === ch) n += 1;
  return n;
}

/** The index of the next run of exactly `length` backticks, or -1. */
function findRun(source: string, from: number, ch: string, length: number): number {
  let i = from;
  while (i < source.length) {
    if (source[i] === ch) {
      const run = countRun(source, i, ch);
      if (run === length) return i;
      i += run;
      continue;
    }
    i += 1;
  }
  return -1;
}

/**
 * Whether a `*` or `_` at this position can open emphasis.
 *
 * `_` is the one that matters: `snake_case_name` and `__init__` are identifiers, not
 * emphasis, and a viewer that italicised half of one would be misreading a document
 * about code. So `_` opens only where a word does not continue through it. `*` has no
 * such use inside a word and needs only a non-space after it.
 */
function canOpen(source: string, at: number, ch: string): boolean {
  const run = countRun(source, at, ch);
  const after = source[at + run];
  if (after === undefined || /\s/.test(after)) return false;
  if (ch === "_") {
    const before = at === 0 ? "" : source[at - 1]!;
    if (/[\p{L}\p{N}]/u.test(before)) return false;
  }
  return true;
}

/** The index of the run that closes emphasis opened with `marks` of `ch`, or -1. */
function findEmphasisClose(source: string, from: number, ch: string, marks: number): number {
  let i = from;
  while (i < source.length) {
    if (source[i] === "\\") {
      i += 2;
      continue;
    }
    if (source[i] === "`") {
      // A delimiter inside a code span closes nothing.
      const run = countRun(source, i, "`");
      const close = findRun(source, i + run, "`", run);
      i = close === -1 ? i + run : close + run;
      continue;
    }
    if (source[i] === ch) {
      const run = countRun(source, i, ch);
      const before = source[i - 1]!;
      const closes = run >= marks && !/\s/.test(before) && i > from;
      if (closes && ch === "_") {
        const after = source[i + run];
        if (after !== undefined && /[\p{L}\p{N}]/u.test(after)) {
          i += run;
          continue;
        }
      }
      if (closes) return i;
      i += run;
      continue;
    }
    i += 1;
  }
  return -1;
}

/**
 * Read `[label](destination)` starting at the `[`.
 *
 * Both halves count their own brackets, because a link label can contain a bracketed
 * word and a destination can contain a parenthesised one — a URL ending `(disambiguation)`
 * is the case everyone's parser gets wrong once.
 */
function readLink(
  source: string,
  at: number,
): { label: string; destination: string; end: number } | null {
  let i = at + 1;
  let depth = 1;
  while (i < source.length && depth > 0) {
    const ch = source[i]!;
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === "[") depth += 1;
    else if (ch === "]") depth -= 1;
    if (depth === 0) break;
    i += 1;
  }
  if (depth !== 0 || source[i + 1] !== "(") return null;
  const label = source.slice(at + 1, i);

  let j = i + 2;
  let parens = 1;
  while (j < source.length && parens > 0) {
    const ch = source[j]!;
    if (ch === "\\") {
      j += 2;
      continue;
    }
    if (ch === "(") parens += 1;
    else if (ch === ")") parens -= 1;
    if (parens === 0) break;
    j += 1;
  }
  if (parens !== 0) return null;

  let destination = source.slice(i + 2, j).trim();
  // `<...>` around a destination is how a document writes one with a space in it.
  if (destination.startsWith("<") && destination.endsWith(">")) {
    destination = destination.slice(1, -1);
  } else {
    // Anything after whitespace is a title, which this viewer does not show — a
    // tooltip carrying text nobody can see on a touchpad is not worth the surface.
    const space = destination.search(/\s/);
    if (space !== -1) destination = destination.slice(0, space);
  }
  return { label, destination, end: j + 1 };
}

/** The plain text of an inline run, for a heading anchor or a `title`. */
export function inlineText(content: MdInline[]): string {
  return content
    .map((node) => {
      switch (node.kind) {
        case "text":
        case "code":
          return node.text;
        case "emphasis":
        case "strong":
        case "link":
          return inlineText(node.content);
        case "image":
          return node.alt;
        case "break":
          return " ";
      }
    })
    .join("");
}
