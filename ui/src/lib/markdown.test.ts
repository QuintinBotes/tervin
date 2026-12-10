/**
 * What the markdown parser makes of a document, including a document written to hurt.
 *
 * Two halves. The first is the grammar: real constructs out of this repository's own
 * documents, because a parser tested only against examples it was written from is a
 * parser tested against its author's memory. `README.md` is read off disk rather than
 * pasted in — it is the document spec 06.4 names, it is edited by people who are not
 * thinking about this file, and a construct that arrives in it later should turn this
 * red rather than render as pipe characters in the viewer.
 *
 * The second is the refusals. Every link destination is classified here and the
 * classification is a property of a string, so `javascript:`, `data:` and `//host`
 * are decided in this file and asserted again through a real DOM in
 * `components/markdown.dom.test.tsx`. Both, because these are the two ways the same
 * mistake reaches a user: a target that should have been refused, and a refused
 * target that reached an attribute anyway.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  inlineText,
  parseInline,
  parseMarkdown,
  resolveTarget,
  slug,
  type MdBlock,
  type MdInline,
} from "./markdown";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");

/** Every block of a kind, at the top level. */
function blocksOfKind<K extends MdBlock["kind"]>(
  blocks: MdBlock[],
  kind: K,
): Extract<MdBlock, { kind: K }>[] {
  return blocks.filter((b): b is Extract<MdBlock, { kind: K }> => b.kind === kind);
}

/** Every block in the document, including the ones inside quotes and list items. */
function everyBlock(blocks: MdBlock[]): MdBlock[] {
  const out: MdBlock[] = [];
  for (const block of blocks) {
    out.push(block);
    if (block.kind === "quote") out.push(...everyBlock(block.blocks));
    if (block.kind === "list") for (const item of block.items) out.push(...everyBlock(item));
  }
  return out;
}

/** Every inline node in the document, flattened. */
function everyInline(blocks: MdBlock[]): MdInline[] {
  const out: MdInline[] = [];
  const walk = (nodes: MdInline[]) => {
    for (const node of nodes) {
      out.push(node);
      if (node.kind === "emphasis" || node.kind === "strong" || node.kind === "link") {
        walk(node.content);
      }
    }
  };
  for (const block of everyBlock(blocks)) {
    if (block.kind === "paragraph" || block.kind === "heading") walk(block.content);
    if (block.kind === "table") {
      for (const cell of block.header) walk(cell);
      for (const row of block.rows) for (const cell of row) walk(cell);
    }
  }
  return out;
}

describe("the repository's own README parses into the document it is", () => {
  const source = readFileSync(join(REPO, "README.md"), "utf8");
  const blocks = parseMarkdown(source);

  it("finds the title, the sections under it, and no empty document", () => {
    const headings = everyBlock(blocks).filter((b) => b.kind === "heading");
    expect(headings.length).toBeGreaterThan(10);
    const titles = headings.map((h) => (h.kind === "heading" ? inlineText(h.content) : ""));
    expect(titles).toContain("Tervin");
    expect(titles).toContain("The one promise");
  });

  it("keeps every shell block fenced rather than folding it into prose", () => {
    const code = everyBlock(blocks).filter((b) => b.kind === "code");
    expect(code.length).toBeGreaterThan(3);
    for (const block of code) {
      if (block.kind !== "code") continue;
      // An unclosed fence swallows the rest of the file, which is the failure that
      // makes a viewer show a README as one grey box.
      expect(block.closed, `a fence was never closed: ${block.text.slice(0, 40)}`).toBe(true);
    }
    // The build command, since 2026-09-01; it was the `curl … install.sh` line until the
    // install routes went and building from source became the one way in.
    const build = code.find((b) => b.kind === "code" && b.text.includes("pnpm app:build"));
    expect(build, "the build command is not in a code block").toBeDefined();
  });

  it("reads the runtime table as a table, and leaves a pipe inside a command alone", () => {
    const tables = blocksOfKind(blocks, "table");
    // Found by their headers, not by their position. The count was pinned at 2 and the
    // index was the lookup, so a third table anywhere in the file — the keybindings one
    // now above this section — failed here while the parser was doing exactly the right
    // thing. That is the same mistake the comment below already records about pinning a
    // column count, made one level up, and it deserves the same answer: this is a test
    // about a parser, so what it holds still should be what the parser produces from a
    // given table, not how many tables somebody has written since.
    const byHeader = (first: string) =>
      tables.find((t) => t.header.length > 0 && inlineText(t.header[0]!) === first);
    expect(tables.length).toBeGreaterThanOrEqual(2);

    const runtimes = byHeader("Runtime")!;
    expect(runtimes, "no table headed Runtime").toBeDefined();
    expect(runtimes.header.map(inlineText)).toEqual(["Runtime", "How", "Real permission gate?"]);
    expect(runtimes.rows.length).toBe(4);

    // `curl … install.sh \| sh`: an escaped pipe inside a cell. Split naively, this row
    // gains a column and every cell after it moves one to the left. README's install-route
    // table carried that row until 2026-09-01, when the routes went with the release
    // pipeline, so the row is held here as the exact text it was rather than looked up in a
    // table the README no longer has. The claim is that no row gained a column, not how many
    // columns the table has: a pinned 3 once failed here while the parser was doing exactly
    // the right thing, which is the wrong way round for a test about a parser.
    const routes = blocksOfKind(
      parseMarkdown(
        [
          "| Route | Gatekeeper prompt? | `tervin` on `PATH`? | Notes |",
          "| --- | --- | --- | --- |",
          "| `curl … install.sh \\| sh` | **No** | No | Never uses `sudo`. |",
          "| Build from source | **No** | No | Your checkout. |",
        ].join("\n"),
      ),
      "table",
    )[0]!;
    expect(routes, "the inline route table did not parse as a table").toBeDefined();
    expect(routes.header.length).toBeGreaterThan(2);
    for (const row of routes.rows) expect(row.length).toBe(routes.header.length);
    const curl = routes.rows.find((row) => inlineText(row[0]!).includes("curl"));
    expect(inlineText(curl![0]!)).toContain("| sh");
  });

  it("keeps the HTML the README wraps its header in as text, never as markup", () => {
    const html = blocksOfKind(blocks, "html");
    expect(html.length).toBeGreaterThan(0);
    const text = html.map((b) => b.text).join("\n");
    expect(text).toContain('<div align="center">');
    expect(text).toContain("<img");
    // Nothing was invented from it: an `<img>` in the source must not become an
    // image node, because the viewer would then be deciding to fetch something.
    expect(everyInline(blocks).some((n) => n.kind === "image")).toBe(false);
  });

  it("gives every heading its own anchor even where two share a name", () => {
    const headings = everyBlock(blocks).filter((b) => b.kind === "heading");
    const ids = headings.map((h) => (h.kind === "heading" ? h.id : ""));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id.length).toBeGreaterThan(0);
  });

  it("parses the whole file, not a prefix of it", () => {
    // A parser that lost its place mid-document — an unclosed fence, a table that
    // swallowed the rest — passes every assertion above and drops the tail in
    // silence. So: the file's own last line, and enough blocks to be the document.
    //
    // 80, and it was 90 when the README was 303 lines. The 2026-08-29 rewrite cut it to
    // 181 and 88 blocks, so the old floor was failing on a shorter document rather than
    // on a parser that dropped one. The floor is worth keeping and worth being loose:
    // the assertion below is what actually proves the tail was reached, and this one
    // only has to notice a document that mostly vanished.
    expect(everyBlock(blocks).length).toBeGreaterThan(80);
    const last = blocks[blocks.length - 1]!;
    expect(last.kind).toBe("paragraph");
    expect(last.kind === "paragraph" && inlineText(last.content)).toContain("MIT");
  });
});

describe("a hostile document renders as text and nothing else", () => {
  const HOSTILE = [
    "# Notes",
    "",
    "<script>alert(1)</script>",
    "",
    'An inline <img src=x onerror=alert(1)> attribute, and a <script>alert(2)</script> tag.',
    "",
    "[x](javascript:alert(1))",
    "",
    "[y](JaVaScRiPt:alert(1))",
    "",
    "[z](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)",
    "",
    "[w](vbscript:msgbox(1))",
    "",
    "[v](//evil.example.com/x)",
    "",
    "[u](file:///etc/passwd)",
    "",
    "![p](https://tracker.example.com/pixel.gif)",
  ].join("\n");

  const blocks = parseMarkdown(HOSTILE);

  it("keeps a script tag as the characters it is written with", () => {
    const text = everyBlock(blocks)
      .map((b) =>
        b.kind === "html" ? b.text : b.kind === "paragraph" ? inlineText(b.content) : "",
      )
      .join("\n");
    expect(text).toContain("<script>alert(1)</script>");
    expect(text).toContain("<script>alert(2)</script>");
    expect(text).toContain("onerror=alert(1)");
  });

  it("refuses every link whose scheme is not one Tervin opens, and says which", () => {
    const links = everyInline(blocks).filter((n) => n.kind === "link");
    expect(links.length).toBe(6);
    for (const link of links) {
      if (link.kind !== "link") continue;
      expect(link.target.kind, `${inlineText(link.content)} was not refused`).toBe("refused");
      if (link.target.kind !== "refused") continue;
      // A refusal nobody can read is a link that silently does nothing, which is the
      // interface defect this project treats as equal to the security one.
      expect(link.target.reason.length).toBeGreaterThan(0);
    }
    const reasons = links.map((l) => (l.kind === "link" && l.target.kind === "refused" ? l.target.reason : ""));
    expect(reasons.join(" ")).toContain("javascript:");
    expect(reasons.join(" ")).toContain("data:");
    expect(reasons.join(" ")).toContain("vbscript:");
    expect(reasons.join(" ")).toContain("file:");
  });

  it("keeps a remote image as a source string rather than something to fetch", () => {
    const images = everyInline(blocks).filter((n) => n.kind === "image");
    expect(images.length).toBe(1);
    // The source survives so the viewer can name it. What must not exist is a code
    // path that turns it into a request: a document from a clone must not phone home
    // because somebody opened it.
    expect(images[0]!.kind === "image" && images[0]!.source).toContain("tracker.example.com");
  });
});

describe("a link destination is classified before anything is done with it", () => {
  it("opens only http, https and mailto", () => {
    expect(resolveTarget("https://example.com/a")).toEqual({
      kind: "external",
      url: "https://example.com/a",
    });
    expect(resolveTarget("http://example.com")).toEqual({
      kind: "external",
      url: "http://example.com",
    });
    expect(resolveTarget("mailto:someone@example.com")).toEqual({
      kind: "external",
      url: "mailto:someone@example.com",
    });
  });

  it("refuses a scheme by name rather than by pattern-matching the dangerous ones", () => {
    // The point of the allow-list: a scheme nobody wrote a rule about is refused,
    // which is the opposite of what a blacklist does with it.
    const odd = resolveTarget("chrome-extension://abcdef/page.html");
    expect(odd.kind).toBe("refused");
    expect(odd.kind === "refused" && odd.reason).toContain("chrome-extension:");
  });

  it("does not read a case-shifted javascript URL as anything but javascript", () => {
    for (const href of ["javascript:x", "JAVASCRIPT:x", "JaVaScRiPt:x"]) {
      const target = resolveTarget(href);
      expect(target.kind).toBe("refused");
      expect(target.kind === "refused" && target.reason).toContain("javascript:");
    }
  });

  it("treats a relative document path as a path, keeping its fragment separate", () => {
    expect(resolveTarget("docs/DESIGN.md#tokens")).toEqual({
      kind: "path",
      path: "docs/DESIGN.md",
      fragment: "tokens",
    });
    expect(resolveTarget("../CONTRIBUTING.md")).toEqual({
      kind: "path",
      path: "../CONTRIBUTING.md",
      fragment: null,
    });
  });

  it("un-escapes a space in a path and nothing else", () => {
    // `%20` is the escape documents actually carry. Decoding the whole string is how
    // `%2e%2e%2f` becomes `../` on the way to a filesystem, so it does not happen.
    expect(resolveTarget("docs/manual%20test.md")).toEqual({
      kind: "path",
      path: "docs/manual test.md",
      fragment: null,
    });
    expect(resolveTarget("%2e%2e%2fetc%2fpasswd")).toEqual({
      kind: "path",
      path: "%2e%2e%2fetc%2fpasswd",
      fragment: null,
    });
  });

  it("refuses a destination carrying control characters", () => {
    const target = resolveTarget("java script:alert(1)");
    expect(target.kind).toBe("refused");
    expect(target.kind === "refused" && target.reason).toContain("control characters");
  });

  it("reads a fragment on its own as a place in this document", () => {
    expect(resolveTarget("#The-One-Promise")).toEqual({
      kind: "anchor",
      id: "the-one-promise",
    });
  });
});

describe("the inline grammar", () => {
  it("does not italicise an identifier with underscores in it", () => {
    // `a_denied_permission_is_actually_denied` is a test name in this repository and
    // appears in its documentation. Emphasised, it reads as three different words.
    const nodes = parseInline("run a_denied_permission_is_actually_denied now", 0);
    expect(nodes.every((n) => n.kind === "text")).toBe(true);
    expect(inlineText(nodes)).toBe("run a_denied_permission_is_actually_denied now");
  });

  it("leaves a star inside a code span alone", () => {
    const nodes = parseInline("`awk '{print $1}' * x` and *this* is emphasis", 0);
    expect(nodes[0]).toEqual({ kind: "code", text: "awk '{print $1}' * x" });
    expect(nodes.some((n) => n.kind === "emphasis")).toBe(true);
  });

  it("reads a destination with parentheses in it to its real end", () => {
    const nodes = parseInline("[Turing](https://en.wikipedia.org/wiki/Turing_(machine)) said", 0);
    const link = nodes.find((n) => n.kind === "link");
    expect(link!.kind === "link" && link!.target).toEqual({
      kind: "external",
      url: "https://en.wikipedia.org/wiki/Turing_(machine)",
    });
    expect(inlineText(nodes)).toBe("Turing said");
  });

  it("takes a backslash as an escape rather than as a character", () => {
    expect(inlineText(parseInline("2 \\* 3 \\* 4", 0))).toBe("2 * 3 * 4");
  });

  it("joins the lines of a paragraph with a space, and honours an explicit break", () => {
    const wrapped = parseMarkdown("one\ntwo\n\nthree  \nfour")[0];
    expect(wrapped!.kind === "paragraph" && inlineText(wrapped!.content)).toBe("one two");
    const broken = parseMarkdown("three  \nfour")[0];
    expect(broken!.kind === "paragraph" && broken!.content.some((n) => n.kind === "break")).toBe(
      true,
    );
  });
});

describe("the block grammar", () => {
  it("nests a list inside a list item rather than flattening both", () => {
    const blocks = parseMarkdown(["- outer", "  - inner one", "  - inner two", "- second"].join("\n"));
    expect(blocks.length).toBe(1);
    const list = blocks[0]!;
    expect(list.kind === "list" && list.items.length).toBe(2);
    if (list.kind !== "list") return;
    const nested = list.items[0]!.find((b) => b.kind === "list");
    expect(nested!.kind === "list" && nested!.items.length).toBe(2);
  });

  it("keeps a fenced block inside a list item as code", () => {
    const blocks = parseMarkdown(
      ["1. Run it:", "", "   ```sh", "   cargo test", "   ```", "", "2. Read it."].join("\n"),
    );
    const list = blocks[0]!;
    expect(list.kind === "list" && list.ordered).toBe(true);
    if (list.kind !== "list") return;
    const code = list.items[0]!.find((b) => b.kind === "code");
    expect(code!.kind === "code" && code!.text).toBe("cargo test");
    expect(code!.kind === "code" && code!.language).toBe("sh");
  });

  it("reads a quote as a quote and the blocks inside it as blocks", () => {
    const blocks = parseMarkdown(["> ## Warning", ">", "> Do not.", "", "After."].join("\n"));
    const quote = blocks[0]!;
    expect(quote.kind).toBe("quote");
    if (quote.kind !== "quote") return;
    expect(quote.blocks[0]!.kind).toBe("heading");
    expect(quote.blocks[1]!.kind).toBe("paragraph");
    expect(blocks[1]!.kind).toBe("paragraph");
  });

  it("tells a thematic break from a setext heading by what is above it", () => {
    const rule = parseMarkdown("Text.\n\n---\n\nMore.");
    expect(rule.map((b) => b.kind)).toEqual(["paragraph", "rule", "paragraph"]);
    const heading = parseMarkdown("Title\n---\n\nMore.");
    expect(heading[0]!.kind === "heading" && heading[0]!.level).toBe(2);
  });

  it("does not run off the end of a file whose fence was never closed", () => {
    const blocks = parseMarkdown("# T\n\n```sh\ncargo test\n");
    const code = blocks.find((b) => b.kind === "code")!;
    expect(code.kind === "code" && code.closed).toBe(false);
    expect(code.kind === "code" && code.text).toContain("cargo test");
  });

  it("survives nesting deeper than it follows, rather than exhausting the stack", () => {
    // A document from a clone is input, not authored content. This is the shape that
    // takes a recursive-descent parser down with it.
    const deep = ">".repeat(5000) + " boom";
    const blocks = parseMarkdown(deep);
    expect(blocks.length).toBe(1);
    expect(blocks[0]!.kind).toBe("quote");
  });
});

describe("heading anchors", () => {
  it("matches the shape a table of contents copied from GitHub uses", () => {
    expect(slug("The one promise")).toBe("the-one-promise");
    expect(slug("`cd` knows where you have been")).toBe("cd-knows-where-you-have-been");
    expect(slug("Agents you start yourself")).toBe("agents-you-start-yourself");
  });

  it("numbers a repeated heading rather than giving two of them one anchor", () => {
    const seen = new Map<string, number>();
    expect(slug("Notes", seen)).toBe("notes");
    expect(slug("Notes", seen)).toBe("notes-1");
    expect(slug("Notes", seen)).toBe("notes-2");
  });
});
