/** What was observed of one review-voice process, then its own words. */

import type { VoiceOutput } from "./api";

export function voiceEnding(out: VoiceOutput): string {
  const ended = out.problem
    ? `review-voice: ${out.problem}.`
    : out.stoppedAfterSecs !== null
      ? `review-voice was stopped after ${out.stoppedAfterSecs} s; whether it changed its store is not known.`
      : out.exit === null
        ? "review-voice was ended by a signal."
        : out.exit === 0 ? "" : `review-voice exited ${out.exit}.`;
  return [ended, out.stdout.trim(), out.stderr.trim()].filter(Boolean).join(" ");
}
