/**
 * OSC 133 byte streams built by hand, for the tests that need a shape the recorded zsh
 * session (`zsh-session.bin`) does not have: a command with no `D`, two prompts with nothing
 * between them, a `C` with no prompt, a bare shell with no marks at all. The recorded session
 * stays the reference for what a real shell sends; these are the same marks in the same order
 * `crates/shell-integration/assets/tervin.zsh` writes them.
 */

export const OSC = (body: string) => `\x1b]133;${body}\x07`;

/** A one-line prompt: `A`, the prompt text, `B` where typing begins. */
export const prompt = (text = "% ") => `${OSC("A")}${text}${OSC("B")}`;

/** A two-line prompt, as the recorded session's: the first line, then `% `. */
export const twoLinePrompt = (first = "dev ~/code/shop-api") => `${OSC("A")}${first}\r\n% ${OSC("B")}`;

/** The command echoed, `C`, its output, and `D` with its exit status (or no `D` at all). */
export function command(cmd: string, out: string[], exit: number | null = 0): string {
  const body = out.map((l) => `${l}\r\n`).join("");
  return `${cmd}\r\n${OSC("C")}${body}${exit === null ? "" : OSC(`D;${exit}`)}`;
}

/** `n` numbered lines, the shape `seq n` prints. */
export const numbered = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));

/** A session of commands, each behind a one-line prompt, ending on a fresh prompt. */
export function session(commands: { cmd: string; out: string[]; exit?: number | null }[]): string {
  return commands.map((c) => prompt() + command(c.cmd, c.out, c.exit ?? 0)).join("") + prompt();
}

/** Styled output, one line each: the shapes `outputparse.dom.test.ts` compares against a grid. */
export const STYLED = {
  sixteen: "\x1b[31mred\x1b[0m \x1b[1;32mbold green\x1b[0m",
  palette256: "\x1b[38;5;208morange\x1b[0m",
  truecolor: "\x1b[38;2;10;200;90mtruecolor\x1b[0m",
  inverse: "\x1b[7minverse\x1b[0m",
  progress: "progress 1/5\rprogress 5/5",
  wide: "\u6f22\u5b57\u30c6\u30b9\u30c8 wide \u5b57",
  long: "x".repeat(300),
} as const;

/** Bytes that are not UTF-8: xterm 6.0.0 drops them, in a grid and in a card alike. */
export const INVALID_UTF8 = new Uint8Array([0x62, 0x61, 0x64, 0x20, 0xff, 0xfe, 0x20, 0x65, 0x6e, 0x64]);
