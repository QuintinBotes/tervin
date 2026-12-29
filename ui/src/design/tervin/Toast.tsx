/**
 * One toast on the new system: a glyph for its tone, the sentence, at most one action, and, where no
 * clock takes it away, a Dismiss.
 *
 * The Glow toast said its tone with a coloured dot alone. Here the tone is a glyph, so it
 * is never colour alone, and the sentence is still the statement: the glyph is hidden from
 * a screen reader because it would say the same thing again, less usefully.
 */

import { CircleCheck, CircleX, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReviewText } from "@/lib/layouts";
import type { ToastAction, ToastTone } from "@/lib/toasts";
import { Button } from "@/components/ui/button";
import { Said } from "@/design/tervin/Literal";
import { useMasked } from "@/lib/cover";
import { cn } from "@/lib/utils";
import { t } from "@/lib/strings";

const GLYPH: Record<ToastTone, { icon: LucideIcon; ink: string }> = {
  info: { icon: Info, ink: "text-muted-foreground" },
  good: { icon: CircleCheck, ink: "text-success" },
  // Not the attention colour, which is for "waiting on you" alone; the triangle says it.
  warn: { icon: TriangleAlert, ink: "text-foreground" },
  bad: { icon: CircleX, ink: "text-destructive" },
};

export interface ToastProps {
  tone: ToastTone;
  text: string;
  /** True while it leaves; the host keeps drawing it for `TOAST_EXIT_MS`. */
  leaving?: boolean;
  action?: ToastAction;
  /** Set on a toast no clock takes away ({@link ToastRecord.stays}): how it is put down. */
  onDismiss?: () => void;
  onHold?: () => void;
  onRelease?: () => void;
  /** Whether a long sentence wraps rather than staying on one line. */
  wrap?: boolean;
  /** See {@link ToastRecord.parts}: drawn in place of `text`, whole, however long it is. */
  parts?: ReviewText;
}

export function Toast({ tone, text, leaving, action, onDismiss, onHold, onRelease, wrap, parts }: ToastProps) {
  const { icon: Icon, ink } = GLYPH[tone];
  const masked = useMasked();
  return (
    <div
      data-slot="toast"
      data-tone={tone}
      data-leaving={leaving ? "" : undefined}
      role="status"
      onPointerEnter={onHold}
      onPointerLeave={onRelease}
      // `shrink-0`: the host is a column bounded in height, and `min-h-11` lets a tall row be
      // squeezed to one line's height with its words outside it.
      className="pointer-events-auto flex min-h-11 shrink-0 max-w-full items-center gap-3 rounded-xl border bg-popover py-1.5 pr-1.5 pl-3.5 text-sm text-popover-foreground shadow-md duration-200 animate-in fade-in-0 slide-in-from-bottom-2 data-[leaving]:animate-out data-[leaving]:fade-out-0 data-[leaving]:fill-mode-forwards"
    >
      <Icon aria-hidden className={cn("size-4 flex-none", ink)} />
      <span
        data-slot="toast-text"
        className={cn("min-w-0", parts ? "[overflow-wrap:anywhere]" : wrap ? "text-pretty [overflow-wrap:anywhere]" : "whitespace-nowrap")}
      >
        {parts ? <Said text={parts} /> : masked(text)}
      </span>
      {action ? (
        <Button variant="outline" size="sm" data-testid={action.testId} onClick={action.onSelect}>
          {action.label}
        </Button>
      ) : null}
      {onDismiss ? (
        <Button variant="ghost" size="sm" onClick={onDismiss}>{t("toast.dismiss")}</Button>
      ) : null}
    </div>
  );
}
