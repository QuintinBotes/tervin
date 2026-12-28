/**
 * One quiet line per sheet: a sentence here about safety is a machine translation no speaker
 * has read, and this is its English (#1039).
 *
 * It finds the sentences itself. `t` keeps the English of each unread one it said, and this
 * looks for them in the text around it, so no call site says which sentences it draws and a
 * new one is covered the day it is written. In English there is nothing to find and nothing
 * is watched. A toast and a menu have no room for the line, and `ui/src/lib/languages/README.md` says so.
 */

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useSpokenTag } from "@/lib/language";
import { t, unreadSaid } from "@/lib/strings";

/** Long enough that a sheet filling in is read once, short enough to come with the sheet. */
const SETTLE_MS = 150;

/** The English of every unread sentence drawn in `box`: its text, its tooltips and its labels. */
function englishIn(box: Element): string[] {
  const said = [box.textContent ?? ""];
  for (const at of box.querySelectorAll("[title], [aria-label]")) {
    said.push(at.getAttribute("title") ?? "", at.getAttribute("aria-label") ?? "");
  }
  const all = said.join("\n");
  return [...new Set([...unreadSaid()].filter(([line]) => all.includes(line)).map(([, english]) => english))];
}

export function EnglishOriginals() {
  const spoken = useSpokenTag();
  return spoken === "en" ? null : <Originals key={spoken} />;
}

function Originals() {
  const here = useRef<HTMLDivElement>(null);
  const list = useId();
  const [english, setEnglish] = useState<string[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const box = here.current?.closest('[role="dialog"], [data-approval-card]') ?? here.current?.parentElement;
    if (!box) return;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      waiting = undefined;
      const found = englishIn(box);
      setEnglish((before) => (before.join("\n") === found.join("\n") ? before : found));
    };
    const watch = new MutationObserver(() => (waiting ??= setTimeout(read, SETTLE_MS)));
    watch.observe(box, { subtree: true, childList: true, characterData: true, attributeFilter: ["title", "aria-label"] });
    read();
    return () => {
      watch.disconnect();
      clearTimeout(waiting);
    };
  }, []);

  return (
    <div ref={here} hidden={english.length === 0} data-testid="english-originals" className="flex-none px-3.5 py-1 text-xs">
      <span>{t("originals.unread")}</span>{" "}
      <Button variant="link" size="xs" className="h-auto px-0" aria-expanded={open} aria-controls={list} onClick={() => setOpen(!open)}>
        {open ? t("originals.hide") : t("originals.show")}
      </Button>
      {open && (
        <ul id={list} lang="en" aria-label={t("originals.label")} className="m-0 mt-1 flex list-none flex-col gap-1 p-0 select-text">
          {english.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
    </div>
  );
}
