/**
 * The characters the Unicode picker offers, and the search over them.
 *
 * A curated table rather than the Unicode Character Database, and the curation is the
 * feature. The UCD names ~155,000 characters; a list that long needs the system
 * character viewer, which macOS already ships on ⌃⌘Space. What a terminal user reaches
 * for by *name* is a few hundred characters — an arrow for a commit message, a box
 * corner for a diagram, a degree sign, an em dash — and a table that size can be read,
 * reviewed and held to the same rules as the rest of the interface.
 *
 * Three rules shape what is in it:
 *
 * - **Every character is visible.** No zero-width anything, no bare combining marks, no
 *   invisible spaces: the row shows the character it inserts, and a character the row
 *   cannot show is a character this picker does not offer — the same rule
 *   `parseSendText` applies to a binding's bytes.
 * - **No emoji.** `docs/DESIGN.md` lists emoji among the instant rejects for the
 *   interface, and rows in an overlay are the interface. Everything here is below
 *   U+1F000 and text-presentation, the same line `design/emoji.test.ts` draws.
 * - **Codepoints, not literals.** The characters exist only at runtime, via
 *   `String.fromCodePoint`. Written as literals they would each demand a coverage
 *   decision in `design/glyphs.test.ts`'s inventory — a list built for the chrome's own
 *   dozen glyphs, not for three hundred — and the honest coverage answer is the same
 *   for all of them anyway: the rows render in `.mono`, the user's terminal face, which
 *   is the face the character will land in when inserted.
 *
 * Names are lowercase and follow the Unicode name where it is what a person would type
 * ("em dash", "rightwards arrow"), with search keywords beside the ones whose official
 * name nobody knows: U+2318 is "place of interest sign", and the keyword "command" is
 * how anyone will actually find it.
 */

/** One row: the codepoint, the searchable name, and extra search words. */
export interface UnicodeEntry {
  codepoint: number;
  name: string;
  /** Words people search that the name does not contain. Never shown, only matched. */
  keywords?: string;
}

export interface UnicodeGroup {
  label: string;
  entries: UnicodeEntry[];
}

/** Shorthand: the table below is long and every character of ceremony repeats 300 times. */
function e(codepoint: number, name: string, keywords?: string): UnicodeEntry {
  return keywords ? { codepoint, name, keywords } : { codepoint, name };
}

export const UNICODE_GROUPS: UnicodeGroup[] = [
  {
    label: "Arrows",
    entries: [
      e(0x2190, "leftwards arrow", "left"),
      e(0x2191, "upwards arrow", "up"),
      e(0x2192, "rightwards arrow", "right"),
      e(0x2193, "downwards arrow", "down"),
      e(0x2194, "left right arrow", "horizontal both"),
      e(0x2195, "up down arrow", "vertical both"),
      e(0x2196, "north west arrow", "diagonal"),
      e(0x2197, "north east arrow", "diagonal"),
      e(0x2198, "south east arrow", "diagonal"),
      e(0x2199, "south west arrow", "diagonal"),
      e(0x21a9, "leftwards arrow with hook", "return undo"),
      e(0x21aa, "rightwards arrow with hook", "redo"),
      e(0x21b5, "downwards arrow with corner leftwards", "carriage return newline"),
      e(0x21c4, "rightwards arrow over leftwards arrow", "swap exchange"),
      e(0x21d0, "leftwards double arrow", "implies"),
      e(0x21d1, "upwards double arrow"),
      e(0x21d2, "rightwards double arrow", "implies"),
      e(0x21d3, "downwards double arrow"),
      e(0x21d4, "left right double arrow", "iff equivalent"),
      e(0x21e7, "upwards white arrow", "shift"),
      e(0x27f5, "long leftwards arrow"),
      e(0x27f6, "long rightwards arrow"),
      e(0x27f7, "long left right arrow"),
      e(0x21a6, "rightwards arrow from bar", "maps to mapsto"),
    ],
  },
  {
    label: "Typography",
    entries: [
      e(0x2013, "en dash", "range"),
      e(0x2014, "em dash", "dash"),
      e(0x2018, "left single quotation mark", "quote curly"),
      e(0x2019, "right single quotation mark", "quote curly apostrophe"),
      e(0x201c, "left double quotation mark", "quote curly"),
      e(0x201d, "right double quotation mark", "quote curly"),
      e(0x201e, "double low quotation mark", "german quote"),
      e(0x2026, "horizontal ellipsis", "dots"),
      e(0x00b7, "middle dot", "interpunct separator"),
      e(0x2022, "bullet", "list point"),
      e(0x2023, "triangular bullet"),
      e(0x2039, "single left angle quotation mark", "guillemet"),
      e(0x203a, "single right angle quotation mark", "guillemet"),
      e(0x00ab, "left double angle quotation mark", "guillemet"),
      e(0x00bb, "right double angle quotation mark", "guillemet"),
      e(0x00a1, "inverted exclamation mark", "spanish"),
      e(0x00bf, "inverted question mark", "spanish"),
      e(0x00a7, "section sign", "paragraph legal"),
      e(0x00b6, "pilcrow sign", "paragraph"),
      e(0x2020, "dagger", "footnote"),
      e(0x2021, "double dagger", "footnote"),
      e(0x2032, "prime", "minutes feet"),
      e(0x2033, "double prime", "seconds inches"),
      e(0x2030, "per mille sign", "permille thousand"),
      e(0x2116, "numero sign", "number no"),
    ],
  },
  {
    label: "Mathematics",
    entries: [
      e(0x00b1, "plus minus sign", "plusminus"),
      e(0x00d7, "multiplication sign", "times cross"),
      e(0x00f7, "division sign", "divide obelus"),
      e(0x2212, "minus sign", "subtraction"),
      e(0x2260, "not equal to", "inequality"),
      e(0x2248, "almost equal to", "approximately tilde"),
      e(0x2261, "identical to", "equivalent congruent"),
      e(0x2264, "less than or equal to", "lte"),
      e(0x2265, "greater than or equal to", "gte"),
      e(0x00ac, "not sign", "negation logic"),
      e(0x221e, "infinity"),
      e(0x2211, "n-ary summation", "sum sigma"),
      e(0x220f, "n-ary product", "product pi"),
      e(0x221a, "square root", "radical sqrt"),
      e(0x222b, "integral"),
      e(0x2202, "partial differential", "derivative"),
      e(0x2206, "increment", "delta difference"),
      e(0x2207, "nabla", "gradient del"),
      e(0x2208, "element of", "in set member"),
      e(0x2209, "not an element of", "set"),
      e(0x2205, "empty set", "null"),
      e(0x2229, "intersection", "set"),
      e(0x222a, "union", "set"),
      e(0x2282, "subset of", "set"),
      e(0x2283, "superset of", "set"),
      e(0x2295, "circled plus", "xor direct sum"),
      e(0x2297, "circled times", "tensor"),
      e(0x2234, "therefore"),
      e(0x221d, "proportional to"),
      e(0x2200, "for all", "universal quantifier"),
      e(0x2203, "there exists", "existential quantifier"),
      e(0x00b5, "micro sign", "mu micrometer"),
      e(0x2300, "diameter sign"),
      e(0x00b0, "degree sign", "temperature angle"),
    ],
  },
  {
    label: "Currency",
    entries: [
      e(0x20ac, "euro sign"),
      e(0x00a3, "pound sign", "sterling gbp"),
      e(0x00a5, "yen sign", "yuan jpy"),
      e(0x00a2, "cent sign"),
      e(0x20b9, "indian rupee sign", "inr"),
      e(0x20bd, "ruble sign", "rouble rub"),
      e(0x20a9, "won sign", "krw"),
      e(0x20aa, "new shekel sign", "ils"),
      e(0x20ab, "dong sign", "vnd"),
      e(0x20b4, "hryvnia sign", "uah"),
      e(0x00a4, "generic currency sign"),
      e(0x20bf, "bitcoin sign", "btc crypto"),
    ],
  },
  {
    label: "Letters",
    entries: [
      e(0x00e0, "latin small letter a with grave", "accent"),
      e(0x00e1, "latin small letter a with acute", "accent"),
      e(0x00e2, "latin small letter a with circumflex", "accent"),
      e(0x00e3, "latin small letter a with tilde"),
      e(0x00e4, "latin small letter a with diaeresis", "umlaut"),
      e(0x00e5, "latin small letter a with ring above", "angstrom"),
      e(0x00e6, "latin small letter ae", "ash ligature"),
      e(0x00e7, "latin small letter c with cedilla", "french"),
      e(0x00e8, "latin small letter e with grave", "accent"),
      e(0x00e9, "latin small letter e with acute", "accent cafe"),
      e(0x00ea, "latin small letter e with circumflex", "accent"),
      e(0x00eb, "latin small letter e with diaeresis", "umlaut"),
      e(0x00ed, "latin small letter i with acute", "accent"),
      e(0x00ee, "latin small letter i with circumflex", "accent"),
      e(0x00ef, "latin small letter i with diaeresis", "umlaut"),
      e(0x00f1, "latin small letter n with tilde", "spanish enye"),
      e(0x00f3, "latin small letter o with acute", "accent"),
      e(0x00f4, "latin small letter o with circumflex", "accent"),
      e(0x00f6, "latin small letter o with diaeresis", "umlaut"),
      e(0x00f5, "latin small letter o with tilde"),
      e(0x00f8, "latin small letter o with stroke", "danish norwegian slashed"),
      e(0x0153, "latin small ligature oe", "french"),
      e(0x00df, "latin small letter sharp s", "german eszett"),
      e(0x00fa, "latin small letter u with acute", "accent"),
      e(0x00fb, "latin small letter u with circumflex", "accent"),
      e(0x00fc, "latin small letter u with diaeresis", "umlaut"),
      e(0x00c4, "latin capital letter a with diaeresis", "umlaut"),
      e(0x00c5, "latin capital letter a with ring above", "angstrom"),
      e(0x00c6, "latin capital letter ae", "ash"),
      e(0x00c9, "latin capital letter e with acute", "accent"),
      e(0x00d1, "latin capital letter n with tilde", "spanish"),
      e(0x00d6, "latin capital letter o with diaeresis", "umlaut"),
      e(0x00d8, "latin capital letter o with stroke", "danish norwegian"),
      e(0x00dc, "latin capital letter u with diaeresis", "umlaut"),
    ],
  },
  {
    label: "Greek",
    entries: [
      e(0x03b1, "greek small letter alpha"),
      e(0x03b2, "greek small letter beta"),
      e(0x03b3, "greek small letter gamma"),
      e(0x03b4, "greek small letter delta"),
      e(0x03b5, "greek small letter epsilon"),
      e(0x03b6, "greek small letter zeta"),
      e(0x03b7, "greek small letter eta"),
      e(0x03b8, "greek small letter theta"),
      e(0x03b9, "greek small letter iota"),
      e(0x03ba, "greek small letter kappa"),
      e(0x03bb, "greek small letter lambda"),
      e(0x03bc, "greek small letter mu"),
      e(0x03bd, "greek small letter nu"),
      e(0x03be, "greek small letter xi"),
      e(0x03c0, "greek small letter pi"),
      e(0x03c1, "greek small letter rho"),
      e(0x03c3, "greek small letter sigma"),
      e(0x03c4, "greek small letter tau"),
      e(0x03c5, "greek small letter upsilon"),
      e(0x03c6, "greek small letter phi"),
      e(0x03c7, "greek small letter chi"),
      e(0x03c8, "greek small letter psi"),
      e(0x03c9, "greek small letter omega"),
      e(0x0393, "greek capital letter gamma"),
      e(0x0394, "greek capital letter delta"),
      e(0x0398, "greek capital letter theta"),
      e(0x039b, "greek capital letter lambda"),
      e(0x039e, "greek capital letter xi"),
      e(0x03a0, "greek capital letter pi"),
      e(0x03a3, "greek capital letter sigma"),
      e(0x03a6, "greek capital letter phi"),
      e(0x03a8, "greek capital letter psi"),
      e(0x03a9, "greek capital letter omega", "ohm"),
    ],
  },
  {
    label: "Box drawing",
    entries: [
      e(0x2500, "box drawings light horizontal", "line"),
      e(0x2502, "box drawings light vertical", "line"),
      e(0x250c, "box drawings light down and right", "corner top left"),
      e(0x2510, "box drawings light down and left", "corner top right"),
      e(0x2514, "box drawings light up and right", "corner bottom left"),
      e(0x2518, "box drawings light up and left", "corner bottom right"),
      e(0x251c, "box drawings light vertical and right", "tee branch"),
      e(0x2524, "box drawings light vertical and left", "tee"),
      e(0x252c, "box drawings light down and horizontal", "tee"),
      e(0x2534, "box drawings light up and horizontal", "tee"),
      e(0x253c, "box drawings light vertical and horizontal", "cross"),
      e(0x2550, "box drawings double horizontal", "line"),
      e(0x2551, "box drawings double vertical", "line"),
      e(0x2554, "box drawings double down and right", "corner"),
      e(0x2557, "box drawings double down and left", "corner"),
      e(0x255a, "box drawings double up and right", "corner"),
      e(0x255d, "box drawings double up and left", "corner"),
      e(0x2560, "box drawings double vertical and right", "tee"),
      e(0x2563, "box drawings double vertical and left", "tee"),
      e(0x2566, "box drawings double down and horizontal", "tee"),
      e(0x2569, "box drawings double up and horizontal", "tee"),
      e(0x256c, "box drawings double vertical and horizontal", "cross"),
      e(0x256d, "box drawings light arc down and right", "rounded corner"),
      e(0x256e, "box drawings light arc down and left", "rounded corner"),
      e(0x256f, "box drawings light arc up and left", "rounded corner"),
      e(0x2570, "box drawings light arc up and right", "rounded corner"),
      e(0x2580, "upper half block"),
      e(0x2584, "lower half block"),
      e(0x2588, "full block", "solid"),
      e(0x258c, "left half block"),
      e(0x2590, "right half block"),
      e(0x2591, "light shade"),
      e(0x2592, "medium shade"),
      e(0x2593, "dark shade"),
    ],
  },
  {
    label: "Shapes",
    entries: [
      e(0x25a0, "black square", "filled"),
      e(0x25a1, "white square", "hollow"),
      e(0x25aa, "black small square"),
      e(0x25ab, "white small square"),
      e(0x25b2, "black up-pointing triangle", "filled"),
      e(0x25b3, "white up-pointing triangle"),
      e(0x25b6, "black right-pointing triangle", "play"),
      e(0x25b7, "white right-pointing triangle"),
      e(0x25bc, "black down-pointing triangle"),
      e(0x25bd, "white down-pointing triangle"),
      e(0x25c0, "black left-pointing triangle"),
      e(0x25c1, "white left-pointing triangle"),
      e(0x25cf, "black circle", "filled dot"),
      e(0x25cb, "white circle", "hollow"),
      e(0x25c6, "black diamond", "filled"),
      e(0x25c7, "white diamond"),
      e(0x2605, "black star", "filled favourite"),
      e(0x2606, "white star", "hollow"),
      e(0x2660, "black spade suit", "cards"),
      e(0x2663, "black club suit", "cards"),
      e(0x2665, "black heart suit", "cards love"),
      e(0x2666, "black diamond suit", "cards"),
    ],
  },
  {
    label: "Marks and keys",
    entries: [
      e(0x2713, "check mark", "tick yes done"),
      e(0x2714, "heavy check mark", "tick bold"),
      e(0x2717, "ballot x", "cross no fail"),
      e(0x2718, "heavy ballot x", "cross bold"),
      e(0x2610, "ballot box", "checkbox empty todo"),
      e(0x2611, "ballot box with check", "checkbox done"),
      e(0x2612, "ballot box with x", "checkbox rejected"),
      e(0x26a0, "warning sign", "caution alert"),
      e(0x2318, "place of interest sign", "command cmd mac key"),
      e(0x2325, "option key", "alt mac"),
      e(0x2303, "up arrowhead", "control ctrl mac key"),
      e(0x21ea, "upwards white arrow from bar", "caps lock mac key"),
      e(0x238b, "broken circle with northwest arrow", "escape esc key"),
      e(0x232b, "erase to the left", "backspace delete key"),
      e(0x2326, "erase to the right", "forward delete key"),
      e(0x21e5, "rightwards arrow to bar", "tab key"),
      e(0x23ce, "return symbol", "enter key"),
      e(0x23cf, "eject symbol", "mac key"),
      e(0x00a9, "copyright sign"),
      e(0x00ae, "registered sign", "trademark"),
      e(0x2122, "trade mark sign", "tm"),
    ],
  },
  {
    label: "Numbers",
    entries: [
      e(0x00b9, "superscript one"),
      e(0x00b2, "superscript two", "squared"),
      e(0x00b3, "superscript three", "cubed"),
      e(0x2074, "superscript four"),
      e(0x207f, "superscript latin small letter n", "nth power"),
      e(0x2080, "subscript zero"),
      e(0x2081, "subscript one"),
      e(0x2082, "subscript two", "co2 h2o"),
      e(0x2083, "subscript three"),
      e(0x2084, "subscript four"),
      e(0x00bd, "vulgar fraction one half"),
      e(0x2153, "vulgar fraction one third"),
      e(0x2154, "vulgar fraction two thirds"),
      e(0x00bc, "vulgar fraction one quarter"),
      e(0x00be, "vulgar fraction three quarters"),
      e(0x215b, "vulgar fraction one eighth"),
      e(0x215c, "vulgar fraction three eighths"),
      e(0x215d, "vulgar fraction five eighths"),
      e(0x215e, "vulgar fraction seven eighths"),
    ],
  },
];

/**
 * The most entries the table may hold.
 *
 * 400, because the picker draws every row on an empty query: at the ~28px block-row
 * height that is a list a scrollbar can still traverse in one screen-height of travel,
 * and a curation that has grown past it has stopped being a curation — at that point
 * the system character viewer (⌃⌘Space, every character there is) is the better tool
 * and this table should shrink rather than compete with it. `unicode-table.test.ts`
 * holds the line.
 */
export const UNICODE_TABLE_BUDGET = 400;

/** Every entry in one list, group order preserved, for the picker and the search. */
export const UNICODE_ENTRIES: (UnicodeEntry & { group: string })[] = UNICODE_GROUPS.flatMap(
  (group) => group.entries.map((entry) => ({ ...entry, group: group.label })),
);

/** The character an entry inserts. Built at runtime; the table stores codepoints. */
export function characterOf(entry: UnicodeEntry): string {
  return String.fromCodePoint(entry.codepoint);
}

/** `U+2192`, the spelling every character reference uses. */
export function codepointLabel(entry: UnicodeEntry): string {
  return `U+${entry.codepoint.toString(16).toUpperCase().padStart(4, "0")}`;
}

/** Subsequence match, the palette's own last tier. */
function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (const ch of haystack) {
    if (ch === needle[i]) i++;
    if (i === needle.length) return true;
  }
  return needle.length === 0;
}

/**
 * Rank the table against a query, in the palette's tiers: name prefix beats name
 * substring, beats a hit anywhere (keywords, group), beats a subsequence of the name.
 * Two extra front doors before the tiers, because they are exact identities rather
 * than text matches: typing or pasting the character itself finds its row, and so does
 * its codepoint written as hex (`2192` or `u+2192`).
 *
 * An empty query is not ranked: the whole table in group order is the browsing view.
 */
export function searchUnicode(query: string): (UnicodeEntry & { group: string })[] {
  const q = query.trim().toLowerCase();
  if (!q) return UNICODE_ENTRIES;

  const asHex = /^(?:u\+?)?([0-9a-f]{2,6})$/.exec(q)?.[1];
  const literal = [...query.trim()].length === 1 ? query.trim().codePointAt(0) : undefined;

  const scored: { entry: (typeof UNICODE_ENTRIES)[number]; score: number }[] = [];
  for (const entry of UNICODE_ENTRIES) {
    const name = entry.name;
    const haystack = `${name} ${entry.keywords ?? ""} ${entry.group.toLowerCase()}`;

    let score = -1;
    if (entry.codepoint === literal) score = 2000;
    else if (asHex && entry.codepoint === parseInt(asHex, 16)) score = 2000;
    else if (name.startsWith(q)) score = 1000;
    else if (name.includes(q)) score = 700;
    else if (haystack.includes(q)) score = 400;
    else if (isSubsequence(q, name)) score = 200;

    // Shorter names win ties, exactly as shorter labels do in the palette.
    if (score > 0) scored.push({ entry, score: score - Math.min(name.length, 99) / 100 });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.entry);
}
