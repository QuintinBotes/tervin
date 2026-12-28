/**
 * A pane that shows a browser page: the same header as a terminal's, a bar of Tervin's own, and
 * under it the place the page is put over (#1029).
 *
 * The page is not in this document and cannot be: it is a window of a process of its own, which
 * `lib/pagecover.ts` keeps over the box below and takes away for anything drawn there. So nothing
 * the page does can reach this window, and a key pressed in the page never comes here.
 */

import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, RotateCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PaneHeader } from "../design/tervin/PaneHeader";
import * as api from "../lib/api";
import { setPageAddress } from "../lib/filepane";
import { followPane, holdPages, nextTurn } from "../lib/pagecover";
import { keyboardIsHeld } from "../lib/panemove";
import type { PageContent } from "../lib/session";
import { describeError, overlayOpen, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { PaneChromeContext } from "./panechrome";
import { usePaneHead } from "./panehead";

/**
 * Why a pane has no page, kept past the pane being drawn again somewhere else: a page that did not
 * open is tried again on a press, and not because the pane beside it was closed.
 */
const PROBLEMS = new Map<string, string>();

export function PagePane({
  paneId,
  content,
  active,
  shown,
  onFocus,
}: {
  paneId: string;
  content: PageContent;
  active: boolean;
  shown: boolean;
  onFocus: () => void;
}) {
  const { address, internet } = content;
  const title = useWorkspace((s) => s.panes[paneId]?.title ?? "");
  const mine = useWorkspace((s) => active && shown && !overlayOpen(s));
  const box = useRef<HTMLDivElement | null>(null);
  const well = useRef<HTMLDivElement | null>(null);
  const [bar, setBar] = useState<api.PageBar | null>(null);
  /** Why there is no page, in words; null while there is one or it is being opened. */
  const [problem, setProblem] = useState<string | null>(PROBLEMS.get(paneId) ?? null);
  const [there, setThere] = useState(false);
  const [typed, setTyped] = useState("");
  const [tries, setTries] = useState(0);

  const focus = useCallback(() => {
    const pane = box.current;
    (pane?.querySelector<HTMLElement>("input") ?? pane)?.focus();
  }, []);
  // The keyboard comes with the pane, so nothing typed goes on to the terminal that had it.
  useEffect(() => {
    if (mine && !keyboardIsHeld() && !box.current?.contains(document.activeElement)) focus();
  }, [mine, focus]);
  const head = usePaneHead(paneId, active, focus);

  const failed = useCallback((why: string) => {
    PROBLEMS.set(paneId, why);
    setProblem(why);
  }, [paneId]);
  const chrome = useContext(PaneChromeContext);

  // What the page's process says is about the pane as it is now, and not as it was at the start.
  const now = useRef({ active, shown, onFocus, chrome });
  useEffect(() => {
    now.current = { active, shown, onFocus, chrome };
  });
  useEffect(() => {
    const heard = api.on<api.PageSaid>(api.PAGE_STATE_EVENT, (said) => {
      if (said.pane !== paneId) return;
      if ("bar" in said) {
        setBar(said.bar);
        // Not from a tab that has been left: its page is off the screen and has no keyboard.
        if (said.bar.keys && now.current.shown && !now.current.active) now.current.onFocus();
      } else if ("gone" in said) {
        setBar(null);
        failed(t("pagePane.gone"));
      } else if (said.left === "close") now.current.chrome?.close(paneId);
      else box.current?.focus();
    });
    return () => void heard.then((off) => off());
  }, [paneId, failed]);

  // Not before the pane is first seen: a restart with five of them opens none in the dark.
  const [seen, setSeen] = useState(shown);
  if (shown && !seen) setSeen(true);
  useEffect(() => {
    if (!seen || address === null || PROBLEMS.has(paneId)) return;
    let here = true;
    api.pageOpen(paneId, address, internet).then(
      (has) => {
        if (here && has) setBar((heard) => heard ?? has);
        // Closed before the host had heard of its page, and so with nothing to close.
        if (!useWorkspace.getState().panes[paneId]) void api.pageAct(paneId, "close").catch(() => {});
      },
      (e) => {
        if (useWorkspace.getState().panes[paneId]) PROBLEMS.set(paneId, describeError(e));
        if (here) setProblem(describeError(e));
      },
    );
    return () => {
      here = false;
    };
  }, [paneId, address, internet, seen, tries]);

  const follows = shown && address !== null && problem === null;
  useEffect(() => {
    if (!follows || !well.current) return;
    return followPane(paneId, well.current, setThere);
  }, [paneId, follows]);

  const act = (what: api.PageAct) => void api.pageAct(paneId, what).catch(() => {});
  const control = (label: string, what: api.PageAct, icon: ReactNode, can = true) => (
    // Not disabled where there is nowhere to go: a press on it does nothing, and the page knows best.
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} aria-disabled={!can || undefined} className="aria-disabled:opacity-50" onClick={() => can && act(what)}>
      {icon}
    </Button>
  );

  return (
    <div
      ref={box}
      tabIndex={-1}
      data-testid="page-pane"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background text-sm text-foreground outline-none"
      onMouseDown={onFocus}
      // As a file's pane: the keyboard can come here with no press.
      onFocus={() => {
        if (!active) onFocus();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.target !== box.current || !there) return;
        event.preventDefault();
        act("keys");
      }}
    >
      <PaneHeader
        {...head}
        where={title}
        whereTitle={title}
        branch={null}
        waiting={false}
        agent={null}
        broadcast={false}
        programStatus={null}
      />
      {address !== null && (
        <div role="group" aria-label={t("pagePane.bar")} className="flex flex-none items-center gap-1 border-b px-2 py-1">
          {control(t("pagePane.back"), "back", <ArrowLeft aria-hidden />, bar?.back ?? false)}
          {control(t("pagePane.forward"), "forward", <ArrowRight aria-hidden />, bar?.forward ?? false)}
          {bar?.loading
            ? control(t("pagePane.stop"), "stop", <X aria-hidden />)
            : control(t("pagePane.reload"), "reload", <RotateCw aria-hidden />)}
          <span className="min-w-0 flex-1 truncate px-1 font-mono select-text" data-testid="page-address" title={bar?.at || undefined}>
            {bar?.at || (problem === null ? t("pagePane.opening") : "")}
          </span>
          <span className="flex-none text-xs text-muted-foreground">
            {bar?.keys ? t("pagePane.keys") : t(internet ? "pagePane.internet" : "pagePane.local")}
          </span>
        </div>
      )}
      {bar?.note && (
        <p className="m-0 flex-none border-b px-3 py-1 text-xs text-muted-foreground select-text [overflow-wrap:anywhere]" role="status">
          {bar.note}
        </p>
      )}
      {address === null ? (
        <form
          className="flex max-w-[62ch] flex-col gap-2 p-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (typed.trim()) setPageAddress(paneId, typed.trim());
          }}
        >
          <p className="m-0 text-muted-foreground">{t("pagePane.notKept")}</p>
          <div className="flex gap-2">
            <Input aria-label={t("pagePane.address")} placeholder="example.com" value={typed} onChange={(e) => setTyped(e.target.value)} />
            <Button type="submit" variant="outline">{t("pagePane.open")}</Button>
          </div>
        </form>
      ) : problem !== null ? (
        <div className="flex max-w-[62ch] flex-col items-start gap-2 p-6">
          <p className="m-0 select-text" role="alert">{problem}</p>
          <Button variant="outline" size="sm" onClick={() => {
            PROBLEMS.delete(paneId);
            setProblem(null);
            setTries((n) => n + 1);
          }}>
            {t("pagePane.again")}
          </Button>
        </div>
      ) : (
        // Clear of the line round the pane, which the page would lie over, and of the corner a
        // floating pane is resized by.
        <div ref={well} data-testid="page-well" className="m-0.5 [[data-aside=float]_&]:mb-3 grid min-h-0 flex-1 place-items-center p-6 text-center text-muted-foreground">
          {!there && bar !== null && <p className="m-0 max-w-[46ch]">{t("pagePane.hidden")}</p>}
        </div>
      )}
    </div>
  );
}

/** How soon the host is asked again whether the pages have gone. */
const ASK_AGAIN_MS = 100;

/**
 * What asks a question over the panes, drawn once no page is on the screen: a page is a window of
 * its own, above everything in this one. A page that does not go is ended by the host, so the wait
 * is short. While the host does not answer, nothing is drawn, and an answer could not reach it
 * either; the sidebar says that something waits.
 *
 * With no page in this window it is drawn at once, and another window's page is only asked to go.
 */
export function OncePagesAway({ children }: { children: ReactNode }) {
  const [away, setAway] = useState(
    () => !Object.values(useWorkspace.getState().panes).some((pane) => pane.content?.kind === "page"),
  );
  useEffect(() => {
    const release = holdPages();
    let waits = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const ask = () =>
      void api.pagesAway(nextTurn()).then(
        () => waits && setAway(true),
        () => {
          if (waits) again = setTimeout(ask, ASK_AGAIN_MS);
        },
      );
    ask();
    return () => {
      waits = false;
      clearTimeout(again);
      release();
    };
  }, []);
  return away ? children : null;
}
