/**
 * The 56px header a redrawn surface opens with (`design/screens/Board.html`, `Agents.html`):
 * the surface's name at 16px in 600, then its actions at the right.
 *
 * The heading takes the keyboard when a surface has nowhere better to put it (a Board whose
 * last card has gone), so it is focusable but not a Tab stop. The empty part of the header
 * drags the window, as the sidebar's head does.
 */

import type { ReactNode, Ref } from "react";
import { EnglishOriginals } from "./EnglishOriginals";

export function PageHeader({
  title,
  headingRef,
  headingTestId,
  note,
  children,
}: {
  title: string;
  /** A count or a few words drawn beside the title, in the muted ink. */
  note?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  headingTestId?: string;
  children?: ReactNode;
}) {
  return (
    <>
    <header
      data-tauri-drag-region
      className="flex h-14 flex-none items-center gap-3 border-b px-5"
    >
      <h1
        ref={headingRef}
        tabIndex={-1}
        data-testid={headingTestId}
        className="m-0 text-base font-semibold outline-none"
      >
        {title}
      </h1>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
      <span className="flex-1" data-tauri-drag-region />
      {children}
    </header>
    <EnglishOriginals />
    </>
  );
}
