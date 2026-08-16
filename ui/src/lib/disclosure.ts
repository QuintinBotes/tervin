/**
 * How much Tervin explains, as spec 19.4 defines it.
 *
 * Three levels and no fourth. Guided adds *exactly one* plain-English sentence under a
 * command — `DESIGN.md:318` states that constraint, and it is the whole design: a
 * Guided mode that becomes chatty defeats it. Standard is what the product does today.
 * Expert removes explanatory text and confirmations that are not safety-bearing, and
 * **removes no safety confirmation at all** — a level that quietly disabled a check
 * would be `bypassPermissions` under another name, which this product refuses. That
 * refusal is the reason an unrecognised stored value is reported rather than mapped to
 * the nearest thing: the value most likely to be typed into this row by hand is one
 * asking for a level Tervin does not have.
 *
 * This module holds the vocabulary and nothing that decides anything. The level lives
 * in the store, is written to its own settings row, and is read by the status rail and
 * by Settings; keeping the words here means the rail and the panel cannot come to
 * disagree about what a level is called.
 */

/** The three levels, in the order they are offered — least explanation last. */
export type DisclosureLevel = "guided" | "standard" | "expert";

/**
 * The level a profile that has never chosen one is on.
 *
 * Standard rather than Guided, which is the opposite of what a first-run default
 * usually is. Guided now adds a sentence where the classifier has one, so the original
 * reason — a level nothing implemented — has gone; the decision has not, for a better
 * one. Guided changes what every Block row looks like, and a workspace that quietly
 * arrived that way would have someone hunting for the setting that did it. Onboarding
 * asks the question directly, so a user who wants Guided says so.
 */
export const DEFAULT_DISCLOSURE: DisclosureLevel = "standard";

/**
 * Settings key holding the chosen level.
 *
 * Its own row rather than a field on the `appearance` record, for the reason
 * `customThemes` is kept out of it: that record is a set of scalars rewritten whole on
 * every font-size nudge, and the disclosure level moves on an entirely different
 * schedule — once during onboarding, and then rarely.
 */
export const DISCLOSURE_KEY = "disclosureLevel";

/** Every level, for a picker that must offer all three and cannot go stale. */
export const DISCLOSURE_LEVELS: readonly DisclosureLevel[] = ["guided", "standard", "expert"];

/** How a level is written where it is a name: the picker, and the rail's slot. */
export const DISCLOSURE_NAMES: Record<DisclosureLevel, string> = {
  guided: "Guided",
  standard: "Standard",
  expert: "Expert",
};

/**
 * What each level actually changes, in one sentence, for the tooltip and the picker.
 *
 * Expert's sentence says what it does *not* do in the same breath as what it does. It
 * is the only one of the three where a wrong guess is dangerous — someone choosing it
 * to be asked less has to read that being asked about a risky command is not part of
 * what goes away.
 */
export const DISCLOSURE_NOTES: Record<DisclosureLevel, string> = {
  guided: "One plain-English sentence under a command, and no second one.",
  standard: "The default. Explanations where a surface has one to give.",
  expert:
    "No explanatory text, and no confirmation that is not safety-bearing. Safety confirmations stay: no level in Tervin removes one.",
};

/**
 * What each level does today, and what it does not do yet, in the two places it is shown.
 *
 * This replaced a flat "nothing reads the level yet", which stopped being true when
 * Guided started drawing a sentence under a Block. What has not changed is why the
 * sentence exists: a picker that described only what a level *means* would be a claim
 * about behaviour Tervin does not have. So it names the one surface that reads the level
 * and states, in the same breath, that Expert removes nothing — including the thing it
 * will never remove.
 *
 * Guided's half also has to say that some commands get no sentence, because the first
 * thing a Guided user meets is a screen where most rows have no line under them, and a
 * mode that had promised one per command would look broken rather than careful.
 *
 * Narrow it in the change that widens what reads the level, and not before: the tests
 * that assert it is on screen exist to make that edit deliberate.
 */
export const DISCLOSURE_READS_TODAY =
  "One surface reads the level: in Guided, a Block carries one sentence under the command where Tervin's own classifier has one to give, and none where it does not. Nothing else changes yet — Expert removes no text, and no level removes a safety confirmation.";

/** The status rail's slot for a level: `Guided mode`. */
export function disclosureRailLabel(level: DisclosureLevel): string {
  return `${DISCLOSURE_NAMES[level]} mode`;
}

/** The rail slot's tooltip: what the level means, what it does today, where it moves. */
export function disclosureRailTitle(level: DisclosureLevel): string {
  return `${DISCLOSURE_NOTES[level]}\n\n${DISCLOSURE_READS_TODAY}\n\nChange it in Settings under Appearance.`;
}

/** A stored value read back: the level in force, and why it is not the stored one. */
export interface ParsedDisclosure {
  level: DisclosureLevel;
  /** One sentence for the notice rail, or null when nothing was refused. */
  refused: string | null;
}

/**
 * Longest stored value quoted back in a refusal, in characters.
 *
 * Enough to recognise what was written — the values anyone would type by hand are one
 * word — and short enough that a corrupt row holding a megabyte cannot put a megabyte
 * on the notice rail. The point of quoting it is recognition, not reproduction.
 */
const QUOTED_VALUE_CHARS = 32;

/**
 * Read a stored disclosure level, refusing anything that is not one of the three.
 *
 * An absent row is not a failure: it is a profile that has never been asked, and it
 * gets the default silently. A row holding something else is a different thing
 * entirely, and it comes back with a sentence rather than being mapped to the nearest
 * level — the same shape as `read_triggers` in `state.rs` and `registerCustomThemes`,
 * both of which refuse and say so rather than guess. A level chosen once and silently
 * replaced at the next launch is exactly the kind of quiet wrongness those exist for.
 *
 * `bypass` is the value worth naming, and the sentence names it: it is the fourth mode
 * the design assets keep asking for and the product permanently declines, so someone
 * who wrote it here should be told that no level removes a safety confirmation rather
 * than left to infer it from being on Standard.
 */
export function parseDisclosure(raw: string | null): ParsedDisclosure {
  if (raw === null) return { level: DEFAULT_DISCLOSURE, refused: null };

  // Trimmed before matching, not after failing. This row can be edited by hand, and a
  // trailing newline is a typo rather than a different answer.
  const value = raw.trim();
  if (isDisclosureLevel(value)) return { level: value, refused: null };

  const quoted =
    value.length === 0
      ? "empty"
      : `“${value.slice(0, QUOTED_VALUE_CHARS)}${value.length > QUOTED_VALUE_CHARS ? "…" : ""}”`;
  const bypass =
    value.toLowerCase().startsWith("bypass")
      ? " Tervin has no level that removes a safety confirmation."
      : "";

  return {
    level: DEFAULT_DISCLOSURE,
    // Says what will happen to the unreadable value, because the next choice in
    // Settings overwrites it and someone who wanted it back has until then.
    refused:
      `Your disclosure level was stored as ${quoted}, which is not a level Tervin has, ` +
      `so ${DISCLOSURE_NAMES[DEFAULT_DISCLOSURE]} is in force.${bypass} ` +
      `Choosing one in Settings replaces it.`,
  };
}

/** Whether a string is one of the three, narrowed so the caller can use it as one. */
export function isDisclosureLevel(value: string): value is DisclosureLevel {
  return (DISCLOSURE_LEVELS as readonly string[]).includes(value);
}
