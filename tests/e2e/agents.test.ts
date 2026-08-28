/**
 * The chords the agent helpers press are the keymap's, and this is what says so early.
 *
 * `chordFor` reads `DEFAULT_BINDINGS`, so a binding that *moves* can no longer leave a
 * spec pressing the old keys — that is the whole reason it exists. What it cannot fix by
 * itself is a binding that is *renamed* or removed: `chordFor` throws, correctly, but it
 * throws inside a desktop run that has already built the UI, built the binary and opened
 * a window, twenty minutes after the rename was typed.
 *
 * So the three action ids the helpers press are resolved here instead, in the suite that
 * runs on every commit and takes milliseconds. This is not a second copy of the keymap —
 * it asserts nothing about which keys they are — it asserts only that the names still
 * resolve, which is the one thing derivation cannot check for itself.
 *
 * The failure this prevents is the one that had already happened: `surface.agents` moved
 * from `mod+3` to `mod+2` when the surface chords were reordered, `openAgentsSurface`
 * went on pressing ⌘3 — which now opens the Ledger, a surface that renders perfectly and
 * has no composer — and every permission-gate run since failed in its `before` hook with
 * "⌘3 did not reach the Agents surface". Nothing in the fast suites had anything to say
 * about it.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_BINDINGS } from "../../ui/src/lib/keymap";
import { chordFor, chordLabel, PRESSED_BY_AGENT_HELPERS } from "./agents";

describe("the chords the agent helpers press", () => {
  it("still name actions the keymap defines", () => {
    for (const action of PRESSED_BY_AGENT_HELPERS) {
      expect(
        DEFAULT_BINDINGS.some((b) => b.id === action),
        `\`${action}\` is pressed by tests/e2e/agents.ts and is not in DEFAULT_BINDINGS`,
      ).toBe(true);
    }
  });

  it("resolve to a single chord that can actually be pressed", () => {
    for (const action of PRESSED_BY_AGENT_HELPERS) {
      const keys = chordFor(action);
      // At least the key itself; a modifier-only chord cannot fire and `parseChord`
      // refuses one, so this also stands for that refusal having held.
      expect(keys.length, `${chordLabel(action)} produced no keys`).toBeGreaterThan(0);
      expect(keys.every((k) => typeof k === "string" && k.length > 0)).toBe(true);
    }
  });

  it("say which binding they mean when they fail", () => {
    // The message a red desktop run prints. It names the action, so the reader can grep
    // the keymap for it rather than counting surfaces in a screenshot.
    expect(chordLabel("surface.agents")).toContain("surface.agents");
    expect(chordLabel("nothing.is.bound.to.this")).toContain("unbound");
  });
});
