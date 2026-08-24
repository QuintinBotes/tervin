/**
 * Taking steps out of a plan the agent wrote as prose.
 *
 * The adapter refuses to do this, and that refusal stays: `plan.proposed` carries no
 * steps for a written plan, because splitting the markdown would make Tervin assert a
 * structure the agent did not state. This is the other half of that decision rather than
 * a reversal of it — **the structure produced here is the reader's, and the surface says
 * so.** Nothing derived by this function is ever presented as what the agent proposed.
 *
 * That distinction is not a formality. A plan sent back to an agent as "here are your
 * steps, reordered" when the agent never enumerated any is Tervin putting words in its
 * mouth; the same list sent as "here is how I want this done" is a person revising a
 * document, which is what the Plan surface is for.
 *
 * ## What counts as a step
 *
 * An **ordered list**, and nothing else. A plan that numbers its work has said where the
 * steps are; one that does not has not, and guessing from headings would turn "Context"
 * and "Open question" into things to be executed in order — which is exactly the class
 * of mistake the adapter's refusal avoids. Where there is no ordered list this answers
 * with none, and the surface offers nothing rather than offering a bad list.
 *
 * The **longest** ordered list, because a plan usually numbers its steps once and may
 * number something else in passing — a two-item list under "Open question" is not the
 * plan. Ties go to the first, which is the one a reader meets.
 */
import { parseMarkdown, type MdBlock, type MdInline } from "./markdown";

/** Flatten inline markup back to the text a person reads. */
function inlineText(nodes: MdInline[]): string {
  return nodes
    .map((node) => {
      const n = node as { kind?: string; text?: string; alt?: string; content?: MdInline[] };
      // `text` on a text or code span, `content` on emphasis, strong and a link — the
      // words inside the markup rather than the markup, because a step reading
      // "Fix price_with_tax in" has lost the half that says where.
      if (typeof n.text === "string") return n.text;
      if (Array.isArray(n.content)) return inlineText(n.content);
      // An image's alt text is what a reader would have read; a break is a space.
      if (typeof n.alt === "string") return n.alt;
      return n.kind === "break" ? " " : "";
    })
    .join("");
}

/** The readable text of one block, ignoring anything that is not prose. */
function blockText(block: MdBlock): string {
  const b = block as { kind: string; content?: MdInline[]; text?: string };
  // `content` on a paragraph and a heading, `text` on a code fence. A step written as a
  // fenced command is still a step, so both are read.
  if (Array.isArray(b.content)) return inlineText(b.content);
  if (typeof b.text === "string") return b.text;
  return "";
}

/** Every ordered list in the document, outermost first, each as its items' first lines. */
function orderedLists(blocks: MdBlock[], found: string[][] = []): string[][] {
  for (const block of blocks) {
    const b = block as { kind: string; ordered?: boolean; items?: MdBlock[][] };
    if (b.kind === "list" && Array.isArray(b.items)) {
      if (b.ordered) {
        // The item's first block is its own sentence; anything nested under it is
        // detail belonging to that step rather than a step of its own.
        found.push(
          b.items
            .map((item) => (item[0] ? blockText(item[0]).trim() : ""))
            .filter((text) => text.length > 0),
        );
      }
      for (const item of b.items) orderedLists(item, found);
    }
  }
  return found;
}

/**
 * The steps a reader could take out of this plan, or none.
 *
 * "None" is a real answer and the common one for a plan written as prose. A caller that
 * treats an empty list as a parse failure has misread this: it means the document did not
 * number its work, and inventing a numbering for it is the thing being refused.
 */
export function stepsFromMarkdown(source: string): string[] {
  if (!source.trim()) return [];
  let blocks: MdBlock[];
  try {
    blocks = parseMarkdown(source);
  } catch {
    // A plan is somebody's prose and may be anything. Failing to parse it is not worth a
    // notice; it is worth offering no steps.
    return [];
  }
  const lists = orderedLists(blocks);
  if (lists.length === 0) return [];
  // The longest, ties to the first — see the note at the top of this file.
  let best = lists[0]!;
  for (const list of lists) {
    if (list.length > best.length) best = list;
  }
  // One item is a list in markdown and is not a plan's worth of steps; offering to
  // "reorder" it would be a control with nothing to do.
  return best.length > 1 ? best : [];
}

/**
 * Write a reader's ordering back into the document it came from.
 *
 * A plan and the steps taken out of it must not drift: reorder three steps, look back at
 * the document, and a list still in the old order is the surface disagreeing with
 * itself — and worse, the document is what a new Thread is given, so the disagreement
 * would decide what actually ran.
 *
 * Only the list this function's counterpart chose is rewritten. Everything around it —
 * the context, the verification, the open question — is the agent's prose and is left
 * exactly as written, because reordering steps is not a licence to touch the rest.
 *
 * The numbering is rewritten from one, so a plan with a step removed reads `1. 2. 3.`
 * rather than keeping the gap. Nested detail under a step travels with it.
 */
export function applyStepsToMarkdown(source: string, steps: readonly string[]): string {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const ordered = /^(\s*)(\d+)([.)])(\s+)(.*)$/;

  // The run of top-level numbered lines that `stepsFromMarkdown` would have picked: the
  // longest one, ties to the first. Found on the raw lines rather than through the
  // parser, because what is being produced here is text and the parser cannot write it.
  let best: { start: number; end: number; count: number } | null = null;
  let i = 0;
  while (i < lines.length) {
    if (!ordered.test(lines[i] ?? "")) {
      i += 1;
      continue;
    }
    const start = i;
    let count = 0;
    let end = i;
    while (i < lines.length) {
      const line = lines[i] ?? "";
      if (ordered.test(line)) {
        count += 1;
        end = i;
        i += 1;
        continue;
      }
      // A blank line or an indented continuation belongs to the item above it; anything
      // else ends the list.
      if (line.trim() === "" || /^\s+\S/.test(line)) {
        end = i;
        i += 1;
        continue;
      }
      break;
    }
    if (count > 1 && (!best || count > best.count)) best = { start, end, count };
  }

  if (!best) return source;

  // Trailing blanks belong to the document, not to the list.
  let end = best.end;
  while (end > best.start && (lines[end] ?? "").trim() === "") end -= 1;

  const indent = ordered.exec(lines[best.start] ?? "")?.[1] ?? "";
  const marker = ordered.exec(lines[best.start] ?? "")?.[3] ?? ".";
  const rewritten = steps.map((text, n) => `${indent}${n + 1}${marker} ${text}`);

  return [...lines.slice(0, best.start), ...rewritten, ...lines.slice(end + 1)].join("\n");
}
