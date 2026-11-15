/**
 * What something is doing, as a glyph and a word together.
 *
 * The brief's rule is "never show state by colour alone", and the way to keep it is to
 * have one component that cannot draw a state any other way. The table below is every
 * state the screens draw; a surface that needs a new one adds a row here, with a word.
 *
 * Only `running` is live: it is the one glyph that turns and, in the dark theme, the one
 * that glows, and both are written under `data-[live]` so nothing idle can pick them up.
 * The attention colour is the two waiting states' and nobody else's.
 */

import {
  Check,
  CircleAlert,
  CircleDashed,
  CircleHelp,
  Eye,
  LoaderCircle,
  Pause,
  Square,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { t, type StringKey } from "@/lib/strings";

type Tone = "live" | "attention" | "good" | "bad" | "quiet";

interface Drawn {
  icon: LucideIcon;
  word: StringKey;
  tone: Tone;
}

const STATES = {
  running: { icon: LoaderCircle, word: "glyph.running", tone: "live" },
  waitingApproval: { icon: Pause, word: "glyph.waitingApproval", tone: "attention" },
  waitingAnswer: { icon: CircleHelp, word: "glyph.waitingAnswer", tone: "attention" },
  // An eye and not a check: Tervin saw it and could not have stopped it.
  observed: { icon: Eye, word: "glyph.observed", tone: "quiet" },
  finished: { icon: Check, word: "glyph.finished", tone: "good" },
  failed: { icon: X, word: "glyph.failed", tone: "bad" },
  stopped: { icon: Square, word: "glyph.stopped", tone: "quiet" },
  notReviewed: { icon: CircleDashed, word: "glyph.notReviewed", tone: "quiet" },
  accepted: { icon: Check, word: "glyph.accepted", tone: "good" },
  found: { icon: Check, word: "glyph.found", tone: "good" },
  notFound: { icon: X, word: "glyph.notFound", tone: "bad" },
  // Not `notFound`: Tervin could not look, which is a different sentence from "absent".
  couldNotCheck: { icon: CircleAlert, word: "glyph.couldNotCheck", tone: "quiet" },
} as const satisfies Record<string, Drawn>;

/** A named state, or a process's exit status, which carries its own number. */
export type GlyphState = keyof typeof STATES | { exit: number };

const TONES: Record<Tone, string> = {
  live: "text-primary data-[live]:animate-spin data-[live]:[filter:var(--live-filter)]",
  attention: "text-attention-text",
  good: "text-success",
  bad: "text-destructive",
  quiet: "text-muted-foreground",
};

export function StateGlyph({ state, className }: { state: GlyphState; className?: string }) {
  const exit = typeof state === "object" ? state.exit : null;
  const { icon: Icon, word, tone } =
    exit === null ? STATES[state as keyof typeof STATES] : exit === 0 ? STATES.finished : STATES.failed;

  return (
    <span
      data-slot="state-glyph"
      className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}
    >
      <Icon
        aria-hidden
        data-live={tone === "live" ? "" : undefined}
        className={cn("size-3.5 shrink-0", TONES[tone])}
      />
      {exit === null ? t(word) : t("glyph.exit", { code: exit })}
    </span>
  );
}
