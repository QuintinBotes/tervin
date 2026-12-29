/**
 * Everything Tervin says without being asked, in one place at the foot of the window.
 *
 * This replaces the notice rail, which was a band between the surface and the footer that
 * took its height out of the only region that shrinks. The design draws a stack of toasts
 * floating at the bottom centre instead, and the move is not only cosmetic: a rail that
 * grows pushes the terminal around while somebody is reading it, and the rows that cause
 * that are the ones nobody has read yet.
 *
 * **Two lists feed it and they are not the same kind of thing.** `notices` are
 * *conditions*: `pushNotice` de-duplicates on the exact text, because "the clipboard
 * refused the write" twice is one fact, and `dismissNotice` remembers the sentence so the
 * backend does not raise it again. `toasts` are *events*: two identical ones are two things
 * that happened, they carry a tone and at most one action, and `lib/toasts.ts` owns their
 * clock; one that waits for an answer has none, and a Dismiss. Both are drawn in the design's toast, both are inside one live region, and neither
 * is converted into the other, because the conversion would have to throw away exactly the
 * property that makes it what it is.
 *
 * **The clipboard's questions are here and they never go by themselves.** Each one is a
 * program waiting on an answer, so nothing in this file may take one away, and they are
 * drawn above the sentences for the same reason the rail drew them there: a question under
 * three dismissible statements is a question that gets missed.
 *
 * **The live region is mounted before there is anything in it.** A region that arrives
 * together with its first sentence is a new node rather than a change, and a screen reader
 * watching for changes was not yet watching this one. `log` rather than `status`, because
 * this stack is appended to and `status` carries `aria-atomic`, which would re-read every
 * sentence on screen each time one more arrived.
 */

import { useEffect, useState } from "react";
import { Toast } from "../design/tervin/Toast";
import { ClipboardRequestRow } from "../App";
import { ClipboardReadRow } from "./ClipboardReadRow";
import { makeTaskFromBlock } from "../lib/blocktask";
import { dwellFor } from "../lib/dwell";
import { t } from "../lib/strings";
import { useWorkspace } from "../lib/store";

export function ToastHost() {
  const s = useWorkspace();

  return (
    // Anchored at the foot, bounded at a quarter of the window and scrolling past it, so the
    // stack never grows over the top of the terminal; no horizontal axis, since nothing
    // moves along it. The host lets the pointer through and each row takes it back.
    <div
      className="tv pointer-events-none fixed bottom-8 left-1/2 z-[200] flex max-h-[25vh] max-w-[min(560px,90vw)] -translate-x-1/2 flex-col items-center gap-3 overflow-x-hidden overflow-y-auto"
      data-testid="toast-host"
      role="log"
      aria-live="polite"
      aria-label={t("toastHost.notices")}
    >
      {/* Above the sentences, because these are the only rows that ask something. */}
      {s.clipboardRequests.map((request) => (
        <div
          key={request.id}
          data-slot="toast-question"
          className="pointer-events-auto max-w-full overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-md"
        >
          <ClipboardRequestRow request={request} />
        </div>
      ))}
      {s.clipboardReads.map((read) => (
        <div
          key={read.id}
          data-slot="toast-question"
          className="pointer-events-auto max-w-full overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-md"
        >
          <ClipboardReadRow read={read} />
        </div>
      ))}
      {s.notices.map((notice, i) => (
        <NoticeToast key={notice} notice={notice} index={i} />
      ))}
      {s.toasts.map((toast) => (
        <Toast
          key={toast.id}
          tone={toast.tone}
          text={toast.text}
          parts={toast.parts}
          leaving={toast.leaving}
          action={toast.action}
          onDismiss={toast.stays ? () => s.dismissToast(toast.id) : undefined}
          onHold={() => s.holdToast(toast.id)}
          onRelease={() => s.releaseToast(toast.id)}
        />
      ))}
    </div>
  );
}

/**
 * One notice, which takes itself away once it has been on screen long enough to read.
 *
 * **`clearNotice` and not `dismissNotice`, and the difference is the whole care here.** A
 * dismissal is the user saying they have read a sentence, and the store remembers it in
 * `dismissedNotices` so the backend does not raise it again. A timeout is not that. Nobody
 * has said anything, so nothing is remembered and the same sentence may be raised again the
 * moment it is true again. Using the wrong one would mean a notice that expired unread
 * could never be shown to that user a second time.
 *
 * Two things stop the sentence disappearing unread, and both are the same worry:
 *
 * - **The pointer**, and the keyboard with it. Hovering restarts the clock, so a notice
 *   being read is not taken away mid-sentence, and focus does the same for a reader moving
 *   through the stack with no pointer to hold still.
 * - **A window nobody is looking at.** The clock does not run while the document is hidden
 *   and starts over when it comes back. A notice raised while you were in another
 *   application is the one most worth keeping, and a timer that ran in the background would
 *   be certain to have eaten exactly that one.
 *
 * The dwell is derived from the sentence rather than fixed, and `lib/dwell.ts` is where the
 * argument for that and for the five-second floor lives: this stack carries everything from
 * "Copied." to a two-line account of why a path was refused, and one number cannot be right
 * for both.
 *
 * Dismiss is the toast's one action, and a trigger's notice has Make a Task beside it (spec
 * 012 US5), acting on the Block the line was printed in. Dismiss is a verb, it is the control that says the user has
 * read this, and it is the only route that records that.
 */
function NoticeToast({ notice, index }: { notice: string; index: number }) {
  const [reading, setReading] = useState(false);
  const blockId = useWorkspace((s) => s.noticeBlocks[notice]);
  const dismiss = () => useWorkspace.getState().dismissNotice(index);

  useEffect(() => {
    if (reading) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      // `hidden` and not `visibilityState`: Tailwind scans this folder, and the word that
      // state is compared with is also a class the old sheets define, which the utility
      // Tailwind would emit for it restyles.
      if (typeof document !== "undefined" && document.hidden) return;
      timer = setTimeout(() => useWorkspace.getState().clearNotice(notice), dwellFor(notice));
    };
    const again = () => {
      clearTimeout(timer);
      start();
    };
    start();
    document.addEventListener("visibilitychange", again);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", again);
    };
    // `reading` is a dependency on purpose: leaving the pointer restarts the clock from the
    // top rather than resuming a remainder nobody can see.
  }, [notice, reading]);

  return (
    <div
      data-testid="notice"
      // The wrapper carries the focus half of the pause and the pointer half goes to the
      // toast's own `onHold`, which is where the component puts it. Focus does not bubble,
      // so `Capture` is what reaches the Dismiss button inside.
      className="pointer-events-auto max-w-full"
      onFocusCapture={() => setReading(true)}
      onBlurCapture={() => setReading(false)}
    >
      <Toast
        // Not a state: a notice is Tervin saying what it did, and the four tones are about
        // what a sentence is about rather than about how loud it is. `info` is the one that
        // says "something happened" without claiming it was good or bad, which is the only
        // honest tone for a list that carries both.
        tone="info"
        text={notice}
        wrap
        action={
          blockId === undefined
            ? { label: t("toastHost.dismiss"), testId: "notice-dismiss", onSelect: dismiss }
            : { label: t("maketask.notice"), onSelect: () => void makeTaskFromBlock(blockId) }
        }
        onDismiss={blockId === undefined ? undefined : dismiss}
        onHold={() => setReading(true)}
        onRelease={() => setReading(false)}
      />
    </div>
  );
}
