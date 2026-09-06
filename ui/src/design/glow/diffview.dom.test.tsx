/**
 * @vitest-environment jsdom
 *
 * The DiffView, in the three rows `Components.dc.html` draws: a context line, an added line
 * attributed to Coder, and a removed line attributed to Reviewer.
 *
 * **Attribution is the reason this component exists rather than a feature of it.** A diff in
 * a product where five agents write to one branch is unreadable without knowing which of
 * them wrote a line. So `attribution` is a required prop and `null` is the caller saying
 * *nobody knows*, which is a different claim from not asking: a call site that forgot it
 * would render a diff that looks complete and quietly answers the one question the surface
 * is for.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DiffView, type DiffHunk } from "./DiffView";

afterEach(cleanup);

/**
 * The Glow stylesheet, as text.
 *
 * The same two candidate roots `design/chrome.test.ts` tries, and for the same reason:
 * jsdom rewrites `import.meta.url`, and vitest's root is `ui/` while the command is
 * normally run from the repository root. Written out here rather than imported from a
 * design test, because importing a vitest file registers its suites inside this one.
 */
function glowCss(): string {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
}

/** One rule's declarations, by exact selector. */
function rule(selector: string): string {
  const found = new RegExp(
    `(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
  ).exec(glowCss());
  if (!found) throw new Error(`glow.css has no rule for \`${selector}\``);
  return found[1]!.replace(/\s+/g, " ").trim();
}

/** The design's own three rows, split into the hunks they belong to. */
const HUNKS: DiffHunk[] = [
  {
    id: "h0",
    lines: [
      { n: "118", text: "  const validate = await validateInput(req.body);", kind: "context" },
    ],
  },
  {
    id: "h1",
    lines: [{ n: "122", text: "+ const sanitized = sanitizePayload(req.body);", kind: "add" }],
  },
  {
    id: "h2",
    lines: [{ n: "122", text: "- const order = await createOrder(req.body);", kind: "del" }],
  },
];

const BY = (id: string) =>
  id === "h1"
    ? ({ agent: "Coder", colour: "coder" } as const)
    : id === "h2"
      ? ({ agent: "Reviewer", colour: "reviewer" } as const)
      : null;

describe("the Glow diff view", () => {
  it("draws_one_row_per_line_with_its_number_and_its_text", () => {
    const { container } = render(
      <DiffView hunks={HUNKS} mode="unified" attribution={() => null} />,
    );
    expect([...container.querySelectorAll(".glow-diff-gutter")].map((el) => el.textContent)).toEqual(
      ["118", "122", "122"],
    );
    expect([...container.querySelectorAll(".glow-diff-line")].map((el) => el.textContent)).toEqual([
      "  const validate = await validateInput(req.body);",
      "+ const sanitized = sanitizePayload(req.body);",
      "- const order = await createOrder(req.body);",
    ]);
  });

  it("tints_added_and_removed_lines_from_the_chromes_own_diff_pair", () => {
    // The two tokens `applyChrome` writes for this and nothing else, and the last two names
    // on `design/tokens.test.ts`'s defined-but-unread list. Each is already a `color-mix` at
    // 14% under every chrome, so the row's fill is the token itself rather than a mix of a
    // mix, and the three chromes disagree about the hue in a way a component must never have
    // to know.
    const { container } = render(
      <DiffView hunks={HUNKS} mode="unified" attribution={() => null} />,
    );
    expect([...container.querySelectorAll(".glow-diff-row")].map((el) => el.className)).toEqual([
      "glow-diff-row",
      "glow-diff-row is-add",
      "glow-diff-row is-del",
    ]);
    expect(rule(".glow-diff-row.is-add")).toContain("background: var(--tervin-diff-add)");
    expect(rule(".glow-diff-row.is-del")).toContain("background: var(--tervin-diff-del)");
  });

  it("names_the_agent_that_wrote_each_hunk_in_a_word_and_not_only_in_a_colour", () => {
    // Five roles is five hues nobody has a key for. `Reviewer` beside the dot is what makes
    // it readable, and the colour arrives as `.glow-role-*` so the badge draws in
    // `currentColor` and the border is a mix of it.
    const { container } = render(<DiffView hunks={HUNKS} mode="unified" attribution={BY} />);
    const badges = [...container.querySelectorAll(".glow-diff-agent")];
    expect(badges.map((el) => el.textContent)).toEqual(["Coder", "Reviewer"]);
    expect(badges.map((el) => el.className)).toEqual([
      "glow-diff-agent glow-role-coder",
      "glow-diff-agent glow-role-reviewer",
    ]);
  });

  it("draws_no_badge_where_the_caller_said_nobody_knows", () => {
    // `null` is a caller saying so on purpose, which is a different claim from not asking:
    // an unattributed hunk is a fact about the history rather than a gap in the component.
    const { container } = render(
      <DiffView hunks={HUNKS} mode="unified" attribution={() => null} />,
    );
    expect(container.querySelectorAll(".glow-diff-agent")).toHaveLength(0);
  });

  it("draws_one_badge_per_hunk_and_not_one_per_line", () => {
    // A hunk is the unit an agent wrote, and a badge on every line of a twenty-line change
    // is twenty copies of one fact down the right-hand edge.
    const long: DiffHunk[] = [
      {
        id: "h1",
        lines: [
          { n: "10", text: "+ a", kind: "add" },
          { n: "11", text: "+ b", kind: "add" },
          { n: "12", text: "+ c", kind: "add" },
        ],
      },
    ];
    const { container } = render(<DiffView hunks={long} mode="unified" attribution={BY} />);
    expect(container.querySelectorAll(".glow-diff-row")).toHaveLength(3);
    expect(container.querySelectorAll(".glow-diff-agent")).toHaveLength(1);
  });

  it("asks_the_caller_once_per_hunk_with_the_hunks_own_id", () => {
    const attribution = vi.fn(BY);
    render(<DiffView hunks={HUNKS} mode="unified" attribution={attribution} />);
    expect(attribution.mock.calls.map(([id]) => id)).toEqual(["h0", "h1", "h2"]);
  });

  it("puts_the_two_sides_in_one_row_so_the_halves_cannot_scroll_apart", () => {
    // Two panes that scroll independently are a diff nobody can read across, which is the
    // defect the layout exists to avoid: the rows are one element split into two columns.
    const paired: DiffHunk[] = [
      {
        id: "h1",
        lines: [{ n: "122", text: "- const order = await createOrder(req.body);", kind: "del" }],
        after: [{ n: "122", text: "+ const sanitized = sanitizePayload(req.body);", kind: "add" }],
      },
    ];
    const { container } = render(
      <DiffView hunks={paired} mode="side-by-side" attribution={BY} />,
    );
    expect(container.querySelector(".glow-diff")!.className).toContain("is-split");
    const sides = [...container.querySelectorAll(".glow-diff-side")];
    expect(sides).toHaveLength(2);
    expect(sides[0]!.textContent).toContain("createOrder");
    expect(sides[1]!.textContent).toContain("sanitizePayload");
    expect(rule(".glow-diff.is-split .glow-diff-row")).toContain(
      "grid-template-columns: 1fr 1px 1fr",
    );
  });

  it("tints_each_half_from_its_own_line_rather_than_the_row_from_one_of_them", () => {
    // The one thing a two-column diff has to get right: a row class would paint the removal
    // and the addition the same colour, so both halves would read as the same change.
    const paired: DiffHunk[] = [
      {
        id: "h1",
        lines: [{ n: "122", text: "- old", kind: "del" }],
        after: [{ n: "122", text: "+ new", kind: "add" }],
      },
    ];
    const { container } = render(
      <DiffView hunks={paired} mode="side-by-side" attribution={() => null} />,
    );
    expect(container.querySelector(".glow-diff-row")!.className).toBe("glow-diff-row");
    expect([...container.querySelectorAll(".glow-diff-side")].map((el) => el.className)).toEqual([
      "glow-diff-side is-del",
      "glow-diff-side is-add",
    ]);
  });

  it("keeps_the_badge_on_a_hunk_whose_first_line_is_a_pure_deletion", () => {
    // The badge sat on the right half alone until a review found what that costs. A hunk
    // that opens with a removal and pairs nothing beside it has no right-hand line, so the
    // one thing this component exists to say went missing for exactly the change somebody
    // is most likely to be reviewing. Exactly once, because "put it on both halves" is the
    // fix that passes a presence check and prints the fact twice.
    const removal: DiffHunk[] = [
      {
        id: "h2",
        lines: [
          { n: "122", text: "- const order = await createOrder(req.body);", kind: "del" },
          { n: "123", text: "- const total = price(order);", kind: "del" },
        ],
        after: [],
      },
    ];
    const { container } = render(
      <DiffView hunks={removal} mode="side-by-side" attribution={BY} />,
    );
    const badges = [...container.querySelectorAll(".glow-diff-agent")];
    expect(badges).toHaveLength(1);
    expect(badges[0]!.textContent).toBe("Reviewer");
    // On the left, which is where the line it belongs to is.
    expect(badges[0]!.closest(".glow-diff-side")!.className).toContain("is-del");
  });

  it("leaves_the_right_half_empty_where_a_line_was_only_removed", () => {
    const paired: DiffHunk[] = [
      { id: "h1", lines: [{ n: "122", text: "- old", kind: "del" }], after: [] },
    ];
    const { container } = render(
      <DiffView hunks={paired} mode="side-by-side" attribution={() => null} />,
    );
    const sides = [...container.querySelectorAll(".glow-diff-side")];
    expect(sides[1]!.textContent).toBe("");
    expect(sides[1]!.className).toBe("glow-diff-side");
  });

  it("sets_a_line_in_the_terminals_face_rather_than_the_chromes", () => {
    // The opposite call `.glow-field` makes about a variable's name, and right for the same
    // reason turned around: a variable's name is Tervin's chrome, and a line of somebody's
    // source is theirs, so it is set in the face they chose to read source in.
    expect(rule(".glow-diff-line")).toContain("font-family: var(--font-mono)");
    expect(rule(".glow-diff-gutter")).toContain("font-family: var(--font-mono)");
  });

  it("declares_the_badges_dot_decorative_because_the_role_is_written_beside_it", () => {
    const { container } = render(<DiffView hunks={HUNKS} mode="unified" attribution={BY} />);
    const dot = container.querySelector(".glow-diff-agent-dot")!;
    expect(dot.getAttribute("aria-hidden")).toBe("true");
    expect(dot.className).toContain("dot ");
  });

  it("draws_both_numberings_where_a_unified_diff_retains_them_and_one_where_it_does_not", () => {
    // A unified git diff carries a line's number on each side, and a reader following a
    // change into a file needs the one for the file they are about to open. `oldN` is
    // optional because a caller that has only one numbering, a Block's output or a file
    // with no history, would otherwise have to invent the other; an invented line number is
    // worse than an absent one, because it looks like a fact.
    const both = render(
      <DiffView
        mode="unified"
        attribution={() => null}
        hunks={[{ id: "h", lines: [{ n: "42", oldN: "41", text: "  const x = 1;", kind: "context" }] }]}
      />,
    );
    expect(
      [...both.container.querySelectorAll(".glow-diff-gutter")].map((g) => g.textContent),
    ).toEqual(["41", "42"]);
    cleanup();

    const one = render(
      <DiffView
        mode="unified"
        attribution={() => null}
        hunks={[{ id: "h", lines: [{ n: "42", text: "  const x = 1;", kind: "context" }] }]}
      />,
    );
    expect(
      [...one.container.querySelectorAll(".glow-diff-gutter")].map((g) => g.textContent),
    ).toEqual(["42"]);
  });

  it("gives_a_sign_a_column_of_its_own_only_where_the_text_does_not_carry_one", () => {
    // Two shapes of caller, and the marker must appear exactly once. A git diff's text
    // already begins with `+` or `-`, so a sign column beside it would draw the marker
    // twice; a caller handing over raw source has no marker in the text at all, and a line
    // drawn with none is a change a reader cannot tell the direction of. The prop is what
    // says which kind of caller this is, and the tint is never the only answer.
    const raw = render(
      <DiffView
        mode="unified"
        attribution={() => null}
        hunks={[{ id: "h", lines: [{ n: "7", sign: "+", text: "const sanitized = 1;", kind: "add" }] }]}
      />,
    );
    expect(raw.container.querySelector(".glow-diff-sign")!.textContent).toBe("+");
    expect(raw.container.querySelector(".glow-diff-line")!.textContent).toBe("const sanitized = 1;");
    cleanup();

    const marked = render(
      <DiffView
        mode="unified"
        attribution={() => null}
        hunks={[{ id: "h", lines: [{ n: "7", text: "+ const sanitized = 1;", kind: "add" }] }]}
      />,
    );
    expect(marked.container.querySelector(".glow-diff-sign")).toBeNull();
    expect(marked.container.querySelector(".glow-diff-line")!.textContent).toBe(
      "+ const sanitized = 1;",
    );
  });
});
