/**
 * No emoji reaches the interface.
 *
 * `docs/DESIGN.md` lists Emoji among the instant rejects and `CLAUDE.md` repeats it,
 * and two shipped for the whole life of the product anyway: a pin on ThreadPanel's
 * working-directory button and a rocket in Settings' terminal-font specimen. Neither
 * was caught by anything, because nothing read a codepoint — `surfaces.dom.test.tsx`
 * asserted the button's `title` and the `unpin` beside it and never its text, and the
 * specimen was only ever checked for its ligature setting.
 *
 * `glyphs.test.ts` did see both, and recorded them rather than removing them: the pin
 * "should not be here at all… replacing it is a design decision", the rocket "the one
 * place the rule does not obviously bite". Spec 20.2 is that decision, and this file
 * is what keeps it made. The pin became the word `pinned`, per the same rule that says
 * a state reads `waiting` and `running` rather than wearing an icon; the rocket was
 * deleted, because the sentence under the specimen claims a Nerd Font check and the
 * four private-use glyphs are what performs it.
 *
 * This is the test for the class rather than for the two instances, in the shape
 * `type-floor.test.ts` and `tokens.test.ts` already use here: a static scan over
 * `ui/src`, because a rule enforced by review is a rule enforced until the reviewer is
 * busy.
 *
 * ## What counts as an emoji, and what is left to `glyphs.test.ts`
 *
 * The obvious rule — Unicode's `Extended_Pictographic` — is wrong, and wrong in the
 * direction that would make this file a nuisance. It contains © ® ™ ↔ ★ ♠ ♥ ♪ ▶ ☐ ⚠ and
 * two hundred and seventy-nine other characters that are typography by any reading,
 * and this repository already draws ✓ ✕ ❯ ▾ ▸ deliberately. A rule that rejects the
 * dingbats gets narrowed by the first person it inconveniences, and then it catches
 * nothing.
 *
 * So the line is drawn at the *presentation*: a character is an emoji here if a
 * platform draws it as a colour pictograph without being asked, if it is asked to with
 * a U+FE0F, if it is a skin-tone modifier, or if it is pictographic and lives in the
 * planes Unicode added for emoji. Everything below U+1F000 without a U+FE0F is a
 * monochrome symbol that renders in a text face beside text, which is a typography
 * question rather than this one.
 *
 * That leaves a real gap, stated rather than papered over: a bare `⚠` or `⏸` or `☑`
 * passes here. It is not unguarded — `glyphs.test.ts` requires every non-ASCII
 * character written in `ui/src` to carry a written decision about which face draws it,
 * so one arriving is a failure there with a person reading it. What that file cannot
 * do is refuse a class, which is why both exist.
 *
 * What a green run here does not mean: that no emoji reaches the *screen*. Strings
 * built in Rust and drawn by a component are outside `ui/src`, as is anything a user
 * or an agent types. The claim is about what this repository writes into its own
 * interface.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");
const REPO = join(SRC, "..", "..");

/** Default emoji presentation: drawn in colour with no variation selector. */
const EMOJI_PRESENTATION = /\p{Emoji_Presentation}/u;

/** A skin-tone modifier. Never alone, but its base may be a text-presentation glyph. */
const EMOJI_MODIFIER = /\p{Emoji_Modifier}/u;

/** Pictographic — far broader than emoji, and only ever used with a second condition. */
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

/**
 * U+FE0F, the variation selector that asks for the colour form explicitly.
 *
 * Written as an escape because the character is zero-width: as a literal it is an
 * empty-looking pair of quotes that the next reader deletes as a typo.
 */
const EMOJI_SELECTOR = "\uFE0F";

/**
 * The floor of the planes Unicode allocated for emoji.
 *
 * Below it, pictographic and text-presentation means a dingbat, an arrow, a card suit
 * or a chess piece — 282 characters, and the ones this product uses are among them.
 * Above it the same combination means a text-default emoji: 🌡, 🖥, 🗒. Splitting the
 * pictographic property at this codepoint is what lets the rule reject the second
 * group without touching the first.
 */
const EMOJI_PLANES = 0x1f000;

/** Whether `character`, followed in the text by `next`, is an emoji. */
function isEmoji(character: string, next: string | undefined): boolean {
  if (EMOJI_PRESENTATION.test(character)) return true;
  if (EMOJI_MODIFIER.test(character)) return true;
  if (!PICTOGRAPHIC.test(character)) return false;
  return character.codePointAt(0)! >= EMOJI_PLANES || next === EMOJI_SELECTOR;
}

/**
 * Every emoji in `text`, by codepoint index.
 *
 * Iterated as codepoints rather than as UTF-16 units: every emoji outside the BMP is a
 * surrogate pair, and walking the units would test two halves of a rocket against a
 * property neither half has.
 */
function emojiIn(text: string): { character: string; at: number }[] {
  const characters = [...text];
  const found: { character: string; at: number }[] = [];
  characters.forEach((character, at) => {
    // ASCII short-circuit. Nothing below U+0080 is pictographic, and skipping it here
    // keeps three property tests off every byte of every source file.
    if (character.codePointAt(0)! < 0x80) return;
    if (isEmoji(character, characters[at + 1])) found.push({ character, at });
  });
  return found;
}

/**
 * Every source file that can put a character on the screen.
 *
 * Tests are excluded, and this file is the reason: the controls below are written as
 * literal emoji, and a scan that read them would fail on its own evidence. The cost is
 * that a fixture may carry one — `lib/triggers.thread.test.ts` does, deliberately,
 * because a trigger pattern has to survive whatever the terminal emits. A fixture is
 * not the interface.
 */
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.(tsx?|css)$/.test(entry.name) && !entry.name.includes(".test.")) {
      out.push(path);
    }
  }
  return out;
}

interface Site {
  /** Path relative to `ui/src`. */
  file: string;
  line: number;
  character: string;
}

function emojiSites(): { sites: Site[]; fileCount: number } {
  const sites: Site[] = [];
  const files = walk(SRC);

  for (const file of files) {
    const short = file.slice(SRC.length + 1);
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, index) => {
        for (const { character } of emojiIn(line)) {
          sites.push({ file: short, line: index + 1, character });
        }
      });
  }

  return { sites, fileCount: files.length };
}

const { sites, fileCount } = emojiSites();

/**
 * Characters the interface draws on purpose, every one of them carrying a note in
 * `glyphs.test.ts`'s INVENTORY. None may be classified as an emoji.
 *
 * This half of the evidence is the one that matters over time. A test that only
 * asserts an empty list is satisfied by a rule that matches nothing, and the way this
 * rule dies is by being narrowed until the close button stops tripping it. So the
 * close button is here, and so is everything beside it.
 */
const DELIBERATE = [
  "·", "×", "–", "—", "“", "”", "…", "−", "↑", "↓",
  "⌘", "⇧", "⌥", "⌃", "↵", "⇥", "⌫", "⌦", "←", "→", "⏎",
  "▾", "▸", "✓", "✕", "─", "❯",
  "日", "本", "語",
  // The four private-use glyphs the font specimen exists to probe. Nothing is
  // required to have them, which is the point; they must not be read as emoji.
  "", "", "", "",
  // Not written in ui/src today, and here anyway: these are the characters most
  // likely to be reached for next, and each is typography rather than an emoji.
  "↔", "★", "♠", "♥", "♦", "♣", "♪", "▶", "☐", "⚠", "©", "®", "™",
];

/**
 * Characters the rule must reject. The first two are the two that shipped.
 *
 * `⚠️` is `⚠` plus a U+FE0F and appears in both lists on purpose: the same base
 * character is typography alone and an emoji when it has been asked to be one, and a
 * rule that could not tell them apart would have to give up one of the two claims.
 */
const REJECTED = [
  "📌", "🚀", "✅", "❌", "🎉", "🙂", "⏳", "🟢", "🔴", "💡", "✨", "🔥",
  "⚠️", "▶️", "↔️", "🇿🇦", "👍🏽", "🧑‍💻", "🌡", "🖥", "🗒",
];

describe("the emoji reject", () => {
  it("no_emoji_reaches_the_interface", () => {
    const found = sites
      .map((site) => {
        const code = site.character.codePointAt(0)!.toString(16).toUpperCase();
        return `${site.file}:${site.line} — U+${code} ${site.character}`;
      })
      .sort();

    expect(
      found,
      `An emoji is written in ui/src. docs/DESIGN.md lists it among the instant ` +
        `rejects, and the two that shipped are what this file was written for: a pin ` +
        `on the working-directory button and a rocket in the font specimen. If it is ` +
        `carrying a state, the state is a word — waiting, running, pinned. If it is ` +
        `carrying a meaning, write the meaning. If a monochrome symbol genuinely is ` +
        `the right mark, it is not an emoji and this will not object; give it an ` +
        `INVENTORY entry in glyphs.test.ts saying which face draws it.`,
    ).toEqual([]);
  });

  it("does_not_reject_the_marks_the_chrome_draws_on_purpose", () => {
    const wrongly = DELIBERATE.filter((mark) => emojiIn(mark).length > 0);

    expect(
      wrongly,
      `The rule now rejects a character the interface draws deliberately. Unicode ` +
        `calls two hundred and eighty of these pictographic — © ® ™ ↔ ★ ♥ ⚠ among ` +
        `them — and they are typography, not emoji. Widening the rule until it ` +
        `catches them is how it gets narrowed until it catches nothing.`,
    ).toEqual([]);
  });

  it("rejects_a_pin_a_rocket_and_every_other_shape_an_emoji_arrives_in", () => {
    const missed = REJECTED.filter((emoji) => emojiIn(emoji).length === 0);

    expect(
      missed,
      `The rule no longer catches an emoji. The list covers the shapes one arrives ` +
        `in: a colour pictograph, a text-presentation one asked for its colour form ` +
        `with U+FE0F, a flag built from regional indicators, a skin tone, a ` +
        `zero-width-joined sequence, and a pictograph in the planes added for emoji.`,
    ).toEqual([]);
  });

  it("finds_the_reject_still_published_in_the_document_it_comes_from", () => {
    // The rule is docs/DESIGN.md's, not this file's. If the instant-reject list ever
    // drops Emoji, this test is enforcing a rule the product no longer holds, and the
    // failure should be here rather than in a review six months later.
    const design = readFileSync(join(REPO, "docs", "DESIGN.md"), "utf8");
    const rejects = /## Instant rejects\n\n([\s\S]*?)\n\n/.exec(design);

    expect(rejects, "docs/DESIGN.md no longer publishes an instant-reject list").not.toBeNull();
    expect(
      rejects![1]!.includes("Emoji"),
      `docs/DESIGN.md's instant rejects no longer name Emoji. Either the rule was ` +
        `dropped, in which case delete this file, or the list was edited by accident.`,
    ).toBe(true);
  });

  it("scans_enough_of_the_interface_that_a_broken_walk_cannot_pass_silently", () => {
    // Without this, a path mistake makes the first assertion compare two empty lists
    // and report success while reading nothing at all.
    expect(fileCount).toBeGreaterThan(20);
  });
});
