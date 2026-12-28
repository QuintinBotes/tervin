/**
 * What the first word at a pane's prompt is an alias for, offered under the line (#1008).
 *
 * The aliases are what the pane's own shell said at its prompt, in a mark it signed, and it says
 * them again when they change: not the list Tervin reads at launch from a shell of its own. Only
 * the zsh hook says them. A function is in the list with nothing it stands for, and so is an alias where
 * the key is the person's own: that is a name the shell answers for itself, and nothing to offer. Pressed, the shell itself puts the expansion in the word's place: its key
 * is sent and no text, because what an erase would take is the line editor's to say (`writeToPane`).
 */

export type Aliases = ReadonlyMap<string, string>;

export const NO_ALIASES: Aliases = new Map();

/** The key the zsh hook binds for it, `__tervin_expand`. */
export const EXPAND_KEY = "\x1b[7375~";

/** The aliases in an OSC 7373 payload, or null where it carries none. */
export function aliasesIn(data: string): Aliases | null {
  const said = /^aliases=([A-Za-z0-9+/=]*)(?:;|$)/.exec(data);
  if (!said) return null;
  try {
    const bytes = Uint8Array.from(atob(said[1]!), (c) => c.charCodeAt(0));
    const parts = new TextDecoder().decode(bytes).split("\0");
    const aliases = new Map<string, string>();
    for (let i = 0; i + 1 < parts.length; i += 2) aliases.set(parts[i]!, parts[i + 1]!);
    return aliases;
  } catch {
    return NO_ALIASES;
  }
}

/**
 * What typed text means otherwise than an alias's text: a control character is a key, `!` and a
 * leading `^` are the history's, and after a blank at the end the shell reads the next word as an
 * alias too, which it does not once the words are typed.
 */
const NOT_THE_SAME_TYPED = /[\x00-\x1f\x7f-\x9f!]|^\^|[\s\\]$|^$/;

/** What can stand beside a word without being part of it: `echo` is one in `echo>&1`. */
const NOT_PLAIN = /[\s;|&(){}`<>$"'\\=!#*?[\]~^]+/;

/**
 * The alias at the start of `line` and what it stands for, or null where there is none or where the
 * expanded line would not run as the typed one does. `ls='ls -G'` is one of those: the shell stops
 * at its own name, and would expand the typed `ls` once more. A name with one of the shell's own
 * characters in it cannot be looked for in the text, so it has none.
 */
export function aliasOffer(line: string, aliases: Aliases): { name: string; expansion: string } | null {
  const name = /^\s*(\S+)/.exec(line)?.[1];
  const expansion = name === undefined ? undefined : aliases.get(name);
  if (name === undefined || expansion === undefined || NOT_THE_SAME_TYPED.test(expansion)) return null;
  if (NOT_PLAIN.test(name)) return null;
  const seen = new Set<string>();
  const left = [expansion];
  while (left.length > 0) {
    for (const word of left.pop()!.split(NOT_PLAIN)) {
      if (word === name) return null;
      const next = aliases.get(word);
      if (next === undefined || seen.has(word)) continue;
      // The same blank at the end, one alias further on.
      if (/\s$/.test(next)) return null;
      seen.add(word);
      left.push(next);
    }
  }
  return { name, expansion };
}
