/**
 * Words the interface may not use, because they name a rule rather than an action.
 *
 * Spec 39.3, finding #13: *"In threads Fill the pane is not intuative I did not know
 * what the hell it meant"*. It meant exactly what it says, to somebody who has read
 * `CLAUDE.md`: **a picker fills the pane and only a sequence consented to in full
 * submits**. That invariant is right and stays. What went wrong is that its shorthand
 * became a button label, so the control named the guarantee instead of the effect and
 * the reader was left to work out that the two were the same thing.
 *
 * The safety property has to stay stated — a control that types into a shell and does
 * not say it will not run it is worse than one with a jargon label — so this asserts
 * both halves: the invariant's own phrasing is off the controls, and the sentence
 * saying nothing runs is still there.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { STRINGS } from "../lib/strings";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.includes(".test.")) out.push(path);
  }
  return out;
}

const SOURCES = walk(SRC).map((path) => ({
  name: path.slice(SRC.length + 1),
  text: readFileSync(path, "utf8"),
}));

/**
 * A file's text with every catalogue sentence it names appended.
 *
 * The promises below are found by searching the file that draws them, which is right — a
 * promise moved to another surface is a promise that has to be argued about again. A
 * promise moved into the *catalogue* has not moved surface, and `t("menu.update.…")` at
 * the call site is a twenty-character key where a sentence should have been: the search
 * would find nothing and the entry would report a control that has stopped making its
 * promise as one that never had to. `prose.test.ts`'s `spokenSource` is the same
 * resolution for the same reason, one budget along. A pattern that matched a wrapped
 * literal still matches, because the catalogue's value is one line and the `\s+` in those
 * patterns matches a single space.
 */
function spoken(text: string): string {
  const said = [...text.matchAll(/\bt\("([^"]+)"/g)]
    .map((m) => m[1]!)
    .filter((key): key is keyof typeof STRINGS => key in STRINGS)
    .map((key) => STRINGS[key]);
  return said.length === 0 ? text : `${text}\n${said.join("\n")}`;
}

/**
 * A file's text with comments blanked, offsets preserved.
 *
 * The rule is about what the interface *says*, and this repository explains itself in
 * prose beside the code it explains — the invariant is quoted in a dozen comments and
 * must go on being quotable there. Blanking rather than stripping so a failure's line
 * number still points at the right line.
 */
function code(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, lead) => lead + " ".repeat(m.length - lead.length));
}

/** `file:line` for an index, so a failure names where to look. */
function at(name: string, text: string, index: number): string {
  return `${name}:${text.slice(0, index).split("\n").length}`;
}

describe("what a control is allowed to call itself", () => {
  it("names no control after the invariant it upholds", () => {
    // "Fill in <name>" and "Fill them in Workflows" are a different verb with a
    // different object — placeholders in a saved command, values in a workflow — and
    // are left alone. What is banned is the invariant's own phrase: filling *the pane*.
    const offenders: string[] = [];
    for (const { name, text } of SOURCES) {
      const body = code(text);
      for (const m of body.matchAll(/\bfill(?:s|ed|ing)?\s+(?:in\s+)?(?:the\s+)?pane\b/gi)) {
        offenders.push(`${at(name, text, m.index)} — ${m[0]}`);
      }
    }
    expect(
      offenders,
      "A user-facing string names the picker invariant rather than what pressing the " +
        "control does. The rule is right and stays; say the effect — the text is typed " +
        "at the pane's prompt and nothing runs until Return is pressed there.",
    ).toEqual([]);
  });

  it("still says that nothing runs, everywhere a control types into a shell", () => {
    // The half that must survive the rewording. Every surface that writes to a pane
    // states it, and the phrasings differ by surface on purpose — what matters is that
    // each one is there, not that they are identical.
    const promises = [
      ["components/ThreadPanel.tsx", /Nothing runs until you\s+press Return there/],
      ["components/CommandHistory.tsx", /it does not run it/],
      ["components/DirectoryJump.tsx", /it does not run it/],
      ["components/PasteHistory.tsx", /it does not run/],
      ["components/SavedCommands.tsx", /it does not run it/],
      ["components/CommandPalette.tsx", /does not run it/],
      // The application menu's upgrade command, whose sentence is in the catalogue and
      // reaches this list through `spoken` above. It is the one control in the product
      // that types a line somebody might otherwise expect to be *run for them*: Warp's
      // row in the same position says "Update and relaunch", so the promise here is
      // carrying more than the picker rule — it is the difference between what this
      // press does and what the reference's press does.
      ["components/AppMenu.tsx", /it does not run it/],
    ] as const;

    for (const [file, promise] of promises) {
      const source = SOURCES.find((s) => s.name === file);
      expect(source, `${file} is gone; this list is stale rather than satisfied`).toBeTruthy();
      expect(
        promise.test(spoken(source!.text)),
        `${file} writes into a pane and no longer says that nothing runs. That sentence ` +
          `is the whole of what makes a picker safe to press, and rewording a label is ` +
          `not a reason to lose it.`,
      ).toBe(true);
    }
  });

  it("keeps the invariant quotable in the prose that explains it", () => {
    // The counterpart to the first rule, so a later sweep does not "fix" the comments
    // and take the argument with them. `CLAUDE.md` states it and the code cites it.
    const explained = SOURCES.filter(({ text }) =>
      /fills? the pane/i.test(text.slice(0, text.length)),
    );
    expect(
      explained.length,
      "No file explains the picker rule any more. The label was the problem; the reason " +
        "was never the problem, and it has to stay written down somewhere a reader of " +
        "the code will meet it.",
    ).toBeGreaterThan(0);
  });
});
