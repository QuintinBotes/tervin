/**
 * Taking steps out of a plan the agent wrote as prose — and refusing to invent them.
 *
 * The adapter will not split a written plan into steps, because that would make Tervin
 * assert a structure the agent did not state. This is the other half of that decision:
 * a *reader* may take steps out of a document, and the surface says whose they are.
 *
 * The tests that matter most are the ones about restraint. A function that finds steps
 * in anything is the mistake the adapter's refusal exists to avoid, one layer up.
 */
import { describe, expect, it } from "vitest";
import { applyStepsToMarkdown, stepsFromMarkdown } from "./plansteps";

describe("steps a reader can take out of a written plan", () => {
  it("takes them from the list the plan numbered", () => {
    const md = [
      "# Plan",
      "",
      "## Steps",
      "",
      "1. Read the failing test",
      "2. Fix the tax rounding",
      "3. Re-run the suite",
    ].join("\n");
    expect(stepsFromMarkdown(md)).toEqual([
      "Read the failing test",
      "Fix the tax rounding",
      "Re-run the suite",
    ]);
  });

  it("finds nothing in a plan that numbered nothing", () => {
    // The important negative. Headings are not steps: "Context" and "Open question"
    // would become things to execute in order, which is exactly the class of mistake
    // the adapter refuses to make.
    const md = [
      "# Plan",
      "",
      "## Context",
      "",
      "The previous agent stalled on an ambiguity.",
      "",
      "## Open question",
      "",
      "Whether to measure it first.",
    ].join("\n");
    expect(stepsFromMarkdown(md)).toEqual([]);
  });

  it("ignores a bulleted list, which is notes rather than an order", () => {
    const md = "# Plan\n\n- one thing\n- another thing\n- a third\n";
    expect(stepsFromMarkdown(md)).toEqual([]);
  });

  it("prefers the plan's own list over a numbered aside", () => {
    // A plan usually numbers its work once and may number something else in passing.
    const md = [
      "## Open question",
      "",
      "1. measure it",
      "2. or do not",
      "",
      "## Steps",
      "",
      "1. Read the failing test",
      "2. Fix the tax rounding",
      "3. Re-run the suite",
      "4. Update the doc",
    ].join("\n");
    expect(stepsFromMarkdown(md)).toEqual([
      "Read the failing test",
      "Fix the tax rounding",
      "Re-run the suite",
      "Update the doc",
    ]);
  });

  it("keeps a step's own sentence and not the detail nested under it", () => {
    const md = [
      "1. Read the failing test",
      "",
      "   It is the tax one, and it has been failing since Tuesday.",
      "",
      "2. Fix the rounding",
    ].join("\n");
    expect(stepsFromMarkdown(md)).toEqual(["Read the failing test", "Fix the rounding"]);
  });

  it("reads the words rather than the markup around them", () => {
    const md = "1. Fix `price_with_tax` in **inventory.py**\n2. Re-run the suite\n";
    expect(stepsFromMarkdown(md)).toEqual([
      "Fix price_with_tax in inventory.py",
      "Re-run the suite",
    ]);
  });

  it("offers nothing for a single numbered item", () => {
    // One step is a list in markdown and is not a plan's worth of them. A control
    // offering to reorder it would have nothing to do.
    expect(stepsFromMarkdown("1. Do the thing\n")).toEqual([]);
  });

  it("answers empty for an empty or unreadable document", () => {
    expect(stepsFromMarkdown("")).toEqual([]);
    expect(stepsFromMarkdown("   \n\n  ")).toEqual([]);
  });
});

describe("writing a reader's ordering back into the plan", () => {
  const PLAN = [
    "# Plan",
    "",
    "## Context",
    "",
    "The tax test has been failing since Tuesday.",
    "",
    "## Steps",
    "",
    "1. Read the failing test",
    "2. Fix the tax rounding",
    "3. Re-run the suite",
    "",
    "## Open question",
    "",
    "Whether to measure it first.",
  ].join("\n");

  it("renumbers the list in the order the reader put it", () => {
    const out = applyStepsToMarkdown(PLAN, [
      "Re-run the suite",
      "Read the failing test",
      "Fix the tax rounding",
    ]);
    expect(out).toContain("1. Re-run the suite");
    expect(out).toContain("2. Read the failing test");
    expect(out).toContain("3. Fix the tax rounding");
    // And the reordering round-trips: what comes back out is what went in.
    expect(stepsFromMarkdown(out)).toEqual([
      "Re-run the suite",
      "Read the failing test",
      "Fix the tax rounding",
    ]);
  });

  it("leaves every word of the agent's prose alone", () => {
    const out = applyStepsToMarkdown(PLAN, ["Fix the tax rounding", "Read the failing test"]);
    expect(out).toContain("## Context");
    expect(out).toContain("The tax test has been failing since Tuesday.");
    expect(out).toContain("## Open question");
    expect(out).toContain("Whether to measure it first.");
    // Reordering steps is not a licence to touch the rest of the document.
    expect(out.startsWith("# Plan")).toBe(true);
  });

  it("closes the gap when a step is dropped", () => {
    const out = applyStepsToMarkdown(PLAN, ["Read the failing test", "Re-run the suite"]);
    expect(out).toContain("1. Read the failing test");
    expect(out).toContain("2. Re-run the suite");
    expect(out).not.toContain("Fix the tax rounding");
    // No `3.` left behind pointing at nothing.
    expect(out).not.toContain("3.");
  });

  it("changes nothing in a document that numbered nothing", () => {
    const prose = "# Plan\n\nJust some prose, no list at all.\n";
    expect(applyStepsToMarkdown(prose, ["a", "b"])).toBe(prose);
  });
});
