/**
 * The one row that says something is wrong, drawn only while something is.
 *
 * It sits above Search at the foot of the sidebar. With nothing wrong it is absent, not
 * dimmed and not reading zero: a row that is always there and sometimes says nothing
 * teaches the eye to stop reading it. With a problem it says how many and the first one
 * in words, beside a triangle; the glyph and the sentence carry it, and the colour does not.
 *
 * What counts as a problem is `problems` in `lib/store.ts`. The health dot's red state,
 * the bell's error row and a remote session that ended were three places in the old
 * chrome and are this one.
 */

import { TriangleAlert } from "lucide-react";
import { t } from "@/lib/strings";
import { problems, useWorkspace } from "@/lib/store";
import { cn } from "@/lib/utils";

export function ProblemRow({ rail }: { rail: boolean }) {
  const s = useWorkspace();
  const found = problems(s);
  const first = found[0];
  if (!first) return null;

  const count = t("problem.count", { n: found.length });
  return (
    <button
      data-testid="problem-row"
      // In the rail only the glyph is drawn, so the whole statement is the name.
      aria-label={rail ? `${count}: ${first.sentence}` : undefined}
      onClick={() => {
        if ("paneId" in first.goTo) {
          s.setActivePane(first.goTo.paneId);
          s.setSurface("terminal");
        } else {
          s.setSurface(first.goTo.surface);
        }
      }}
      className={cn(
        "flex flex-none gap-2 rounded-md border text-left text-foreground",
        rail ? "h-9 w-11 items-center justify-center" : "items-start px-2.5 py-2",
      )}
    >
      <TriangleAlert aria-hidden className="size-4 shrink-0" />
      {!rail && (
        <span className="flex min-w-0 flex-col">
          <span className="font-semibold">{count}</span>
          <span className="text-xs text-muted-foreground">{first.sentence}</span>
        </span>
      )}
    </button>
  );
}
