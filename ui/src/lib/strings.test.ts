/**
 * The catalogue, and the two things it is worth having a catalogue for.
 *
 * One: that the plural is a form a translation can express, rather than a ternary over
 * English grammar. Two: that the sentences a translator may not shorten are flagged, and
 * that the flag is checked in both directions — a key on the list that no longer exists
 * is an exemption standing over nothing, which is the failure shape `prose.test.ts`
 * describes about its own list.
 *
 * ## The check that is not here yet, and why not
 *
 * **A dead-entry scan** — every key referenced by some call site, the rule
 * `exports.reachable.test.ts` applies to functions applied to sentences. It is the right
 * third test and it cannot be written while the sweep is still running: the catalogue is
 * being filled surface by surface, and a key committed a few minutes before the component
 * that draws it is the ordinary state of this branch rather than a defect. Written now it
 * would report about sixty live entries as dead. Add it in the commit that finishes the
 * sweep, keyed on the literal — `"key"` or `'key'` in any `.ts`/`.tsx` under `ui/src` —
 * which is why the call sites write the key out rather than assembling one. Until then,
 * an entry nothing draws is caught by nothing, and that is written here rather than left
 * to be discovered.
 */

import { describe, expect, it } from "vitest";
import { STRINGS, UNSHORTENABLE, mayNotShorten, t, type StringKey } from "./strings";

const keys = Object.keys(STRINGS) as StringKey[];

describe("the catalogue", () => {
  it("says something under every key", () => {
    const blank = keys.filter((key) => STRINGS[key].trim().length === 0);
    expect(blank, "a key with nothing behind it is a sentence that went missing").toEqual([]);
  });
});

describe("the strings a translation may not shorten", () => {
  it("flags nothing that is not in the catalogue", () => {
    const stale = [...UNSHORTENABLE].filter((key) => !(key in STRINGS));
    expect(
      stale,
      "a key is flagged as unshortenable and no longer exists. The flag has to go with " +
        "the sentence, or it stands over nothing.",
    ).toEqual([]);
  });

  it("still flags every sentence the honesty rule turns on", () => {
    // Named rather than counted. Each of these is a case where the shorter sentence is a
    // different, false claim: an observation drawn as a gate, a remote pane drawn as
    // local, a matching trigger drawn as dormant, a level drawn as a way to be asked
    // less about risk. A count would let one be swapped for another.
    const anchors: StringKey[] = [
      "inspector.observed.why",
      "inspector.state.waitingForPermission",
      "app.remote.noHost",
      "app.notice.noShellForText",
      "workspace.tag.notEnabled.why",
      "workspace.tag.matchingNow.why",
      "workspace.reach.triggers",
      "disclosure.note.expert",
      "disclosure.readsToday",
    ];
    const dropped = anchors.filter((key) => !mayNotShorten(key));
    expect(
      dropped,
      "a sentence that carries a refusal or a caveat lost its flag. Shortening one of " +
        "these in any language turns it into a claim Tervin cannot make good on.",
    ).toEqual([]);
  });
});

describe("the formatter", () => {
  it("puts a value where the placeholder is", () => {
    expect(t("inspector.openFile", { path: "src/main.rs" })).toBe("Open src/main.rs in Review");
  });

  it("picks the plural form from the number and writes the number into it", () => {
    expect(t("app.rail.decisions", { n: 1 })).toBe("1 decision");
    expect(t("app.rail.decisions", { n: 4 })).toBe("4 decisions");
    expect(t("app.tabClose.running", { n: 1 })).toBe(
      "One command started in this tab and has not finished:",
    );
    expect(t("app.tabClose.running", { n: 3 })).toBe(
      "3 commands started in this tab and have not finished:",
    );
  });

  it("leaves a placeholder it was given nothing for standing, rather than blank", () => {
    // The loud failure is the right one for text. A blank where a path should be reads
    // as a file with no name; `{path}` on screen is reported as the defect it is.
    expect(t("inspector.openFile")).toBe("Open {path} in Review");
    expect(t("app.rail.decisions")).toBe("{n, plural, one {# decision} other {# decisions}}");
  });

  it("counts two plurals in one sentence off two different numbers", () => {
    // The form no ternary could have carried, and the reason the Deck's heading is in
    // here at all: the noun agrees with how many agents there are and the verb with how
    // many of them are waiting, so a language where those two agree differently has
    // somewhere to say so. `${n} agent${plural} need${waiting === 1 ? "s" : ""} you` was
    // English grammar compiled into two ternaries over two different counts.
    expect(t("deck.heading.waiting", { waiting: 1, total: 1 })).toBe("1 of 1 agent needs you");
    expect(t("deck.heading.waiting", { waiting: 1, total: 2 })).toBe("1 of 2 agents needs you");
    expect(t("deck.heading.waiting", { waiting: 2, total: 4 })).toBe("2 of 4 agents need you");
  });

  it("holds_no_plural_with_a_placeholder_inside_an_arm_because_it_would_be_drawn_raw", () => {
    const raw = Object.entries(STRINGS).filter(
      ([, text]) => text.includes("plural,") && /plural,/.test(text.replace(/\{\w+,\s*plural,(?:\s*\w+\s*\{[^{}]*\})+\s*\}/g, "")),
    );
    expect(raw.map(([key]) => key)).toEqual([]);
  });

  it("counts the plural off the same value it prints", () => {
    // A string rather than a number, because a count arriving from a length or a reduce
    // is one and a count arriving from the wire may not be.
    expect(t("workspace.unattended.runs", { n: "1" })).toBe("1 command a trigger here runs");
  });
});
