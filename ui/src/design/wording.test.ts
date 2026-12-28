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
 * not say what it sends is worse than one with a jargon label — so this asserts both
 * halves: the invariant's own phrasing is off the controls, and the sentence saying what a
 * fill sends is still there. That sentence is the limited one since pane-and-file-writes
 * review round 4: no Return is sent, and the shell's key bindings apply. "Nothing runs"
 * was a promise about the shell, and a person's own `bindkey k accept-line` falsifies it
 * for a fill holding `k`, typed exactly as they would have typed it.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { readAsWritten } from "../lib/aswritten.testkit";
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
  text: readAsWritten(path),
}));

/**
 * A file's text with every catalogue sentence it names appended.
 *
 * The promises below are found by searching the file that draws them, which is right — a
 * promise moved to another surface is a promise that has to be argued about again. A
 * promise moved into the *catalogue* has not moved surface, and `t("menu.external.none")`
 * at the call site is an eighteen-character key where a sentence should have been: the
 * search would find nothing and the entry would report a control that has stopped making
 * its promise as one that never had to. `prose.test.ts`'s `spokenSource` is the same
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

/**
 * A sentence as a pattern that survives the line wrapping of JSX text and the three ways
 * these sources spell an apostrophe.
 */
function sentence(text: string): RegExp {
  return new RegExp(
    text
      .split(/\s+/)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/'/g, "(?:'|’|&rsquo;)"))
      .join("\\s+"),
  );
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
        "at the pane's prompt and no Return is sent with it.",
    ).toEqual([]);
  });

  it("says what a fill sends and no more, everywhere a control types into a shell", () => {
    // The half that must survive the rewording, in its limited form. Every surface that
    // writes to a pane states it, and the phrasings differ by surface on purpose — what
    // matters is that each one is there, not that they are identical. Read off the drawn
    // text, comments blanked, because a comment quoting the sentence is not the control
    // saying it.
    const bindings = "your shell's key bindings apply.";
    const contracts = [
      // `ThreadPanel` keeps its copy until phase 2c retires it, and both it and the
      // composer hook are listed because both are drawn.
      ["components/ThreadPanel.tsx", `No Return is sent with it; ${bindings}`],
      ["surfaces/terminal/useComposer.ts", `No Return is sent with it; ${bindings}`],
      ["components/CommandHistory.tsx", `No Return is sent with it; ${bindings}`],
      ["components/DirectoryJump.tsx", `No Return is sent with it; ${bindings}`],
      ["components/SavedCommands.tsx", `No Return is sent with it; ${bindings}`],
      // Saved Commands' second footer, the parameter form's, which reaches the same write.
      // Pane-writes review round 5 found it still saying "typed into the pane, not run"
      // while the picker's footer above satisfied this row for the whole file.
      ["components/SavedCommands.tsx", `It is typed into the pane with no Return; ${bindings}`],
      ["components/CommandPalette.tsx", `No Return is sent with it; ${bindings}`],
      ["components/TerminalPane.tsx", `No Return is sent with it; ${bindings}`],
      ["components/UniversalSearch.tsx", `No Return is sent with it; ${bindings}`],
      ["surfaces/ledger/useLedger.ts", `No Return is sent with it; ${bindings}`],
      ["components/CompletionMenu.tsx", `No Return is sent with them; ${bindings}`],
      // A paste rather than a fill: xterm frames it where the program asked for that, as
      // ⌘V does, so the clause about bindings would be a claim about a frame it may carry.
      ["components/PasteHistory.tsx", "No Return is sent with it."],
      // Short rows: a footer clause, a tooltip and a settings line, each the same contract
      // with its first half only.
      ["components/FileExplorer.tsx", "Insert types the path at the prompt with no Return."],
      ["components/BlocksPanel.tsx", "with no Return"],
      ["surfaces/settings/appearance.tsx", "with no Return."],
    ] as const;
    // What the shell does with typed text is the person's configuration, so a control that
    // types may not promise an outcome there. "not run" covers "does not run" and "is not
    // run"; it and the phrases after `never runs` are pane-writes review round 5's, each an
    // outcome a fill was still promising somewhere on this path.
    const overclaim =
      /\b(?:nothing runs|runs nothing|not run|doesn't run|without running|never runs?|unrun|nothing can execute|waits? for a person to press Return|sits at the prompt to be read|the completed line)\b/i;

    for (const [file, contract] of contracts) {
      const source = SOURCES.find((s) => s.name === file);
      expect(source, `${file} is gone; this list is stale rather than satisfied`).toBeTruthy();
      const said = spoken(code(source!.text));
      expect(
        sentence(contract).test(said),
        `${file} writes into a pane and no longer says what it sends. That sentence ` +
          `is the whole of what makes a picker safe to press, and rewording a label is ` +
          `not a reason to lose it.`,
      ).toBe(true);
      expect(
        said.match(overclaim)?.[0] ?? null,
        `${file} promises what the shell will do with typed text. A person's own key ` +
          `bindings act on it exactly as if they had typed it; say what Tervin sends.`,
      ).toBeNull();
    }
  });

  it("promises no outcome in the shell, on any drawn string or the CLI's usage text", () => {
    // Pane-writes review round 6's phrases. Drawn text only (comments blanked), plus the
    // `cli.rs` sentences, which are the live usage, manual and completion descriptions.
    const outcome =
      /\b(?:run nothing|rather than (?:runs?|executes?)|typed rather than run|(?:fill|it|sentence)s? (?:never|does not|doesn't) runs?|fills and does not run|before (?:it|anything) runs|without ever running)\b/i;
    const cli = readFileSync(
      resolve(SRC, "../../crates/tervin-app/src/cli.rs"),
      "utf8",
    ).replace(/^\s*\/\/.*$/gm, "")
      // A Rust string continuation is a space to the reader and to the usage text.
      .replace(/\\\n\s*/g, "");
    const hits = [
      ...SOURCES.map(({ name, text }) => [name, spoken(code(text))] as const),
      ["cli.rs", cli] as const,
    ].flatMap(([name, body]) => {
      const m = body.match(outcome);
      return m ? [`${name} — ${m[0]}`] : [];
    });
    expect(hits, "A drawn string or usage sentence promises what the shell will do.").toEqual([]);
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
