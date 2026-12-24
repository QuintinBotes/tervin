/**
 * What something is doing, as a glyph and a word together.
 *
 * The brief's rule is "never show state by colour alone", and the way to keep it is to
 * have one component that cannot draw a state any other way. The table below is every
 * state the screens draw; a surface that needs a new one adds a row here, with a word.
 *
 * Only `running` and `merging` are live: they are the glyphs that turn and, in the dark
 * theme, the ones that glow, and both are written under `data-[live]` so nothing idle can pick them up.
 * The attention colour is the two waiting states' and nobody else's.
 */

import {
  Ban,
  Check,
  CircleAlert,
  CircleDashed,
  CircleHelp,
  Eye,
  Hourglass,
  LoaderCircle,
  Pause,
  Square,
  Unplug,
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
  // The merge queue: approved and waiting its turn, and the one Tervin is merging now.
  queued: { icon: Hourglass, word: "glyph.queued", tone: "quiet" },
  merging: { icon: LoaderCircle, word: "glyph.merging", tone: "live" },
  finished: { icon: Check, word: "glyph.finished", tone: "good" },
  failed: { icon: X, word: "glyph.failed", tone: "bad" },
  stopped: { icon: Square, word: "glyph.stopped", tone: "quiet" },
  done: { icon: Check, word: "glyph.done", tone: "quiet" },
  cancelled: { icon: Ban, word: "glyph.cancelled", tone: "quiet" },
  notReviewed: { icon: CircleDashed, word: "glyph.notReviewed", tone: "quiet" },
  accepted: { icon: Check, word: "glyph.accepted", tone: "good" },
  found: { icon: Check, word: "glyph.found", tone: "good" },
  notFound: { icon: X, word: "glyph.notFound", tone: "bad" },
  // Not `notFound`: Tervin could not look, which is a different sentence from "absent".
  couldNotCheck: { icon: CircleAlert, word: "glyph.couldNotCheck", tone: "quiet" },
  // Who holds the panes (Diagnostics). `lost` is not an exit: the window cannot reach the
  // daemon and does not know whether the processes are running.
  connected: { icon: Check, word: "glyph.connected", tone: "good" },
  ownedHere: { icon: Square, word: "glyph.ownedHere", tone: "quiet" },
  lost: { icon: Unplug, word: "glyph.lost", tone: "bad" },
  // The daemon did not answer a pane list just now: Diagnostics' own question failed.
  unreachable: { icon: Unplug, word: "glyph.unreachable", tone: "bad" },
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

/**
 * A waiting state's glyph alone, for a row whose own words already say what it waits for
 * (the palette's "Answer claude-1: approve …"). Never the only statement of the state.
 */
export function WaitingGlyph({ state }: { state: "waitingApproval" | "waitingAnswer" }) {
  const Icon = STATES[state].icon;
  return <Icon aria-hidden className={cn("size-4 shrink-0", TONES.attention)} />;
}

/**
 * A waiting state as the solid badge the Board and Agents draw (`design/screens/Board.html`).
 *
 * The attention colour behind the same glyph and word `StateGlyph` draws, so the word is
 * still the statement. A button where a press goes somewhere; a span where it does not.
 */
export function AttentionBadge({
  state,
  onPress,
  label,
}: {
  state: "waitingApproval" | "waitingAnswer";
  onPress?: () => void;
  /** The accessible name where the badge is a button and says more than its word. */
  label?: string;
}) {
  const { icon: Icon, word } = STATES[state];
  const className =
    "inline-flex h-[22px] items-center gap-1.5 rounded-full bg-attention px-2 text-xs font-semibold whitespace-nowrap text-attention-foreground";
  const inner = (
    <>
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {t(word)}
    </>
  );
  return onPress ? (
    <button type="button" data-slot="attention-badge" aria-label={label} onClick={onPress} className={className}>
      {inner}
    </button>
  ) : (
    <span data-slot="attention-badge" className={className}>
      {inner}
    </span>
  );
}
