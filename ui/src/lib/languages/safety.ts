/**
 * Which sentences are about safety: until a speaker has read one, its translation is marked
 * as made by a machine wherever it is drawn (#1039, `EnglishOriginals`).
 *
 * Decided on the English words and not on a list of keys, because a sentence added tomorrow
 * about a refusal has to be marked tomorrow. A word too many costs a quiet line on a sheet; a
 * word too few shows an unread sentence about an approval as if somebody had vouched for it.
 * Every key flagged as one that may not be shortened is in it as well.
 *
 * Fetched together with a language, so an English launch does not hold it.
 */

import { mayNotShorten, STRINGS, type StringKey } from "../strings";

const WORDS = new RegExp(
  [
    // What is decided, and by whom.
    "approv", "\\ballow", "refus", "\\bden(?:y|ies|ied)\\b", "\\bRules\\b", "\\bgate[sd]?\\b", "permission",
    "consent", "\\bobserved\\b", "cannot (?:stop|undo|prevent)", "\\brisk",
    // Secrets.
    "secret", "password", "credential", "Keychain",
    // What leaves this Mac.
    "\\bsen(?:ds?|t|ding) (?!when|again|answer)", "leaves? this", "\\buploads?\\b", "over the network",
  ].join("|"),
  "i",
);

export const isSafety = (key: StringKey): boolean => mayNotShorten(key) || WORDS.test(STRINGS[key]);
