/**
 * What the host does for a test's own shell output: name every OSC 133 mark in it as signed.
 *
 * A pane acts on a mark only if the host said the pane's shell signed it (#161), so a test
 * that plays a shell's bytes has to say so as the host would. A test of a mark no shell
 * signed hands the pane the bytes alone.
 */

import type { OnOutput } from "./lib/api";

/** Every OSC 133 payload in `text`, and a list of aliases whole, as `PtyChunk::signed_marks` lists them. */
export function signedMarksIn(text: string): string[] {
  return [...text.matchAll(/\x1b\](?:133;|(?=7373;aliases=))([^\x07\x1b]*)(?:\x07|\x1b\\)/g)].map((m) => m[1]!);
}

/** `onOutput`, for bytes every mark of which the pane's own shell signed. */
export function fromItsShell(onOutput: OnOutput): (bytes: Uint8Array) => void {
  return (bytes) => onOutput(bytes, signedMarksIn(new TextDecoder().decode(bytes)));
}
