/** The words of a copy (#1012) as one line that the shell of a new pane reads back as those words. */

import { shellQuote } from "./filedrop";

/**
 * Null where that depends on the shell. fish, nushell and PowerShell each read a quote or a
 * backslash inside single quotes in a way of their own, and only the shells
 * named below are known to read `&&` as this needs.
 *
 * `make` is a folder that has to be new: `mkdir` by its path, so that no alias adds a `-p`, and
 * `scp` only where it made one. `then` comes after a copy that worked.
 */
export function copyLine(
  argv: string[],
  shell: string | null | undefined,
  make: string | null = null,
  then: string[] = [],
): string | null {
  if (make !== null) {
    if (!shell || !["zsh", "bash", "sh", "fish"].includes(shell)) return null;
    const parts = [["/bin/mkdir", make], argv, then].filter((words) => words.length > 0).map((words) => copyLine(words, shell));
    return parts.includes(null) ? null : parts.join(" && ");
  }
  if (shell && ["zsh", "bash", "sh"].includes(shell)) return argv.map(shellQuote).join(" ");
  if (argv.some((word) => /['\\]/.test(word))) return null;
  // The two paths come last, and PowerShell reads a bare comma or `@` as its own.
  return argv.map((word, at) => (at < argv.length - 2 ? word : `'${word}'`)).join(" ");
}
