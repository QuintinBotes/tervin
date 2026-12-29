/**
 * The right spelling of the command that just failed, under its card (#973).
 *
 * Beside the card and not on it: nothing on a card writes to a pane. The host works the line out
 * from the names on this Mac and it is shown whole, because pressing fills exactly that and the
 * Return stays the person's. Drawn only until the next command.
 */

import { useEffect, useLayoutEffect, useState } from "react";
import { commandCorrection, type BlockSummary } from "../lib/api";
import { useMasked } from "../lib/cover";
import { t } from "../lib/strings";

/** What a shell exits with for a name it does not have, and what git does for one it does not. */
const MISTYPED = [127, 1];

export function CorrectionOffer({ block, onFill, onDrawn }: {
  block: BlockSummary;
  onFill: (line: string) => void;
  /** The offer has taken a row of the column, after the card that did. */
  onDrawn: () => void;
}) {
  const masked = useMasked();
  const [offer, setOffer] = useState<{ id: string; line: string } | null>(null);
  const asks = block.thread_id === null && MISTYPED.includes(block.exit_code ?? 0);
  useEffect(() => {
    if (!asks) return;
    let current = true;
    commandCorrection(block.id)
      .then((line) => current && setOffer(line === null ? null : { id: block.id, line }))
      // A question that failed has no spelling to offer, and the card already says what did.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [asks, block.id]);

  const drawn = asks && offer?.id === block.id;
  useLayoutEffect(() => {
    if (drawn) onDrawn();
  }, [drawn]); // eslint-disable-line react-hooks/exhaustive-deps -- once for each offer drawn

  if (!drawn) return null;
  return (
    <div data-testid="correction" className="flex min-w-0 items-baseline gap-2 px-3 font-sans text-xs text-terminal-muted">
      <span className="flex-none">{t("card.correction")}</span>
      <button
        type="button"
        onClick={() => onFill(offer.line)}
        title={t("card.correction.title")}
        className="min-w-0 rounded border border-terminal-border px-1.5 text-left font-mono whitespace-pre-wrap text-terminal-foreground [overflow-wrap:anywhere] hover:underline focus-visible:underline"
      >
        {masked(offer.line)}
      </button>
    </div>
  );
}
