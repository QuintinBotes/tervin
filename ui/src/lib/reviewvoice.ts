/** What was observed of one review-voice process, then its own words. */

import type { VoiceOutput } from "./api";
import { t } from "./strings";

export function voiceEnding(out: VoiceOutput): string {
  const ended = out.problem
    ? `review-voice: ${out.problem}.`
    : out.stoppedAfterSecs !== null
      ? t("reviewvoice.reviewVoiceWasStoppedAfter", { stoppedAfterSecs: out.stoppedAfterSecs })
      : out.exit === null
        ? t("reviewvoice.reviewVoiceWasEndedBy")
        : out.exit === 0 ? "" : t("reviewvoice.reviewVoiceExited", { exit: out.exit });
  return [ended, out.stdout.trim(), out.stderr.trim()].filter(Boolean).join(" ");
}
