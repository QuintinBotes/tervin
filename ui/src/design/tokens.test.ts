/**
 * Every custom property the interface reads has to resolve.
 *
 * This is a test for a failure mode CSS gives no error channel for. A declaration
 * whose value contains an undefined `var()` is dropped at parse time: no console
 * warning, no exception, and no visible difference from a property that was never
 * written. The palette, the approval sheet, Settings and directory jump all asked
 * for `--radius-lg`, nothing defined it, and all four rendered with square corners
 * for as long as nobody looked closely. Three list overlays asked for
 * `--tervin-hover` and their selected row lost its fill entirely, leaving a 2px
 * teal left border as the only mark of which row Enter would act on.
 *
 * Like `reachable.test.ts` this is the test for the class rather than an instance,
 * and it is static because that is where the evidence is: the name is written in a
 * source file and defined in a source file, and matching the two sets needs no DOM.
 *
 * What it cannot check is whether a resolved value is the *right* value. No headless
 * browser is wired up in this project, so nothing here verifies that an overlay's
 * corner is 8px rather than 40px. That remains a screenshot's job.
 *
 * Re-run as spec 20.3's baseline, after the thirteen specs of interface work that sit
 * between the repair and the design pass. Nothing new is undefined and both lists
 * below are unchanged, so every corner and every size the design pass is about to be
 * judged on is one somebody chose rather than one a dropped declaration left at zero.
 * That is the whole of what a green run here says — the names resolve. Whether they
 * resolve to the Paper Chrome values is `token-values.test.ts`.
 *
 * Both lists below are assertions rather than reports on purpose, and spec 20 walked
 * into both of them: 20.6 deleted `--text-page` and 20.11 deleted `--motion-slow` —
 * and `--motion-base` with it — all of which were in the unread set, so each deletion
 * took this file red until the line reasoning about the token was deleted alongside
 * it. That is the mechanism doing its job rather than a test to loosen when it fires.
 * Three of the four names that have left this list since the repair left it by being
 * deleted, which is the outcome the list is for: an unread token is not a bug, and it
 * is also not free, and asserting the set is what forces somebody to say which.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REDESIGN_SHEETS } from "./redrawn";

const SRC = join(new URL("./", import.meta.url).pathname, "..");

/**
 * A `var(--name)` read. The optional second group catches an interpolated name —
 * `var(--tervin-${tone})` — which the plain match cannot resolve.
 */
const REFERENCE = /var\(\s*(--[A-Za-z0-9_-]+)(\$\{)?/g;

/**
 * The same read taken apart: the literal prefix, the expression, and any literal
 * suffix. Everything the expression can expand to is resolved below and audited
 * exactly like a name that was written out in full.
 */
const INTERPOLATED =
  /var\(\s*(--[A-Za-z0-9_-]*)\$\{([^{}]*)\}([A-Za-z0-9_-]*)\s*\)/g;

/** A custom property declared in a stylesheet. */
const CSS_DEFINITION = /^\s*(--[A-Za-z0-9_-]+)\s*:/gm;

/**
 * A custom property written from TypeScript: through `setProperty` directly, through the
 * one-word `set` helper `applyChrome` uses for its chrome tokens, or as a key in an
 * inline `style` object.
 *
 * The third arm arrived with the redesign's data table, whose `grid-template-columns` is
 * the surface's rather than the stylesheet's — the header and the row read one
 * `--data-columns` so a column cannot be added to one and not the other. Written as an
 * object key it was invisible here, and the audit reported the name as read-but-undefined,
 * which is the opposite of the truth: a definition this file cannot see is the same defect
 * as a name nothing defines, one direction over. `TerminalPane` has written
 * `--tervin-font-mono` the same way since spec 20.5 and only passed because the property
 * is also declared in `:root`.
 */
const TS_DEFINITION =
  /(?:(?:setProperty|\bset)\(\s*["'](--[A-Za-z0-9_-]+)["']|["'](--[A-Za-z0-9_-]+)["']\s*:)/g;

interface Audit {
  /** Property name to the files that read it. */
  used: Map<string, Set<string>>;
  defined: Set<string>;
  /** Names the redesign's own sheets define (`redrawn.ts`), which Tailwind reads. */
  themed: Set<string>;
  /** `file: name` for every name a template literal can assemble at runtime. */
  interpolated: string[];
  fileCount: number;
}

/**
 * Every value a template interpolation inside a `var()` can expand to.
 *
 * The names in question are not written anywhere, so nothing else in this file can
 * see them: `var(--tervin-${tone === "muted" ? "line" : tone})` reads three or four
 * properties depending on a value, and an undefined one among them drops the whole
 * declaration in exactly the silent way the docblock describes. Recording the call
 * site instead — which this test did — proves only that a person once looked at it,
 * and goes on passing after the expression is changed to name something that does
 * not exist.
 *
 * Conditions are not evaluated, only the branches, so the result is a superset: a
 * ternary whose test can never be true still contributes its arm. That is the safe
 * direction — every name it yields has to be defined, and an unreachable one being
 * defined costs nothing.
 *
 * Anything that is not a string, a ternary, a `const` in the same file or the one call
 * {@link riskTones} knows throws. A resolver that quietly returned nothing for a shape
 * it did not know would put the hole back where it was, one level further down.
 */
function expansions(expression: string, source: string, seen = new Set<string>()): string[] {
  const text = expression.trim();

  // No quote inside, so `"a" + "b"` is not read as one string containing `" + "`.
  const literal = /^(["'])([^"']*)\1$/.exec(text);
  if (literal) return [literal[2]!];

  const branch = ternary(text);
  if (branch) {
    // A copy per branch. `seen` guards against a const defined in terms of itself,
    // and that is a property of one path down the expression — sharing the set would
    // make `x ? a : a` look like a cycle because the second arm had been here before.
    return [
      ...expansions(branch.consequent, source, new Set(seen)),
      ...expansions(branch.alternate, source, new Set(seen)),
    ];
  }

  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(text)) {
    if (seen.has(text)) throw new Error(`\`${text}\` is defined in terms of itself`);
    seen.add(text);
    const binding = new RegExp(`\\bconst\\s+${text}\\s*=\\s*([^;]+);`).exec(source);
    if (!binding) {
      throw new Error(
        `\`${text}\` is interpolated into a var() but is not a \`const\` in the same ` +
          `file, so its values cannot be read from here. Write the names out, or ` +
          `teach this resolver the shape.`,
      );
    }
    return expansions(binding[1]!, source, seen);
  }

  if (/^(?:api\.)?riskTone\(/.test(text)) return riskTones();

  throw new Error(
    `\`${text}\` is interpolated into a var() and is neither a string, a ternary, ` +
      `nor a local const. Every name it can produce has to be checked against the ` +
      `defined set, so either simplify the expression or widen this resolver.`,
  );
}

/**
 * The tones `api.riskTone` can answer with, read out of its own table.
 *
 * The one function this resolver knows, and it is here rather than in the branches
 * above because it is the shape those branches cannot follow: a call across a module
 * boundary. The sheet's border used to be a ternary written at the call site, which the
 * resolver read directly — the ternary was also the fourth hand-written copy of one
 * mapping, and one of the copies had already drifted into `tone-${level}`, which names
 * classes that exist in no stylesheet.
 *
 * Parsed out of `lib/api.ts` rather than restated here, because a hand-copied list would
 * put back exactly the hole this file exists to close, one file further over: a level
 * added to `RISK_TONE` with a tone nothing defines would go on passing. Deduplicated
 * because two levels share `amber` and the record below is a list of names, not of
 * lookups.
 */
function riskTones(): string[] {
  const source = readFileSync(join(SRC, "lib/api.ts"), "utf8");
  const table = /const RISK_TONE[^=]*=\s*\{([^}]*)\}/.exec(source);
  if (!table) {
    throw new Error(
      "`RISK_TONE` is not in ui/src/lib/api.ts in the shape this reads. It is where " +
        "`riskTone` gets its answers, so if it has moved, point this at the new one.",
    );
  }
  return [...new Set([...table[1]!.matchAll(/:\s*["']([^"']+)["']/g)].map((m) => m[1]!))];
}

/** Split `a ? b : c` at its own `?` and `:`, ignoring nested and unrelated ones. */
function ternary(text: string): { consequent: string; alternate: string } | null {
  let depth = 0;
  let quote = "";
  let question = -1;

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if ("([{".includes(c)) { depth++; continue; }
    if (")]}".includes(c)) { depth--; continue; }
    if (depth !== 0) continue;
    // `?.` is optional chaining and `??` is a default; neither opens a ternary.
    if (c === "?" && text[i + 1] !== "." && text[i + 1] !== "?" && text[i - 1] !== "?") {
      question = i;
      break;
    }
  }
  if (question < 0) return null;

  // The matching colon is the first at depth zero with no unclosed `?` before it.
  let pending = 0;
  quote = "";
  depth = 0;
  for (let i = question + 1; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if ("([{".includes(c)) { depth++; continue; }
    if (")]}".includes(c)) { depth--; continue; }
    if (depth !== 0) continue;
    if (c === "?" && text[i + 1] !== "." && text[i + 1] !== "?") { pending++; continue; }
    if (c === ":") {
      if (pending === 0) {
        return {
          consequent: text.slice(question + 1, i),
          alternate: text.slice(i + 1),
        };
      }
      pending--;
    }
  }
  throw new Error(`\`${text}\` opens a ternary with no matching \`:\``);
}

/**
 * Every source file that can read or define a custom property.
 *
 * Test files are excluded, this one included: a test names properties in prose and
 * in the patterns it matches with, none of which any browser ever parses.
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

function audit(): Audit {
  const used = new Map<string, Set<string>>();
  const defined = new Set<string>();
  const themed = new Set<string>();
  const interpolated: string[] = [];
  const files = walk(SRC);

  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const short = file.slice(SRC.length + 1);

    const read = (name: string) => {
      const readers = used.get(name) ?? new Set<string>();
      readers.add(short);
      used.set(name, readers);
    };

    let dynamicReads = 0;
    for (const [, name, dynamic] of text.matchAll(REFERENCE)) {
      if (dynamic) dynamicReads++;
      else read(name!);
    }

    // Resolved reads join `used`, so an expansion that names nothing fails the same
    // assertion a name written out in full would. The count is checked against the
    // detection above: an interpolation whose expression contains a brace does not
    // match `INTERPOLATED`, and without this it would vanish rather than fail.
    let resolvedReads = 0;
    for (const [, prefix, expression, suffix] of text.matchAll(INTERPOLATED)) {
      resolvedReads++;
      for (const value of expansions(expression!, text)) {
        const name = `${prefix}${value}${suffix}`;
        read(name);
        interpolated.push(`${short}: ${name}`);
      }
    }

    if (resolvedReads !== dynamicReads) {
      throw new Error(
        `${short} has ${dynamicReads} interpolated var() reads but only ` +
          `${resolvedReads} could be taken apart. The unhandled one is invisible to ` +
          `every assertion in this file.`,
      );
    }

    if (file.endsWith(".css")) {
      // The redesign's own sheets define names Tailwind reads at build time, through no
      // `var()` this scan can see. They resolve a read like any other definition, and
      // they are kept out of the unread report below, which is about `base.css`.
      const into = REDESIGN_SHEETS.includes(short) ? themed : defined;
      for (const [, name] of text.matchAll(CSS_DEFINITION)) into.add(name!);
    } else {
      // Two capture groups, one per arm of the alternation, and exactly one of them is
      // set on any given match.
      for (const [, called, key] of text.matchAll(TS_DEFINITION)) defined.add((called ?? key)!);
    }
  }

  return { used, defined, themed, interpolated, fileCount: files.length };
}

describe("the design tokens the interface reads", () => {
  const { used, defined, themed, interpolated, fileCount } = audit();

  it("resolves every property name a surface reads", () => {
    const undefinedNames = [...used.entries()]
      .filter(([name]) => !defined.has(name) && !themed.has(name))
      .map(([name, readers]) => `${name} — read by ${[...readers].sort().join(", ")}`)
      .sort();

    expect(
      undefinedNames,
      `These names are read but never defined. CSS drops the whole declaration when a ` +
        `var() is unresolved, so each one is a control silently rendering without the ` +
        `radius, colour or size it asked for. Define it in design/base.css, or in ` +
        `applyChrome if it is a chrome colour.`,
    ).toEqual([]);
  });

  it("expands a property name assembled at runtime into the names it can produce", () => {
    // The record of what the resolver got, so a change to the expression is visible
    // as a change to this list rather than as a silent difference in what is checked.
    // Each of these is also in `used`, so the assertion above is the one that fails if
    // an expansion names nothing — proved by pointing the sheet's border at a token
    // that does not exist and watching that test, not this one, go red.
    //
    // `--tervin-muted` is here and is not reachable: the expression takes the other
    // arm precisely when `tone` is `"muted"`. The resolver reads branches and not
    // conditions, so it over-collects, which costs a defined token and no accuracy
    // anywhere it matters.
    //
    // Spec 20.10.3 moved the card's expression from `border` to `borderColor` when the
    // card became `.permission-card`, and this list did not move: the resolver reads
    // the `var()` and not the property it sits in, and the expression itself is
    // unchanged.
    //
    // **The approval sheet was the second entry here and is not any more, and its
    // absence is the thing to read.** It had the same expression as the card and drew
    // the request's risk level in its own edge. The redesign gives that edge to the
    // accent instead — one meaning, *this needs you*, and the same edge a focused pane
    // wears — so the border is a constant now and there is nothing left to interpolate.
    // That does not lose the level: the sheet still draws it as a word, a dot and a tone
    // class beside it, so the state-word rule is satisfied by a name rather than by a
    // colour, which is the stronger half of it anyway.
    //
    // What that leaves is the inspector as the only surface assembling a token name at
    // runtime, and it names all four levels including `low` — a permission card always
    // has a risk level, and the card draws its own border, so its low-risk arm has to
    // name `--tervin-line` rather than fall through to a stylesheet default.
    //
    // Which means the two renderings of one request no longer border themselves the same
    // way. That was an argument for keeping them in step and it is worth being honest
    // that it is spent: they now agree on the level in the word, the dot and the tone,
    // and disagree in the edge on purpose, because only one of the two is holding an
    // action still.
    //
    // **The inspector left in spec 048 phase 7**, which leaves nothing assembling a name:
    // its permission card names each edge whole (`var(--destructive)`, `var(--foreground)`,
    // `var(--border)`), still one per level and still including `low`, and
    // `agents.dom.test.tsx` holds all three arms.
    expect(
      interpolated.sort(),
      `The names an interpolated custom property can expand to changed.`,
    ).toEqual([]);
  });

  it("accounts for every defined property name that no surface reads", () => {
    const unread = [...defined].filter((name) => !used.has(name)).sort();

    // Drift in the other direction, and the only half of it that is not a bug: an
    // unread token renders nothing wrong, it just sits there. So this is a report
    // rather than a defect check — but it is still an assertion, not a warning, for
    // the same reason the interpolated list above is. A name joining this set needs
    // the line explaining why it survives written by whoever added it, and a name
    // leaving it has either found a reader or become dead. Both want a person.
    expect(
      unread,
      `The set of defined-but-unread custom properties changed. Nothing is rendering ` +
        `wrong — no declaration is dropped by this — but every unread token needs a ` +
        `reason to stay. Add the name here with its line, or delete the token.`,
    ).toEqual([
      // **`--dc-4` was the one rung of the `--dc-N` scale with no reader and it has one
      // now**, which is the ending the note here predicted rather than the other one. 11px
      // is the reference design's header gap; it lost its last call site when 2c deleted
      // `components/ApprovalInbox.tsx`'s band inset, and the argument for keeping it was
      // that a scale with a hole at 11 is a scale the next surface spaces *around* rather
      // than on. The next surface spaced on it: `Tervin.dc.html:244-246` insets the mention
      // list's header and its rows by exactly 11, and `surfaces/terminal/terminal.css` reads
      // the rung for both. The line is kept as a note rather than deleted because the
      // prediction it made is the reason the rung survived to be read.
      //
      // **The seven motion rungs are the v3 table, landed a task ahead of the components
      // that time themselves with it**, and they are the second entry on this list of that
      // shape rather than a new one: the paragraph on the Glow superset below makes the
      // same argument, that a vocabulary specified as one decision arrives as one commit
      // because the alternative is a scale grown a rung at a time.
      //
      // What is different here is that the readers are already named. `--motion-modal-in`
      // and `--motion-modal-out` are the Modal's enter and exit, `--motion-pill` a card's
      // status pill, `--motion-underline` the tab underline and the rail's active border,
      // the two `--motion-toast-*` a toast arriving and leaving, and `--motion-node` a
      // graph node's spring. Every one of them is a component of `ui/src/design/glow/`,
      // and each leaves this list when that component lands. A name still here when the
      // Glow library is finished is a duration the design specified and nothing times.
      //
      // **Two of the seven went with the Glow primitives and the other five with the
      // composites.** `--motion-pill` is `.glow-pill`'s colour change, which is the row the
      // design's table names it for. `--motion-modal-in` left by a route the paragraph above
      // did not predict and that is worth recording: it is the switch thumb's travel, not a
      // modal's enter. 180ms is the duration the design gives both, and the thumb was built
      // first, so the rung found its second reader before its first. The name is the
      // modal's because that is the row of the table it was cut from; if the modal ever
      // wants a different figure, this is the note that says the toggle is reading it too.
      //
      // `--motion-fast` is not here and never was: every transition in `base.css` reads
      // it. The loops are not here either, because a keyframe's period is written at the
      // rule that starts it rather than as a token, and `design/motion.test.ts` holds the
      // 1s to 2s band over those directly.
      // `--h-24` used to sit here as "the one gap in the height scale, kept so the
      // scale is defined whole rather than grown a rung at a time". Spec 20.9 pinned
      // the button rungs by role instead of by size and deleted 24 and 28 with the
      // reasoning written beside the survivors in `base.css`.
      //
      // **The scale is six rungs now and none of them is here**, which is worth a line
      // because one of them nearly was. `--h-56` is the command bar's rung, and no control
      // in the product is 56 tall; it stayed off this list by having `--topbar-h` read it
      // rather than repeat the number, which is a real reader and not a formality. That is
      // the shape this list is for: an unread name is either given its reason or given a
      // call site, and a second literal holding the same 56 would have been neither.
      //
      // `--radius-system` used to sit here, and it is the entry that finally answered the
      // question this list asks. 12px, the macOS notification's corner, deliberately
      // foreign to Tervin's own scale because a native surface matches the system it sits
      // on rather than this product: a good argument, carried for four specs, with no
      // reader behind it the whole time. The Glow radius scale is five roles the chrome
      // writes, and a sixth name nothing draws had to either find its call site or go. It
      // went. If a native notification is ever drawn from this stylesheet the corner comes
      // back with the rule that needs it, which is the only way it can be checked.
      //
      // Spec 20 made that call, and it went the other way for the three tokens that
      // used to sit here. `--tervin-cursor`, `--tervin-selection` and
      // `--tervin-terminal-fg` are gone rather than unread: after 20.4 the cursor and
      // the foreground belong to the `TerminalPalette` and the selection to the
      // `ChromeTheme`, all three reach xterm.js through `toXtermTheme`, and none of
      // them was ever a colour a stylesheet could want. `applyChrome` no longer writes
      // a custom property nothing reads on that side of the split.
      //
      // **All three amber-block tokens have left this list, and the entry that held them
      // is worth keeping as a record of how.** `--tervin-amber-bg`, `--tervin-amber-line`
      // and `--tervin-amber-ink` are Paper Chrome's amber *block* — the fill, the outline
      // and the ink of a pending approval — and for a long time nothing in the product
      // rendered one. This entry said so, refused to forward-reference a slice that
      // might build it, and told whoever next opened the file to either draw the block
      // or take it out of `DESIGN.md` and `applyChrome` together.
      //
      // The redesign drew it. `.chip-waiting` was the pending pill and it read all
      // three. What is worth carrying forward is the near miss: the pill went in as
      // `--tervin-amber` on `--tervin-amber-bg`, one dot colour used as fill and ink,
      // and `contrast.test.ts` measured that pair at 2.70 under Paper on the one control
      // in this product that says an agent has stopped and wants an answer. The block
      // has three tokens because a fill needs an ink that is not the fill, and that is
      // the thing a later simplification will want to undo.
      //
      // **Two of the three are back on this list, and this is the entry that says why
      // they may stay.** The v3 cluster replaced the pending pill with the bell's badge
      // and `.chip-waiting` left the sheet, so nothing draws the block today. They are
      // not the case the paragraph above refused to forward-reference: that was a
      // vocabulary nobody had drawn and could not measure, and this is a vocabulary that
      // *was* drawn, was measured against all three chromes while it was, and had its one
      // dangerous pairing found by that measurement. The numbers survive the rule:
      // `the_amber_block_arrived_readable_because_it_was_measured_before_it_was_drawn`
      // still reads the two tokens directly and holds 9.65, 9.76 and 6.69, and
      // `the_one_state_colour_that_is_unreadable_under_a_chrome_is_amber_under_paper`
      // now refuses, as an absence, any rule putting `--tervin-amber` back on the fill.
      // So the pair a future pending chip needs is a checked pair rather than a promise,
      // which is the difference this list is really about. `--tervin-amber-bg` is here
      // since `FileCompare.tsx` stopped filling a diff row with it: that file reads
      // theme tokens now, and phase 8 deletes the old token with the rest.
      // `--dc-4` is unread again: spec 048's phase 7 drew the mention list on theme utilities,
      // and the two `terminal.css` rules that read it went with the old sheet. Phase 8 deletes
      // the `--dc-N` scale with `base.css`.
      "--dc-4",
      // Its three readers, Settings' detail lines under a status dot, were redrawn in
      // phase 7 and indent with `pl-6` beside `Mark`, a sum `components.test.ts` holds.
      // Phase 8 deletes the token with `base.css`.
      "--field-detail-indent",
      // The key-hint bar's height: its reader in `App.tsx` moved to a literal in phase 8,
      // and the token goes with `base.css` in the next commit.
      "--keyhint-h",
      "--tervin-amber-bg",
      "--tervin-amber-ink",
      "--tervin-amber-line",
      // **The one token in this product that a stylesheet cannot read, and the reason is
      // the API it is handed to.** `--tervin-well-path` is the cyan a file path in the
      // well is drawn in, and it reaches the screen through xterm's
      // `IDecorationOptions.foregroundColor`, which is documented as taking `#RRGGBB` and
      // nothing else. So `ui/src/terminal/pathdecorations.ts` resolves it off the root and
      // passes the string; there is no `var()` anywhere for this scan to see, and there
      // cannot be one. Its three siblings from the same change are not here:
      // `--tervin-well-card`, `--tervin-well-green` and `--tervin-well-red` are all read
      // by `.block-card-*` rules in `base.css` as well as by the registry.
      "--tervin-well-path",
      //
      // `--tervin-accent-ink` was the fourth, "text drawn on the accent, which arrives
      // with the primary button restyle in the same spec". It arrived: spec 20.9 pinned
      // the button's fill recipes and `.btn-primary` reads it. Its value is equal to
      // `--tervin-bg` under two of the three today, Glow and Paper, so the switch moved no
      // pixel under either, which is the argument for it rather than against: they are
      // equal by coincidence and a chrome that lightened its page would otherwise take
      // every filled button's label with it. Graphite has already parted, `#FFFFFF`
      // against a `#08080A` page, which is what a token existing for this buys.
      //
      // `--text-page` used to sit here: 27px, the top of the type scale, with the
      // line saying `--text-section` had come off this list when the document viewer
      // began drawing an `# H1` at 18px and that nothing rendered at 27. Spec 20.6
      // deleted it rather than keep the reason. Paper Chrome has no role above the
      // 16px surface title, so the rung was not waiting for a call site the way
      // `--h-24` is — it was a size the system had stopped having. `--text-label`
      // went the same way in the same slice and never reached this list, because
      // `.label` was reading it right up until it moved to the 10.5px rung.
      //
      // `--motion-base` (180ms) and `--motion-slow` (220ms) used to sit here with the
      // line "the scale is complete, its upper rungs are undrawn". Spec 20.11 deleted
      // both, and the reasoning that replaced them is the opposite one: the product has
      // one duration, 120ms, and 180 is a *bound* on it rather than a rung above it —
      // `design/motion.test.ts` enforces the bound over every declaration, which is a
      // thing a token cannot do. 220 fails that bound outright. The one 180ms in the
      // product, `bell-pulse`, is a literal on purpose because it mirrors a constant in
      // `TerminalPane.tsx`, so it was never a reader either name was waiting for.
      //
      // **The twenty-three below are the Glow superset, and they are one entry rather
      // than twenty-three.** `applyChrome` writes every one of them under every chrome
      // because a component must never ask which chrome it is in, and `base.css` reads
      // none of them because the surfaces that will are the components of
      // `ui/src/design/glow/`, which do not exist yet. So this is the one shape of unread
      // token this list has never held before: not a rung the system stopped having and
      // not a colour waiting for a call site that may never come, but a whole vocabulary
      // landed one commit ahead of its readers, deliberately and in one piece, because
      // `ChromeTokens` is what makes the three chromes one set.
      //
      // The line whoever deletes an entry needs: each of these leaves this list when a
      // Glow component reads it, and if a name is still here when that work is finished
      // it is a token the design specified and the product does not draw.
      //
      // **Seven of the twenty-three had gone that way before this task and the geometry
      // pass was why.** The five `--tervin-radius-*` have readers in `base.css`, which
      // names them by role, `--radius-panel` is `var(--tervin-radius-panel)` and so on, so
      // the corners a rule can ask for are the chrome's now. `--tervin-elevation-3` is
      // `--shadow-overlay`, the rung a modal casts. `--tervin-scrim` is `.overlay-scrim`'s
      // background, which was the one entry here with the task that would claim it named
      // beside it.
      //
      // **Fourteen more went with the Glow primitives, which is what this whole entry was
      // waiting for.** `design/glow/glow.css` is the first component sheet in the product
      // and it reads glass, its border and its blur on the panel, the card and the kebab;
      // the gradient on the primary button, the chosen chip, the chosen segment, the
      // switch that is on and the criteria bar; all three glows on the states that are the
      // statement; elevations 1 and 2 on the panel and on a card under the pointer; and all
      // five role colours as the classes `RoleIcon` draws through.
      //
      // **The list is empty, and this is the commit that emptied it.** The Glow composites
      // took the last seven: `--motion-modal-out` is the Modal's exit and `--motion-node`
      // the graph node's spring; `--motion-underline` is read three times, by the tab
      // strip's sliding bar and by the rail item's colour and its active border; the two
      // `--motion-toast-*` are a toast arriving and leaving; and `--tervin-diff-add` and
      // `--tervin-diff-del` are the DiffView row's line tints, which is what they were
      // written for and the reason they survived four specs of being unread.
      //
      // An empty list is not the end of this entry's usefulness, which is why the prose
      // above is kept rather than deleted with the names. What it records is the *shape* of
      // decision each departure was: a rung the system stopped having was deleted, a colour
      // waiting for a call site either found one or went, and a whole vocabulary landed one
      // commit ahead of its readers on purpose. The next name to arrive here needs an
      // argument of one of those three kinds, written beside it, and the history is what
      // says what such an argument looks like.
      //
      // **The top bar's height. Spec 048 phase 2 removed the bar and the one rule that read
      // this; the token stays until `base.css` is deleted in phase 8, because
      // `docs/DESIGN.md`'s chrome-height table and `design-doc.test.ts` still name it as
      // the old system's figure.
      "--topbar-h",
    ]);
  });

  it("scans enough of the interface that a broken walk cannot pass silently", () => {
    // Without this, a path mistake makes every assertion above compare two empty sets
    // and the file reports success while checking nothing.
    expect(fileCount).toBeGreaterThan(20);
    expect(used.size).toBeGreaterThan(40);
    expect(defined.size).toBeGreaterThan(40);
  });
});
