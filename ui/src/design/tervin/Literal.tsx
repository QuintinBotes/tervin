/**
 * Text somebody else supplied, drawn as it is rather than as it would like to look.
 *
 * A committed layout's review and a saved command's offer both ask for consent to a line a
 * file wrote, so both draw it through here: spaces kept, every invisible character named.
 */

import { Fragment } from "react";
import { visibleRuns, type ReviewText } from "@/lib/layouts";
import { t } from "@/lib/strings";

/**
 * Every space a command or a directory holds, drawn: a leading, a trailing and a run of them
 * each keep their advance and none hangs past the edge (review rounds 4 and 5). Inline rather
 * than a utility class, so jsdom computes the value the window does.
 */
const KEEP_SPACES = { whiteSpace: "break-spaces" } as const;

/** One code point drawn as its name in a bordered mark: a shape, never only a colour. */
function Escape({ code }: { code: string }) {
  return (
    <span role="img" aria-label={t("literal.codePoint", { code })} className="mx-px rounded-sm border px-0.5 font-mono text-xs">
      {code}
    </span>
  );
}

/** Text from the file or the host, as {@link visibleRuns} says to draw it, as React text. */
export function Runs({ text, preserveNewlines }: { text: string; preserveNewlines?: boolean }) {
  return (
    <>
      {visibleRuns(text, preserveNewlines).map((run, i) =>
        typeof run === "string" ? <Fragment key={i}>{run}</Fragment> : <Escape key={i} code={run.escape} />,
      )}
    </>
  );
}

/**
 * A directory, a command or a host's sentence: an isolate of its own, left to right, every
 * space kept. Nothing in it can reorder the words outside it.
 */
export function Literal({
  text,
  testId,
  mono = true,
  preserveNewlines,
}: {
  text: string;
  testId?: string;
  mono?: boolean;
  preserveNewlines?: boolean;
}) {
  return (
    <bdi dir="ltr" data-testid={testId} className={mono ? "min-w-0 select-text font-mono" : undefined} style={KEEP_SPACES}>
      <Runs text={text} preserveNewlines={preserveNewlines} />
    </bdi>
  );
}

/** A sentence quoting such text: the window's words, and every quoted part in an isolate of its own. */
export function Said({ text }: { text: ReviewText }) {
  return (
    <>
      {text.map((part, i) =>
        typeof part === "string" ? (
          <Fragment key={i}>{part}</Fragment>
        ) : part.ltr ? (
          <Literal key={i} text={part.untrusted} mono={false} />
        ) : (
          <bdi key={i}>
            <Runs text={part.untrusted} />
          </bdi>
        ),
      )}
    </>
  );
}
