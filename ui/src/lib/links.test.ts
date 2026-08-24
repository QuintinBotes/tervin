import { describe, expect, it } from "vitest";
import { KIND_NOUNS, expandSelection, findLinks, pasteNeedsConfirmation } from "./links";

const kinds = (line: string) => findLinks(line).map((l) => l.kind);
const texts = (line: string) => findLinks(line).map((l) => l.text);

describe("findLinks", () => {
  it("finds urls without swallowing sentence punctuation", () => {
    const links = findLinks("see https://example.com/a/b. and more");
    expect(links).toHaveLength(1);
    expect(links[0]!.text).toBe("https://example.com/a/b");
  });

  it("finds a path with line and column as one link", () => {
    // Not a path link plus a stray number: it is one location.
    const links = findLinks("  src/main.rs:42:8: error");
    const file = links.find((l) => l.kind === "file");
    expect(file).toBeDefined();
    expect(file!.path).toBe("src/main.rs");
    expect(file!.line).toBe(42);
    expect(file!.column).toBe(8);
  });

  it("does not treat a clock time as a file location", () => {
    // The regression this guards: "12:30" has the shape of path:line.
    expect(kinds("started at 12:30 today")).not.toContain("file");
  });

  it("does not link ordinary prose that resembles a path", () => {
    expect(findLinks("this and that")).toHaveLength(0);
    expect(findLinks("a sentence about main things")).toHaveLength(0);
  });

  it("links a bare filename only when it has a known extension", () => {
    expect(texts("edit config.toml now")).toContain("config.toml");
    expect(kinds("edit thing now")).not.toContain("file");
  });

  it("links relative and absolute paths", () => {
    expect(texts("wrote ./out/app.js")).toContain("./out/app.js");
    expect(texts("see /etc/hosts for details")).toContain("/etc/hosts");
    expect(texts("open ~/notes/todo.md")).toContain("~/notes/todo.md");
  });

  it("finds local ports but not remote ones", () => {
    const local = findLinks("ready at http://localhost:5173/");
    // The url provider claims the whole address; the port is inside it.
    expect(local.some((l) => l.kind === "url")).toBe(true);

    const bare = findLinks("listening on 127.0.0.1:8080");
    const port = bare.find((l) => l.kind === "port");
    expect(port?.port).toBe(8080);

    // A remote host's port is not something to open.
    expect(kinds("connected to db.internal:5432")).not.toContain("port");
  });

  it("finds python, node, and rustc stack frames with locations", () => {
    const py = findLinks('  File "app/main.py", line 42, in handler');
    expect(py[0]!.kind).toBe("stack-frame");
    expect(py[0]!.path).toBe("app/main.py");
    expect(py[0]!.line).toBe(42);

    const node = findLinks("    at run (/app/src/x.js:10:5)");
    expect(node[0]!.kind).toBe("stack-frame");
    expect(node[0]!.column).toBe(5);

    const rust = findLinks("  --> crates/auth/src/token.rs:211:9");
    expect(rust[0]!.kind).toBe("stack-frame");
    expect(rust[0]!.line).toBe(211);
  });

  it("prefers a stack frame over the bare path inside it", () => {
    // Overlap resolution: one link, not two partial ones.
    const links = findLinks('  File "app/main.py", line 42');
    expect(links).toHaveLength(1);
    expect(links[0]!.kind).toBe("stack-frame");
  });

  it("finds emails", () => {
    expect(texts("contact dev@example.com please")).toContain("dev@example.com");
  });

  it("finds issue ids in both common shapes", () => {
    expect(texts("fixes PROJ-1421 today")).toContain("PROJ-1421");
    expect(texts("closes #4210")).toContain("#4210");
    // An ordinary hyphenated word is not an issue.
    expect(kinds("a well-known 5 thing")).not.toContain("issue");
  });

  it("finds commit hashes but not hex-looking words", () => {
    expect(texts("at commit 9f3a1c7 on main")).toContain("9f3a1c7");
    // All-letters or all-digits runs are not hashes.
    expect(kinds("the deadbeef case")).not.toContain("commit");
    expect(kinds("count 1234567 items")).not.toContain("commit");
  });

  it("never produces overlapping links", () => {
    const line =
      'error at /app/src/x.ts:10:5 see https://example.com/a#L10 or mail dev@example.com PROJ-12 9f3a1c7';
    const links = findLinks(line);
    for (let i = 1; i < links.length; i++) {
      expect(links[i]!.start).toBeGreaterThanOrEqual(links[i - 1]!.end);
    }
  });

  it("returns links in reading order", () => {
    const links = findLinks("see /a/b.rs then https://x.com/y");
    expect(links.map((l) => l.start)).toEqual([...links.map((l) => l.start)].sort((a, b) => a - b));
  });

  it("gives every link an actionable hint", () => {
    for (const link of findLinks("open /a/b.rs:3 and https://x.com and dev@x.com")) {
      expect(link.hint.length).toBeGreaterThan(0);
    }
  });

  it("handles empty and pathological input without hanging", () => {
    expect(findLinks("")).toHaveLength(0);
    // Beyond the scan cap the line still renders; it just carries no links.
    expect(findLinks("a/b.rs ".repeat(2000))).toHaveLength(0);
  });
});

describe("expandSelection", () => {
  /**
   * `DEFAULT_APPEARANCE.wordSeparators`, written out rather than imported.
   *
   * These are pure-logic tests in the `node` environment and the store pulls the whole
   * app in behind it. The string is the terminal's, not this module's — the last test
   * in this group is the one that proves the cut follows whatever it is handed.
   */
  const SEPARATORS = " ()[]{}',\"`;<>";

  /** A rustc-shaped line: a location, a plain word, and whitespace between them. */
  const LINE = "see src/main.rs:42:8 here";

  it("widens a click inside a location to the whole location", () => {
    // The point of the feature: `src/main.rs:42:8` is one thing, and a word cut on
    // separators would hand back `src/main.rs:42:8` only by accident and `main` on any
    // separator list that contains a dot.
    const span = expandSelection(LINE, LINE.indexOf("main"), SEPARATORS);
    expect(span.text).toBe("src/main.rs:42:8");
    expect(span.kind).toBe("file");
    expect(LINE.slice(span.start, span.end)).toBe(span.text);
  });

  it("widens from either end of a location and not from the character past it", () => {
    const start = LINE.indexOf("src");
    const end = start + "src/main.rs:42:8".length;

    // Inclusive at the first character, inclusive at the last. The kind is asserted as
    // well as the text: `/`, `.` and `:` are not separators — a path has to select as one
    // token — so a word cut would return this same string here and only the kind
    // separates "found the location" from "ran off the end of a word and stopped".
    expect(expandSelection(LINE, start, SEPARATORS)).toMatchObject({
      text: "src/main.rs:42:8",
      kind: "file",
    });
    expect(expandSelection(LINE, end - 1, SEPARATORS)).toMatchObject({
      text: "src/main.rs:42:8",
      kind: "file",
    });
    // And exclusive at `end`, which is the space after it — one past the last character
    // is outside the link, so this is the line rather than the location.
    expect(expandSelection(LINE, end, SEPARATORS).kind).toBeNull();
  });

  it("widens a click in ordinary text to the word around it", () => {
    const span = expandSelection(LINE, LINE.indexOf("here") + 1, SEPARATORS);
    expect(span.text).toBe("here");
    // Not a path, not a URL: a control naming this would be naming something it is not.
    expect(span.kind).toBeNull();
  });

  it("widens a click on whitespace to the whole line", () => {
    // There is no word under a space. The empty span would be the literal answer and it
    // would read as a gesture that did nothing.
    const span = expandSelection(LINE, LINE.indexOf(" "), SEPARATORS);
    expect(span).toEqual({ start: 0, end: LINE.length, text: LINE, kind: null });
  });

  it("widens a click past the end of the text to the whole line", () => {
    // Where a click in the empty space to the right of a line lands: the buffer row is
    // longer than the text on it.
    expect(expandSelection(LINE, LINE.length + 12, SEPARATORS).text).toBe(LINE);
    expect(expandSelection("", 0, SEPARATORS)).toEqual({
      start: 0,
      end: 0,
      text: "",
      kind: null,
    });
  });

  it("cuts a word on the separators it is given, not on a set of its own", () => {
    // The terminal's `wordSeparator` is configurable, and this is what keeps an
    // expansion and a double-click on the same word from selecting differently.
    const line = "alpha-beta gamma";
    const index = line.indexOf("beta");
    expect(expandSelection(line, index, " ").text).toBe("alpha-beta");
    expect(expandSelection(line, index, " -").text).toBe("beta");
  });

  it("names every kind it can return", () => {
    // The context menu offers "Select ${noun}". A kind with no noun would reach it as
    // "Select undefined", which is why the record is exhaustive rather than a lookup.
    for (const link of findLinks(
      'open /a/b.rs:3 https://x.com dev@x.com 127.0.0.1:8080 PROJ-12 9f3a1c7 File "m.py", line 4',
    )) {
      expect(KIND_NOUNS[link.kind].length).toBeGreaterThan(0);
    }
    expect(Object.keys(KIND_NOUNS)).toHaveLength(7);
  });
});

describe("pasteNeedsConfirmation", () => {
  it("confirms a multi-line paste when bracketed paste is off", () => {
    // Each line would run the moment it arrives.
    const result = pasteNeedsConfirmation("git status\nrm -rf build\n", false);
    expect(result.needed).toBe(true);
    expect(result.lines).toBe(2);
    expect(result.reason).toContain("2 lines");
  });

  it("does not confirm when the application enabled bracketed paste", () => {
    // The shell receives it as one unit, so there is nothing to warn about.
    expect(pasteNeedsConfirmation("a\nb\nc\n", true).needed).toBe(false);
  });

  it("treats a single trailing newline as one line", () => {
    // A deliberate "paste and run" is the common case and must not nag.
    expect(pasteNeedsConfirmation("npm test\n", false).needed).toBe(false);
  });

  it("confirms an very large single-line paste", () => {
    const result = pasteNeedsConfirmation("x".repeat(5000), false);
    expect(result.needed).toBe(true);
    expect(result.reason).toContain("characters");
  });

  it("allows an ordinary short paste", () => {
    expect(pasteNeedsConfirmation("ls -la", false).needed).toBe(false);
  });

  it("handles empty input", () => {
    expect(pasteNeedsConfirmation("", false)).toEqual({ needed: false, lines: 0 });
  });
});
