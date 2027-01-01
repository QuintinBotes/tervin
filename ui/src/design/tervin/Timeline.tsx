/**
 * Every stored event on one track, and a playhead somebody can drag along it.
 *
 * **The playhead is a slider and says so.** `role="slider"` with the value attributes that
 * role requires is what this control is, and it is the one place in the interface outside
 * the criteria meter where the current-value attribute appears. `docs/INDICATION.md` §8
 * refuses a progress bar anywhere over work in flight, and
 * `no_component_outside_the_criteria_meter_renders_a_bar_element` enforces it by scanning
 * for exactly that attribute, so this file is named in that scan's exemption with the
 * argument: a playhead is *a position the reader set*, not a claim about how far anything
 * has got. Dragging it left does not undo work; it re-renders the graph as it was at that
 * moment. That is the opposite of the number §8 is about, which is Tervin guessing at
 * somebody else's remaining time. The exemption is for that one attribute and not for the
 * file: the progressbar role, and the two elements that are a bar without one, would still
 * fail here. They are not spelled out above for the reason the exemption exists at all,
 * which is that the scan reads a comment exactly as it reads a tag.
 *
 * **It moves by transform and by nothing else.** `lib/drag.ts` hands back an absolute
 * position rather than an accumulated delta, which is the whole reason that module exists:
 * a drag that added increments and clamped them drifted from the pointer by exactly the
 * travel spent against the stop. And a `left` in a percentage would relay the panel out on
 * every pointer move, which `design/motion.test.ts` refuses across the product.
 *
 * **Every mark on the track is inset by its own width at the ends.** A dot at `t` and the
 * playhead at `position` are both moved back by that same fraction of their own width, so a
 * mark at the start of the run has its left edge on the track's left edge, one at the end
 * has its right edge on the right, and one in the middle is centred on its moment, which is
 * the `translateX(-50%)` these elements used to declare in the stylesheet. Two things make
 * it the law rather than a special case at the ends. `useFleet` maps the first stored event
 * to 0 and the last to 1, so both extremes are the ordinary reading of this track; and
 * the track clips, because the playhead's carriage is as wide as the track and moves
 * by up to a track width, so anything drawn outside the track is now cut rather than merely
 * untidy. The cost is that a mark near an end is up to half its own width off the moment it
 * marks, and the widest mark on this track decides that number. A dot is `.dot`'s 6px and
 * **9px once the playhead has passed it** (the passed dot), both border
 * boxes under the sheet's global `box-sizing`, and at Live every dot is passed and the last
 * of them is at 1. So the worst case is **4.5px** on the last dot of a finished run, 3px on
 * an unpassed one and a single pixel on the 2px rule. What it buys is that no mark is drawn
 * half outside the box it belongs to, which is what the clip would otherwise cut.
 *
 * **A dot is the statement rather than the colour on one.** There is no word beside an
 * event on a 48px track, so each dot carries `role="img"` and a name that says its kind and
 * its time. `design/dots.test.ts` requires every dot in the product to declare which of the
 * two it is, and this is the rarer answer.
 *
 * **Live or Scrubbed is a word, not a colour.** The pill says which, because a reader
 * looking at a graph has to know whether they are seeing now or a moment they dragged to,
 * and that is the single most misreadable state in this panel.
 */

import { useRef } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { beginAxisDrag } from "../../lib/drag";
import { LivePill } from "./LivePill";
import { t } from "@/lib/strings";

/** What happened, which decides the dot's colour. */
export type TimelineEventKind = "start" | "handoff" | "approval" | "completion" | "failure";

export interface TimelineEvent {
  /** Where on the track, 0 at the left and 1 at the right. */
  t: number;
  kind: TimelineEventKind;
  /** When it happened, in the reader's own words: `2m 14s`. */
  at: string;
}

/** The three speeds the design offers. A number, so the caller can multiply by it. */
export type TimelineSpeed = 1 | 2 | 4;

export interface TimelineProps {
  events: TimelineEvent[];
  /** The playhead, 0 to 1. */
  position: number;
  onScrub: (position: number) => void;
  playing: boolean;
  onPlayPause: () => void;
  speed: TimelineSpeed;
  onSpeed: (speed: TimelineSpeed) => void;
  /** True while the playhead is following the present rather than sitting where it was put. */
  live: boolean;
  /**
   * Whether anything is actually arriving on the track, which the word "Live" does not say.
   *
   * The playhead can sit on the present of a run that ended, or of a fleet that never
   * started, and the pill would then pulse beside a track with nothing on it. The scrub
   * mode is `live` above; this is the fleet.
   */
  activity: boolean;
  onLive: () => void;
  /**
   * How far into how long, in mono at the right (spec 010 T044, the owner's default for T006):
   * `live, 12m 48s so far` on the present, `3m 12s of 12m 48s` scrubbed.
   */
  readout: string;
  /** The wall clock under the playhead, `14:22:07`: the readout's title and the slider's value. */
  stampTitle: string;
  /**
   * What the left edge cannot claim: a sentence where a Thread's first event in this window is
   * not its start, so the track does not begin where that run did. Absent, the left edge is a start.
   */
  gap?: string | null;
  /** The six labels under the track: `0m`, `2m`, … */
  ticks: string[];
  /**
   * What the right edge cannot claim (spec 010 T046): one sentence per Thread whose later
   * events were not loaded. Absent or empty, the end of the track is the end of what happened.
   */
  ends?: string[];
}

/**
 * How far one arrow key moves the playhead.
 *
 * A fiftieth of the run, so a ten-minute trace steps in twelve-second jumps: small enough
 * to land on an event and large enough to cross the track without fifty presses.
 */
const KEY_STEP = 0.02;

/** The kinds, in the order the design lists them, so a caller can label a legend. */
const KIND_WORDS: Record<TimelineEventKind, string> = {
  get start() { return t("fleet.started"); },
  get handoff() { return t("fleet.handoff"); },
  get approval() { return t("timeline.approvalRequested"); },
  get completion() { return t("timeline.completed"); },
  get failure() { return t("blockStatus.failed"); },
};

export function Timeline({
  events,
  position,
  onScrub,
  playing,
  onPlayPause,
  speed,
  onSpeed,
  live,
  activity,
  onLive,
  readout,
  stampTitle,
  gap = null,
  ticks,
  ends = [],
}: TimelineProps) {
  const track = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLDivElement>(null);

  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const percent = `${(position * 100).toFixed(2)}%`;

  return (
    <div data-slot="timeline-panel" className="tv flex flex-col gap-3">
      <div
        ref={track}
        data-slot="timeline"
        className="relative flex h-12 cursor-ew-resize items-center overflow-clip"
        onPointerDown={(event) => {
          const container = track.current;
          if (!container) return;
          // A press on the track jumps the playhead there and does not start a drag; the
          // drag starts on the playhead itself, one element down, which stops the event
          // before it reaches here.
          //
          // Two gestures rather than one because `lib/drag.ts` holds the offset between the
          // pointer and the *middle of the handle* for the length of a drag, so that
          // grabbing a divider near its edge does not re-centre it. That is right for a
          // handle somebody grabbed and wrong for one that has just been moved to meet
          // them: React has not re-rendered when the drag begins, so the offset would be
          // measured against where the playhead used to be and every later frame would
          // carry that jump as a constant error.
          const box = container.getBoundingClientRect();
          onScrub(clamp((event.clientX - box.left) / Math.max(box.width, 1)));
        }}
      >
        <div
          data-slot="timeline-track"
          className="absolute inset-x-0 h-[3px] rounded-sm bg-muted"
          aria-hidden="true"
        />
        {/* The played part of a run is a proportion the reader set, not a claim about how
            far anything has got, so it is the primary colour and nothing more. */}
        <div
          data-slot="timeline-elapsed"
          className="absolute left-0 h-[3px] rounded-sm bg-primary"
          aria-hidden="true"
          style={{ width: percent }}
        />
        {events.map((event, index) => (
          <span
            // The index is in the key because two events can share a moment: a handoff and
            // the start it caused are the same instant on a track this coarse.
            key={`${event.kind}-${event.t}-${index}`}
            data-slot="timeline-dot"
            data-kind={event.kind}
            data-passed={event.t <= position ? "" : undefined}
            className={cn(
              "absolute size-1.5 rounded-full border-2 border-background data-[passed]:size-[9px]",
              DOT_INK[event.kind],
            )}
            role="img"
            aria-label={t("timeline.at", { kind: KIND_WORDS[event.kind], at: event.at })}
            title={t("timeline.at", { kind: KIND_WORDS[event.kind], at: event.at })}
            style={{
              left: `${(event.t * 100).toFixed(2)}%`,
              transform: `translateX(-${(event.t * 100).toFixed(2)}%)`,
            }}
          />
        ))}
        {gap && (
          // The start's twin of the end mark below: a sentence, because nothing else on the
          // track says that its left edge is not where the run began.
          <span
            data-slot="timeline-gap"
            className="absolute left-0 h-3 w-1.5 rounded-sm bg-muted-foreground"
            role="img"
            aria-label={gap}
            title={gap}
          />
        )}
        {ends.length > 0 && (
          // The statement and not the colour on one: nothing else on the track says that its
          // end is not the end, so the mark carries the sentence itself.
          <span
            data-slot="timeline-end"
            className="absolute right-0 h-3 w-0.5 rounded-sm bg-muted-foreground"
            role="img"
            aria-label={ends.join("; ")}
            title={ends.join("\n")}
          />
        )}
        {/* The carriage spans the track so a percentage transform on it is a percentage of
            the run; the 2px rule inside is what a percentage would otherwise be measured
            against, and it is two pixels wide. */}
        <div
          data-slot="timeline-head"
          className="pointer-events-none absolute inset-x-0 top-1 bottom-4"
          style={{ transform: `translateX(${percent})` }}
        >
          <div
            ref={grip}
            data-slot="timeline-playhead"
            className="pointer-events-auto absolute top-0 bottom-0 left-0 w-0.5 rounded-sm bg-foreground"
            // The same percentage the carriage carries, negated, which is a percentage of
            // the playhead's own 2px: none of its width at the start of the run, half of it
            // in the middle, all of it at the end. See the law above the component.
            style={{ transform: `translateX(-${percent})` }}
            role="slider"
            aria-label={t("timeline.playhead")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(position * 100)}
            aria-valuetext={stampTitle}
            tabIndex={0}
            onPointerDown={(event) => {
              const container = track.current;
              const handle = grip.current;
              if (!container || !handle) return;
              // Not the track's jump as well: a press that starts a drag has already put
              // the playhead where the reader wants it.
              event.stopPropagation();
              beginAxisDrag({
                event: event.nativeEvent,
                handle,
                container,
                axis: "x",
                onMove: (at, extent) => onScrub(clamp(at / extent)),
              });
            }}
            onKeyDown={(event) => {
              const delta =
                event.key === "ArrowRight" ? KEY_STEP : event.key === "ArrowLeft" ? -KEY_STEP : 0;
              if (delta === 0) return;
              event.preventDefault();
              onScrub(clamp(position + delta));
            }}
          >
            {/* The handle takes the same inset as the rule it sits on, because it is 9px
                wide and would otherwise be the thing the clip cut at the ends. */}
            <span
              data-slot="timeline-grip"
              className="absolute -top-1 left-1/2 size-[9px] rounded-sm bg-foreground"
              aria-hidden="true"
              style={{ transform: `translateX(-${percent})` }}
            />
          </div>
        </div>
        <div
          data-slot="timeline-ticks"
          className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-between text-xs text-muted-foreground"
          aria-hidden="true"
        >
          {ticks.map((tick) => (
            <span key={tick}>{tick}</span>
          ))}
        </div>
      </div>
      <div className="flex min-w-0 items-center gap-3">
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onPlayPause}
          aria-label={playing ? t("timeline.pause") : t("timeline.play")}
          title={playing ? t("timeline.pause") : t("timeline.play")}
        >
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => onSpeed(speed === 1 ? 2 : speed === 2 ? 4 : 1)}
          aria-label={t("timeline.playbackSpeedTimesPressTo", { speed })}
          title={t("timeline.playbackSpeed")}
        >
          {`${speed}x`}
        </Button>
        <span
          data-slot="timeline-stamp"
          className="ml-auto font-mono text-xs tabular-nums text-muted-foreground"
          title={stampTitle || undefined}
        >
          {readout}
        </span>
        {/* The word, always. A reader who cannot tell whether the graph beside this is now
            or a moment they dragged to is reading the wrong picture with no way to know.
            The pulse is the fleet's and not the mode's: "Live" over an empty track is a
            true word with nothing behind it to animate. */}
        <Button
          variant="ghost"
          size="xs"
          data-slot="timeline-live"
          className="flex-none"
          onClick={onLive}
        >
          <LivePill label={live ? t("timeline.live") : t("timeline.scrubbed")} active={live && activity} muted={!live} />
        </Button>
      </div>
    </div>
  );
}

/**
 * The ink of a dot per kind, from the theme and never the attention colour. The dot is the
 * colour on a statement: each carries `role="img"` and a name that says its kind and time.
 */
const DOT_INK: Record<TimelineEventKind, string> = {
  start: "bg-primary",
  handoff: "bg-muted-foreground",
  approval: "bg-foreground",
  completion: "bg-success",
  failure: "bg-destructive",
};
