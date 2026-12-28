/** The words of a copy (#1012) as one line that the shell of a new pane reads back as those words. */

import { shellQuote } from "./filedrop";

/**
 * Null where that depends on the shell. fish, nushell and PowerShell each read a quote or a
 * backslash inside single quotes in a way of their own.
 */
export function copyLine(argv: string[], shell: string | null | undefined): string | null {
  if (shell && ["zsh", "bash", "sh"].includes(shell)) return argv.map(shellQuote).join(" ");
  if (argv.some((word) => /['\\]/.test(word))) return null;
  // The two paths come last, and PowerShell reads a bare comma or `@` as its own.
  return argv.map((word, at) => (at < argv.length - 2 ? word : `'${word}'`)).join(" ");
}
