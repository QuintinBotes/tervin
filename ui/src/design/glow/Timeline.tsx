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
 * `.glow-timeline` clips, because the playhead's carriage is as wide as the track and moves
 * by up to a track width, so anything drawn outside the track is now cut rather than merely
 * untidy. The cost is that a mark near an end is up to half its own width off the moment it
 * marks, and the widest mark on this track decides that number. A dot is `.dot`'s 6px and
 * **9px once the playhead has passed it** (`.glow-timeline-dot.is-passed`), both border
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
import { beginAxisDrag } from "../../lib/drag";
import { IconPause, IconPlay } from "./icons";
import { Button } from "./Button";
import { Pill } from "./Pill";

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
  /** The moment under the playhead, in mono at the right: `14:22:07`. */
  stamp: string;
  /** The six labels under the track: `0m`, `2m`, … */
  ticks: string[];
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
  start: "started",
  handoff: "handoff",
  approval: "approval requested",
  completion: "completed",
  failure: "failed",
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
  stamp,
  ticks,
}: TimelineProps) {
  const track = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLDivElement>(null);

  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const percent = `${(position * 100).toFixed(2)}%`;

  return (
    <div className="glow-timeline-panel">
      <div
        ref={track}
        className="glow-timeline"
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
        <div className="glow-timeline-track" aria-hidden="true" />
        {/* `.glow-bar-fill` is the criteria meter's class and is worn deliberately: it is
            the one selector `design/live.ts` allows to carry the gradient at rest, on the
            argument that a proportion drawn in the accent run is what the element *is*. The
            played part of a run is a proportion in exactly that sense. */}
        <div
          className="glow-bar-fill glow-timeline-elapsed"
          aria-hidden="true"
          style={{ width: percent }}
        />
        {events.map((event, index) => (
          <span
            // The index is in the key because two events can share a moment: a handoff and
            // the start it caused are the same instant on a track this coarse.
            key={`${event.kind}-${event.t}-${index}`}
            className={`dot glow-timeline-dot is-${event.kind}${
              event.t <= position ? " is-passed" : ""
            }`}
            role="img"
            aria-label={`${KIND_WORDS[event.kind]} at ${event.at}`}
            title={`${KIND_WORDS[event.kind]} at ${event.at}`}
            style={{
              left: `${(event.t * 100).toFixed(2)}%`,
              transform: `translateX(-${(event.t * 100).toFixed(2)}%)`,
            }}
          />
        ))}
        {/* The carriage spans the track so a percentage transform on it is a percentage of
            the run; the 2px rule inside is what a percentage would otherwise be measured
            against, and it is two pixels wide. */}
        <div className="glow-timeline-head" style={{ transform: `translateX(${percent})` }}>
          <div
            ref={grip}
            className="glow-timeline-playhead"
            // The same percentage the carriage carries, negated, which is a percentage of
            // the playhead's own 2px: none of its width at the start of the run, half of it
            // in the middle, all of it at the end. See the law above the component.
            style={{ transform: `translateX(-${percent})` }}
            role="slider"
            aria-label="Playhead"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(position * 100)}
            aria-valuetext={stamp}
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
              className="glow-timeline-grip"
              aria-hidden="true"
              style={{ transform: `translateX(-${percent})` }}
            />
          </div>
        </div>
        <div className="glow-timeline-ticks" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick}>{tick}</span>
          ))}
        </div>
      </div>
      <div className="glow-timeline-transport">
        <Button
          variant="ghost"
          size="inline"
          onClick={onPlayPause}
          label={playing ? "Pause" : "Play"}
        >
          {playing ? <IconPause /> : <IconPlay />}
        </Button>
        <Button
          variant="ghost"
          size="inline"
          onClick={() => onSpeed(speed === 1 ? 2 : speed === 2 ? 4 : 1)}
          label={`Playback speed, ${speed} times. Press to cycle.`}
        >
          {`${speed}x`}
        </Button>
        <span className="glow-timeline-stamp">{stamp}</span>
        {/* The word, always. A reader who cannot tell whether the graph beside this is now
            or a moment they dragged to is reading the wrong picture with no way to know.
            The pulse is the fleet's and not the mode's: "Live" over an empty track is a
            true word with nothing behind it to animate. */}
        <button type="button" className="glow-timeline-live" onClick={onLive}>
          <Pill
            state={live ? "running" : "paused"}
            label={live ? "Live" : "Scrubbed"}
            live={activity}
            // `Tervin.dc.html:342` sets this one in the chrome's mono, uppercase and
            // tracked, which is the register every status on the Terminal artboard is in;
            // the sentence register the component defaults to is the Board card's.
            register="machine"
          />
        </button>
      </div>
    </div>
  );
}
