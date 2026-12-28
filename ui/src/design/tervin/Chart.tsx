/**
 * A line or a bar chart of things that were observed, with the unit and the range on it.
 *
 * **This is not the bar `docs/INDICATION.md` refuses, and the difference is whose claim the
 * number is.** §8 refuses a picture of progress over work in flight: a percentage a program
 * reported about itself, drawn in Tervin's voice, or a proportion with a denominator nobody
 * typed. Every value here was reported by something and the axis is the range of what was
 * reported: sixteen approvals against seven send-backs is a record of what happened, not an
 * estimate of when anything ends. None of the four attributes that scan looks for is
 * written here, and that is a consequence rather than an evasion: none of these numbers is a
 * measurement of remaining work, so none of them wants the markup that says it is.
 * `chart.dom.test.tsx` names the four and asserts their absence, which it can do because a
 * test file is outside the scan's own corpus.
 *
 * **The unit and the range are on the chart.** "Cost per day, USD" and "last 12 days", in
 * the header, because a chart whose unit is in a caption somewhere else is a chart that gets
 * screenshotted without it and then argued about.
 *
 * **An empty series says so in words and keeps its box.** `No data yet. This series starts
 * once a runtime reports it.` is the design's own sentence, drawn in a box the size of the
 * chart that will replace it, so a surface does not reflow the moment the first point
 * arrives. A flat line at zero would be the alternative and it is the dishonest one: zero is
 * a measurement and "nothing has been reported" is not.
 *
 * The line's path is `sparkline-path.ts`, which is the design file's own arithmetic. One
 * function draws every series in this product, at 88 by 26 in a card and at 300 by 100 here,
 * so a chart and the sparkline of the same numbers cannot disagree about their shape.
 */

import { cn } from "@/lib/utils";
import { area, path } from "./sparkline-path";
import { t } from "@/lib/strings";

/** The tones a bar row can take. Five, and each is a token rather than a colour. */
export type ChartTone = "cyan" | "green" | "amber" | "red" | "violet";

/** One row of a bar chart: what it is, how many, and how far across. */
export interface ChartBar {
  label: string;
  /** The count, drawn as text at the right. The number is never only the bar's length. */
  count: string;
  /** 0 to 1, of the largest row rather than of a total. */
  proportion: number;
  tone: ChartTone;
}

export type ChartProps = {
  /** What is being counted, in the header: `Cost per day, USD`. */
  unit: string;
  /** Over what: `last 12 days`. */
  range: string;
} & (
  | { kind: "line"; series: number[] | null; bars?: never }
  | { kind: "bar"; bars: ChartBar[]; series?: never }
);

/**
 * The line chart's box, which is the design's own 300 by 100.
 *
 * An `<svg>`'s width and height are attributes on the element, so a component that draws a
 * path through a box has to know the box; these are not stylesheet numbers and cannot be.
 */
const LINE_WIDTH = 300;
const LINE_HEIGHT = 100;

/**
 * Where the three grid rules sit, as fractions of the height.
 *
 * Quarters, unlabelled: they are there to make a slope readable rather than to state a
 * value, and a labelled axis on a 100px strip would be four numbers nobody can read. The
 * unit and the range in the header are what say what the picture is about.
 */
const GRID = [0.25, 0.5, 0.75];

/** The design's own sentence for a series that has not started. */
const NO_DATA = () => t("chart.noDataYetThisSeries");

export function Chart({ kind, unit, range, series, bars }: ChartProps) {
  // Two points is the least a line can be drawn through, and `sparkline-path.ts` divides by
  // `n - 1`, so one reading produces `M NaN NaN`: a path that draws nothing while looking
  // like it drew something. The words are the honest answer to both cases.
  const empty = kind === "line" ? !series || series.length < 2 : bars!.length === 0;

  return (
    <div data-slot="chart" className="tv flex flex-col gap-3">
      <div data-slot="chart-head" className="flex text-xs font-medium text-muted-foreground">
        {unit}
        <span data-slot="chart-range" className="ml-auto">
          {range}
        </span>
      </div>
      {empty ? (
        // The same height as the chart, so a surface whose chart has not started does not
        // reflow when it does.
        <div
          data-slot="chart-absent"
          className="grid h-[120px] place-items-center rounded-lg border p-7 text-center text-sm text-muted-foreground"
        >
          {NO_DATA()}
        </div>
      ) : kind === "line" ? (
        <svg
          data-slot="chart-line"
          className="block"
          width={LINE_WIDTH}
          height={LINE_HEIGHT}
          viewBox={`0 0 ${LINE_WIDTH} ${LINE_HEIGHT}`}
          role="img"
          // The picture's own summary. A path of twelve coordinates read aloud is noise;
          // what a reader needs is what it is of and over what, which is the header.
          aria-label={`${unit}, ${range}`}
        >
          {GRID.map((at) => (
            <line
              key={at}
              data-slot="chart-grid"
              className="stroke-border"
              x1={0}
              x2={LINE_WIDTH}
              y1={LINE_HEIGHT * at}
              y2={LINE_HEIGHT * at}
            />
          ))}
          {/* The area first, so the stroke sits over its own fill. */}
          <path
            data-slot="chart-area"
            className="fill-primary/20 stroke-none"
            d={area(series!, LINE_WIDTH, LINE_HEIGHT)}
          />
          <path
            data-slot="chart-stroke"
            className="fill-none stroke-primary [stroke-linejoin:round] [stroke-width:1.6]"
            d={path(series!, LINE_WIDTH, LINE_HEIGHT)}
          />
        </svg>
      ) : (
        bars!.map((bar) => (
          <div key={bar.label}>
            <div data-slot="chart-row" className="mb-1 flex text-xs text-foreground">
              {bar.label}
              {/* The count as text beside the bar, always. A length is a comparison and a
                  number is a fact, and a reader acting on one of these needs the fact. */}
              <span className="ml-auto text-xs tabular-nums text-muted-foreground">{bar.count}</span>
            </div>
            <div data-slot="chart-bar" className="h-1.5 overflow-hidden rounded-full bg-muted">
              <span
                data-slot="chart-bar-fill"
                data-tone={bar.tone}
                className={cn("block h-full rounded-full", BAR_INK[bar.tone])}
                style={{ width: `${(bar.proportion * 100).toFixed(1)}%` }}
              />
            </div>
          </div>
        ))
      )}
    </div>
  );
}

/** The five tones, as theme ink. The count beside each bar is the statement, not its colour. */
const BAR_INK: Record<ChartTone, string> = {
  cyan: "bg-primary",
  green: "bg-success",
  amber: "bg-foreground",
  red: "bg-destructive",
  violet: "bg-muted-foreground",
};
