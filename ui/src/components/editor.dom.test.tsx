/**
 * @vitest-environment jsdom
 *
 * The editor: which keys it takes, what it parses a file as, and that the parse reaches
 * the screen.
 *
 * Three claims, and the first is the one with teeth. Tervin's keyboard is shared —
 * `App.tsx` listens on `window` in the capture phase and `overlayOpen` is the single
 * guard — so an editor mounted inside an overlay is one more claimant on a keymap that
 * already has one. The rule `CodeEditor` states is that it takes only chords the app
 * does not claim while the panel is open, and this file is what makes that a fact rather
 * than an intention: it reads `DEFAULT_BINDINGS`, the same array the running keymap is
 * compiled from, and the chords the editor actually installs, read back off the keymap
 * extension rather than written out a second time here. Both sides are the real thing,
 * so a chord added to either turns this red.
 *
 * ## Why the keyboard is asked of the keymap and not of a keystroke
 *
 * The obvious test — press ⌘F over the editor, assert the terminal's find opened — is not
 * available and pretending otherwise would be worse than saying so. `App`'s handler and
 * CodeMirror's both run off real key events, and CodeMirror routes a key through a
 * document it has measured; jsdom performs no layout, so a synthetic `keydown` reaches
 * the editor in a state where it cannot say where the cursor is. What is checkable, and
 * what actually decides the outcome, is which chords each side claims. That is what this
 * asks.
 *
 * ## The files are this repository's own
 *
 * `modeFor` is a table from a name to a grammar, and a fixture named `test.rs` would
 * prove the table matches itself. So the paths here are files that exist in this tree —
 * a crate's source, a component, the workspace manifest, the lock file beside it — read
 * off disk and opened through the panel. A rename that took `Cargo.lock` out of the tree
 * would fail this, which is right: the entry exists because that file does.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { DEFAULT_BINDINGS, parseSequence, sameChord, type Chord } from "../lib/keymap";
import { MarkdownView } from "./MarkdownView";
import { editorChords, indentFromText, modeFor } from "./CodeEditor";
import { editorMode } from "./editor.testing";

/** The repository root, walked up from wherever vitest was started. */
function repoRoot(): string {
  let dir = process.cwd();
  for (let up = 0; up < 6; up += 1) {
    if (existsSync(join(dir, "README.md")) && existsSync(join(dir, "Cargo.toml"))) return dir;
    dir = join(dir, "..");
  }
  throw new Error(`the repository root is not above ${process.cwd()}`);
}

const REPO = repoRoot();

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

afterEach(() => {
  cleanup();
  useWorkspace.setState({ markdownFile: null });
  vi.restoreAllMocks();
});

/** Open one of this repository's own files in the panel, and wait for the editor. */
async function openFile(relative: string) {
  const path = join(REPO, relative);
  const text = readFileSync(path, "utf8");
  vi.spyOn(api, "fsReadText").mockResolvedValue({
    path,
    bytes: Buffer.byteLength(text),
    text,
    not_writable: null,
  });
  useWorkspace.setState({ markdownFile: path });
  const view = render(<MarkdownView />);
  await screen.findByTestId("file-controls");
  // A markdown file opens in Preview, which is right and is not what this file is about.
  // Everything else has one mode and no toggle to press.
  const toggle = screen.queryByTestId("file-mode-edit");
  if (toggle) fireEvent.click(toggle);
  await screen.findByTestId("file-editor");
  return view;
}

describe("the chords the editor takes", () => {
  /**
   * Every chord the app claims while the file panel is open.
   *
   * `global` and `overlay`, because `keyContextFor` answers `overlay` for a keystroke
   * aimed at this panel and `resolveBinding` falls back from any context to `global`. A
   * `terminal` or `composer` binding is deliberately not in here: ⌘A selects all in a
   * pane and Shift-Tab cycles an agent's mode in a composer, and neither resolves while
   * an overlay is up, which is exactly why the editor is free to use them.
   *
   * A sequence contributes its **first** chord. That chord is consumed on the
   * possibility of a second one — `App`'s handler calls `preventDefault` when `prefixFor`
   * matches — so it never reaches the editor. The second chord means something only while
   * a prefix is pending and is not claimed the rest of the time.
   */
  const claimed: { chord: Chord; keys: string; id: string }[] = DEFAULT_BINDINGS.filter(
    (binding) => binding.when === "global" || binding.when === "overlay",
  ).flatMap((binding) => {
    const chords = parseSequence(binding.keys);
    return chords && chords[0]
      ? [{ chord: chords[0], keys: binding.keys, id: binding.id }]
      : [];
  });

  it("claims nothing the app has already bound in an overlay", () => {
    expect(claimed.length, "no global or overlay binding parses").toBeGreaterThan(20);

    const collisions: string[] = [];
    for (const spelled of editorChords()) {
      const mine = parseSequence(spelled)?.[0];
      // A chord this cannot parse is one `matchesChord` could never fire either, so it
      // is not a collision — but it is also not something to pass over in silence, since
      // it would mean the editor installed a binding Tervin has no spelling for.
      expect(mine, `the editor installs ${spelled}, which parseChord refuses`).toBeTruthy();
      const hit = claimed.find((c) => sameChord(c.chord, mine!));
      if (hit) collisions.push(`${spelled} is the editor's and ${hit.id}'s (${hit.keys})`);
    }

    expect(
      collisions,
      `The editor and the app both want these chords. The app wins — its handler is on ` +
        `window in the capture phase — so the editor's binding would silently never ` +
        `fire. Either drop the editor's, or add the name to CLAIMED_BY_THE_APP in ` +
        `CodeEditor.tsx and give the command another chord.`,
    ).toEqual([]);
  });

  it("still takes the keys an editor is useless without", () => {
    // The subtraction in `CodeEditor` filters CodeMirror's own keymaps against the app's
    // chords, and a filter is the kind of thing that can quietly take everything. These
    // five are the floor: undo, redo, select all, indent and outdent. Find is deliberately
    // absent from this list — it is ⌥⌘F rather than ⌘F, and it is asserted below.
    const chords = editorChords();
    for (const needed of ["mod+z", "mod+a", "tab", "shift+tab"]) {
      expect(chords, `the editor no longer binds ${needed}`).toContain(needed);
    }
    // Redo is spelled two ways across platforms and CodeMirror ships both. Either is the
    // claim; requiring one particular spelling would be asserting CodeMirror's table.
    expect(chords.some((c) => c === "mod+shift+z" || c === "mod+y")).toBe(true);
  });

  it("leaves the terminal's find alone and takes its own", () => {
    // ⌘F is `search.open`, which is find *in the terminal*, and it stays that everywhere
    // in the product. The editor's find is the chord nothing else wanted.
    expect(editorChords()).not.toContain("mod+f");
    expect(editorChords()).toContain("mod+alt+f");
  });
});

describe("what a file is parsed as", () => {
  it("names one grammar per kind of file this repository is written in", async () => {
    // Read off the real tree rather than asserted against the table by hand. Each of
    // these is a file somebody in this repository opens.
    const cases: [string, string][] = [
      ["crates/tervin-core/src/paths.rs", "rust"],
      ["ui/src/lib/keymap.ts", "typescript"],
      ["ui/src/components/FileView.tsx", "tsx"],
      ["ui/src/design/theme.css", "css"],
      ["package.json", "json"],
      ["Cargo.toml", "toml"],
      ["README.md", "markdown"],
    ];
    for (const [relative, mode] of cases) {
      const view = await openFile(relative);
      expect(editorMode(), `${relative} should parse as ${mode}`).toBe(mode);
      view.unmount();
      useWorkspace.setState({ markdownFile: null });
    }
  });

  it("reads a suffixless name out of the second table, so Cargo.lock is TOML", () => {
    // The lock file is TOML and has no suffix that says so. It is in the table because it
    // is a file people read during a merge, and a merge is when getting the shape of it
    // wrong costs something.
    expect(modeFor("/repo/Cargo.lock")?.id).toBe("toml");
    expect(modeFor("/home/somebody/.zshrc")?.id).toBe("shell");
  });

  it("returns nothing for a name that is in no entry, rather than a nearby language", () => {
    // The failure this avoids is the one `FileView`'s own comment describes: a `.h`
    // coloured as C++, a `.txt` coloured as a diff. A fallback grammar makes every file
    // look understood.
    expect(modeFor("/repo/Dockerfile")).toBeNull();
    expect(modeFor("/repo/.gitignore")).toBeNull();
    expect(modeFor("/repo/notes.txt")).toBeNull();
    // Fish is the deliberate one. The shell mode is a POSIX/bash grammar and fish is a
    // different language, so a fish script gets no mode instead of a wrong one.
    expect(modeFor("/repo/config.fish")).toBeNull();
  });

  it("draws the parse and not just the name of it", async () => {
    // The mode attribute is a claim about configuration; this is the claim about pixels.
    // A grammar that loaded and produced no decorations would pass every assertion above
    // and colour nothing.
    const { container } = await openFile("crates/tervin-core/src/paths.rs");
    await waitFor(() => {
      const spans = container.querySelectorAll(".cm-line span[class]");
      expect(spans.length, "the Rust grammar produced no highlighted tokens").toBeGreaterThan(
        0,
      );
    });
  });
});

describe("the indent Tab adds", () => {
  it("is the one the file already uses, rather than a preference", () => {
    // Two real files from this tree, indented differently on purpose by the languages
    // they are in. A fixed unit would be wrong for one of them, and the wrongness would
    // land in a file somebody is about to commit.
    expect(indentFromText(readFileSync(join(REPO, "crates/tervin-core/src/paths.rs"), "utf8")))
      .toBe("    ");
    expect(indentFromText(readFileSync(join(REPO, "ui/src/lib/keymap.ts"), "utf8"))).toBe("  ");
  });

  it("takes a tab when the file indents with tabs", () => {
    expect(indentFromText("fn main() {\n\tprintln!();\n}\n")).toBe("\t");
  });

  it("falls back to two spaces only where the file has no indented line to read", () => {
    // The one guess left, and it applies to a file whose first indent has not been made
    // yet — which makes it the person's to set rather than Tervin's to get wrong.
    expect(indentFromText("")).toBe("  ");
    expect(indentFromText("one\ntwo\n")).toBe("  ");
  });
});
