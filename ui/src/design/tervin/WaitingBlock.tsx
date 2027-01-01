/**
 * The waiting slot: who is waiting on you, at the top of the sidebar, always.
 *
 * Quiet, it is an outlined row with a check and "Nothing is waiting on you". With
 * something waiting it is a solid block in the attention colour: a pause glyph, the count
 * as a sentence, and one row per agent saying what it needs. In the 64px rail it is a
 * square with the pause glyph and the count, named by the same sentence.
 *
 * **The attention colour is this component's and the approval's, and nothing else's.**
 * `design/tailwind-usage.test.ts` holds the list of files that may read it. The colour is
 * never the statement: the glyph and the words are.
 *
 * **A row goes to the agent and does not answer for it.** A click shows the pane the
 * Thread sits in, or the place the answer is given when it has none. No chord and no
 * click here resolves a request.
 *
 * **The `role="status"` region lives here**, in both widths, and is in the document while
 * nothing waits. An agent stopping to ask is the one event that has to reach someone who
 * is not looking at the window, and a region that arrived with its first sentence would
 * be a new node no screen reader was watching. The top bar held it until spec 048.
 */

import { Check, Pause } from "lucide-react";
import { OFF_SCREEN, waitingPhrase } from "@/App";
import { t } from "@/lib/strings";
import { useWorkspace, waitingItems, waitingName, type WaitingItem } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * The count, as the sentence the block draws and the region speaks.
 *
 * Agents when any are waiting, through `waitingPhrase`, so the number is the one the
 * Agents surface and the Dock badge show. A held command no agent is behind is counted
 * only when it is all there is: it is not an agent, and the rows below the sentence list it.
 */
function sentence(items: WaitingItem[]): string {
  // With a question of Orbit's or a verdict among them, they are not all agents or all commands.
  if (items.some((item) => item.from)) return t("waiting.things", { n: items.length });
  const agents = items.filter((item) => item.agent !== null).length;
  if (agents > 0) return waitingPhrase(agents);
  return items.length > 0 ? t("waiting.commands", { n: items.length }) : "";
}

export function WaitingBlock({ rail }: { rail: boolean }) {
  const s = useWorkspace();
  const items = waitingItems(s);
  const says = sentence(items);

  // One node at one position whatever the slot draws, and that is load-bearing: a region
  // that remounted when the slot changed shape would be a new node, and the sentence in
  // it would be there from its first frame, which no screen reader announces.
  return (
    <>
      {slot(items, says, rail, s.showWaiting)}
      <span data-testid="waiting-announcement" role="status" aria-live="polite" style={OFF_SCREEN}>
        {says}
      </span>
    </>
  );
}

function slot(
  items: WaitingItem[],
  says: string,
  rail: boolean,
  goTo: (item: WaitingItem) => void,
) {
  if (items.length === 0) {
    return (
      <div
        data-testid="waiting-slot"
        // In the rail the glyph stands alone, so the sentence is its name.
        role={rail ? "img" : undefined}
        aria-label={rail ? t("waiting.none") : undefined}
        className={cn(
          "flex flex-none items-center gap-2 rounded-md border text-muted-foreground",
          rail ? "h-12 w-11 justify-center" : "px-2.5 py-2",
        )}
      >
        <Check aria-hidden className="size-4 shrink-0" />
        {!rail && <span>{t("waiting.none")}</span>}
      </div>
    );
  }

  if (rail) {
    return (
      <button
        data-testid="waiting-slot"
        data-waiting=""
        aria-label={says}
        onClick={() => goTo(items[0]!)}
        className="flex h-12 w-11 flex-none flex-col items-center justify-center rounded-md bg-attention font-bold text-attention-foreground"
      >
        <Pause aria-hidden className="size-4" />
        <span>{items.length}</span>
      </button>
    );
  }

  return (
    <section
      data-testid="waiting-slot"
      data-waiting=""
      aria-label={t("waiting.label")}
      className="flex flex-none flex-col gap-1.5 rounded-md bg-attention px-2 pt-2.5 pb-2 text-attention-foreground"
    >
      <div className="flex items-center gap-2 px-0.5 pb-0.5 font-semibold">
        <Pause aria-hidden className="size-4 shrink-0" />
        <span data-testid="waiting-sentence">{says}</span>
      </div>
      {items.map((item) => (
        <button
          key={item.id}
          onClick={() => goTo(item)}
          // A darker step of the block's own colour, so a row reads as a row without a
          // second hue. The design draws a lighter one; white is not a token.
          className="flex flex-col rounded-md bg-attention-item px-2 py-1.5 text-left"
        >
          <span className="font-semibold">
            {waitingName(item)} · {t(`waiting.kind.${item.kind}`)}
          </span>
          <span className="overflow-hidden text-xs text-ellipsis whitespace-nowrap">{item.needs}</span>
        </button>
      ))}
    </section>
  );
}
