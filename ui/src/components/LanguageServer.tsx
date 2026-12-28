/**
 * Errors, hover and go to definition in the file panel, from a language server the person turned
 * on for the project (#989).
 *
 * The host starts it, speaks to it and refuses what it may not do
 * (`crates/tervin-app/src/language_server.rs`). This is the bar under the editor, which is where a
 * person says yes and where the server's real state is written, and what is drawn in the editor.
 *
 * **A mark is drawn only on the very text the server read.** The window keeps the text it sent and
 * the number the host gave it. An edit takes the marks off in the same transaction, and they come
 * back when the server has answered about the new text. So "no marks" is never a claim: the bar
 * says whether the server found nothing, has not answered, or is not running.
 *
 * The marks are only an underline, so each error is also a button in the bar's list. That list, and
 * Describe beside it, are the way for a keyboard and a screen reader, which get no hover box.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { StateEffect, StateField, type Extension } from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import { getIndentUnit, indentUnit } from "@codemirror/language";
import { Decoration, EditorView, hoverTooltip, keymap, type DecorationSet } from "@codemirror/view";
import * as api from "../lib/api";
import { parseMarkdown, type MdBlock } from "../lib/markdown";
import { describeError } from "../lib/store";
import { t } from "../lib/strings";
import { Button } from "@/components/ui/button";

/** The key for the definition. No chord of the app's holds it, and no shell key is taken: it is the editor's. */
export const DEFINITION_KEY = "F12";

/** Long enough that a word being typed is one text to read, short enough to feel like an answer. */
const PAUSE = 300;

/** How long a save waits to be formatted: the host's bound on one answer, and a second for the way. */
const FORMAT_FOR = 6000;

/** What a save may hold, which is the host's `MAX_TEXT_FILE`: a format past it would cost the save. */
export const MOST_BYTES = 4 * 1024 * 1024;

const setProblems = StateEffect.define<{ view: EditorView; problems: api.LanguageProblem[] }>();

/** A UTF-16 position as an offset, held inside the document: it comes from another program. */
function offset(view: EditorView, at: api.LanguagePosition): number {
  const { doc } = view.state;
  if (at.line >= doc.lines) return doc.length;
  const line = doc.line(at.line + 1);
  return Math.min(line.from + at.character, line.to);
}

function position(view: EditorView, pos: number): api.LanguagePosition {
  const line = view.state.doc.lineAt(pos);
  return { line: line.number - 1, character: pos - line.from };
}

const MARKS = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    let now = tr.docChanged ? Decoration.none : marks;
    for (const effect of tr.effects) {
      if (!effect.is(setProblems)) continue;
      const { view, problems } = effect.value;
      now = Decoration.set(
        problems.flatMap((problem) => {
          const from = offset(view, problem.from);
          const to = offset(view, problem.to);
          // A place with no width gets the character after it, or the one before at a line's end.
          const line = view.state.doc.lineAt(from);
          const [start, end] =
            to > from ? [from, to] : from < line.to ? [from, from + 1] : [Math.max(line.from, from - 1), from];
          if (start === end) return [];
          return [Decoration.mark({ class: `cm-problem cm-problem-${problem.severity}` }).range(start, end)];
        }),
        true,
      );
    }
    return now;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const LOOK = EditorView.theme({
  ".cm-problem": { textDecoration: "underline wavy var(--muted-foreground)", textUnderlineOffset: "3px" },
  ".cm-problem-error": { textDecorationColor: "var(--destructive)" },
  ".cm-tooltip.cm-tooltip-hover": {
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-md)",
    maxWidth: "560px",
    maxHeight: "320px",
    overflow: "auto",
    padding: "8px 10px",
  },
});

interface Asked {
  path: string;
  text: string;
  version: number;
}

interface Options {
  /** The file with an editor on screen, or null while there is none. */
  path: string | null;
  text: string;
  /** Open a place in the panel, at a line counted from one. */
  open: (path: string, line: number) => void;
  /** Draw a parsed document; the panel's own renderer, which has no HTML, no image and no `href`. */
  draw: (blocks: MdBlock[]) => ReactNode;
}

/** Every hand-over in turn: two at once could arrive the wrong way round and leave older text there. */
let turn: Promise<void> = Promise.resolve();
function inTurn(work: () => Promise<void>): void {
  turn = turn.then(work, work).catch(() => {});
}

export function useLanguageServer({ path, text, open, draw }: Options) {
  const [view, setView] = useState<EditorView | null>(null);
  const [held, setHeld] = useState<{ path: string; row: api.LanguageRow } | null>(null);
  /** What a press or a question ended in, for this file. */
  const [note, setNote] = useState<string | null>(null);
  const [described, setDescribed] = useState<{ text: string; parts: api.LanguagePart[] } | null>(null);
  const [found, setFound] = useState<{ text: string; places: api.LanguagePlace[] } | null>(null);
  const [asking, setAsking] = useState(false);
  const [listed, setListed] = useState(false);
  const sent = useRef<Asked | null>(null);
  const now = useRef({ path, text, open, draw, view });
  now.current = { path, text, open, draw, view };
  const row = held !== null && held.path === path ? held.row : null;

  /** This stay on this file: a new object at each arrival, null after the panel left. An answer
      that comes back to another stay is for a file, or a panel, that is no longer there. */
  const stay = useRef<object | null>(null);
  /** Rows are drawn in the order they were asked for, whatever order they come back in. */
  const order = useRef({ asked: 0, drawn: 0 });

  /** Ask for a row and draw it, or null when a later one is already drawn or the file was left. */
  const take = useCallback(async (of: string, asked: Promise<api.LanguageRow>) => {
    const here = stay.current;
    const turn = ++order.current.asked;
    const next = await asked;
    if (here === null || stay.current !== here) return null;
    if (turn < order.current.drawn) {
      // Drawn again all the same: the later row can be about the text this call handed over.
      setHeld((held) => held && { ...held });
      return null;
    }
    order.current.drawn = turn;
    setHeld({ path: of, row: next });
    return next;
  }, []);

  /** Hand the newest text over, unless the server has it. `saved` is the text now on disk. */
  const hand = useCallback(
    (saved: string | null = null) => {
      const here = stay.current;
      inTurn(async () => {
        const { path, text } = now.current;
        if (path === null || here === null || stay.current !== here) return;
        // A save of what has been typed over since is not a save of this text.
        const onDisk = saved === text;
        if (!onDisk && sent.current?.path === path && sent.current.text === text) return;
        try {
          const handing = api.lspSync(path, text, onDisk).then((next) => {
            // Before the row is drawn, which compares the two.
            const { version } = next;
            if (stay.current === here) sent.current = version === null ? null : { path, text, version };
            return next;
          });
          await take(path, handing);
        } catch (e) {
          if (stay.current !== here) return;
          sent.current = null;
          setNote(describeError(e));
        }
      });
    },
    [take],
  );

  const look = useCallback(
    async (of: string, press = false) => {
      const here = stay.current;
      try {
        const next = await take(of, api.lspState(of, press));
        if (next === null) return;
        // Agreed to and not running: it was stopped for another project, or not started yet.
        // Or it runs and has let go of this file, which another window can have caused.
        const lost = next.version === null && (next.state === "starting" || next.state === "running");
        if (next.state === "idle" || (lost && sent.current?.path === of)) {
          sent.current = null;
          hand();
        }
      } catch (e) {
        if (here !== null && stay.current === here) setNote(describeError(e));
      }
    },
    [hand, take],
  );

  useEffect(() => {
    if (path === null) return;
    stay.current = {};
    setNote(null);
    setDescribed(null);
    setFound(null);
    setAsking(false);
    setListed(false);
    void look(path);
    return () => {
      stay.current = null;
      sent.current = null;
      inTurn(async () => {
        await api.lspSync(path, null, false);
      });
    };
  }, [path, look]);

  useEffect(() => {
    let live = true;
    let off: (() => void) | null = null;
    void api
      .onLanguageServerChanged(() => {
        if (now.current.path !== null) void look(now.current.path);
      })
      .then((stop) => {
        if (live) off = stop;
        else stop();
      })
      .catch(() => {});
    return () => {
      live = false;
      off?.();
    };
  }, [look]);

  // Only to a server that is on: the text of a file nobody agreed to share is not sent anywhere.
  const serving = row?.state === "starting" || row?.state === "running";
  useEffect(() => {
    if (!serving) return;
    const wait = setTimeout(() => hand(), PAUSE);
    return () => clearTimeout(wait);
  }, [serving, path, text, hand]);

  const fresh =
    row?.report && sent.current?.path === path && sent.current.text === text && sent.current.version === row.version
      ? row.report
      : null;
  useEffect(() => {
    view?.dispatch({ effects: setProblems.of({ view, problems: fresh?.problems ?? [] }) });
  }, [view, fresh]);

  /** Ask about `pos`, or say why it cannot be asked. */
  const ask = useCallback(async (what: "hover" | "definition", pos: number, on: EditorView) => {
    const about = sent.current;
    const here = stay.current;
    const { path, text } = now.current;
    if (about === null || about.path !== path || about.text !== text) throw new Error(t("lsp.notRead"));
    const doc = on.state.doc;
    const answer = await api.lspAsk(about.path, about.version, what, position(on, pos));
    // The answer is about a place, and the places moved.
    if (on.state.doc !== doc || stay.current !== here) throw new Error(t("lsp.moved"));
    return answer;
  }, []);

  const define = useCallback(
    async (on: EditorView) => {
      setNote(null);
      setFound(null);
      const here = stay.current;
      const text = now.current.text;
      try {
        const { places } = await ask("definition", on.state.selection.main.head, on);
        const only = places.length === 1 ? places[0]! : null;
        if (places.length === 0) setNote(t("lsp.define.none"));
        else if (only && only.closed === null) now.current.open(only.path, only.at.line + 1);
        else setFound({ text, places });
      } catch (e) {
        if (stay.current === here) setNote(describeError(e));
      }
    },
    [ask],
  );

  const problems = useRef<api.LanguageProblem[]>([]);
  problems.current = fresh?.problems ?? [];

  const [extension] = useState<Extension>(() => [
    MARKS,
    LOOK,
    keymap.of([
      {
        key: DEFINITION_KEY,
        run: (on) => {
          void define(on);
          return true;
        },
      },
    ]),
    hoverTooltip(
      async (on, pos) => {
        const here = problems.current.filter((p) => offset(on, p.from) <= pos && pos <= offset(on, p.to));
        // Silence is the answer for a hover that cannot be answered: Describe says why on a press.
        const parts = await ask("hover", pos, on).then((a) => a.parts, () => []);
        if (here.length === 0 && parts.length === 0) return null;
        return {
          pos,
          above: true,
          create: () => {
            const dom = document.createElement("div");
            dom.dataset.testid = "lsp-hover";
            const root = createRoot(dom);
            root.render(
              <div className="flex min-w-0 flex-col gap-2 text-sm">
                {here.map((p, i) => (
                  <div key={i} className="break-words whitespace-pre-wrap">
                    {t(`lsp.severity.${p.severity}`)}: {p.message}
                  </div>
                ))}
                <Parts parts={parts} draw={(blocks) => now.current.draw(blocks)} />
              </div>,
            );
            // Not during a render of ours, which the editor can be inside of.
            return { dom, destroy: () => void setTimeout(() => root.unmount()) };
          },
        };
      },
      { hideOnChange: true },
    ),
  ]);

  /**
   * Format `text`, which is what the editor holds, or say why it was not. The changes go in through the
   * editor, so the cursor moves with them and one undo takes them back. Turns no server on.
   */
  const format = async (text: string): Promise<string | null> => {
    if (path !== null && row === null) return t("lsp.format.notYet");
    if (path === null || row === null || row.server === null) return t("lsp.format.none");
    const { server } = row;
    if (row.state !== "running" || view === null) return t("lsp.format.notRunning", { server });
    if (!row.formatting) return t("lsp.format.cannot", { server });
    let late = false;
    const work = async () => {
      hand();
      await turn;
      if (late) return;
      const about = sent.current;
      if (about === null || about.path !== path || about.text !== text) throw new Error(t("lsp.notRead"));
      const spaces = !view.state.facet(indentUnit).includes("\t");
      const edits = await api.lspFormat(path, about.version, getIndentUnit(view.state), spaces);
      if (late) return;
      // Only on the very text it is about, and never into the middle of a composed character.
      const same = now.current.path === path && now.current.view === view && view.dom.isConnected && !view.composing;
      if (!same || view.state.doc.toString() !== text) throw new Error(t("lsp.moved"));
      // A mark on a line that is not there can go to the end. Text may not be taken out up to it. One
      // line past the last is how a whole text is named.
      if (edits.some((e) => e.to.line > view.state.doc.lines)) throw new Error(t("lsp.format.outside", { server }));
      const changes = edits.map((e) => ({ from: offset(view, e.from), to: offset(view, e.to), insert: e.text }));
      if (changes.length === 0) return;
      const change = view.state.update({ changes, userEvent: "format", annotations: isolateHistory.of("full") });
      if (new TextEncoder().encode(change.newDoc.toString()).length > MOST_BYTES) {
        throw new Error(t("lsp.format.large"));
      }
      view.dispatch(change);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<never>((_, fail) => {
      timer = setTimeout(() => fail(new Error(t("lsp.format.slow", { server }))), FORMAT_FOR);
    });
    try {
      await Promise.race([work(), tooLong]);
      return null;
    } catch (e) {
      return describeError(e);
    } finally {
      late = true;
      clearTimeout(timer);
    }
  };

  const press = (work: () => Promise<void>) => {
    const here = stay.current;
    setNote(null);
    void work().catch((e) => {
      if (stay.current === here) setNote(describeError(e));
    });
  };
  const turnOn = (offer: api.LanguageOffer) =>
    press(async () => {
      if (path === null) return;
      const { program, args, folder } = offer;
      const here = stay.current;
      await take(path, api.lspSwitch(path, { program, args, folder }));
      if (stay.current !== here) return;
      setAsking(false);
      sent.current = null;
      hand();
    });

  const bar =
    path === null || row === null || row.state === "none" ? (
      note !== null && row?.state !== "none" ? (
        <Bar>
          <span data-testid="lsp-note">{note}</span>
        </Bar>
      ) : null
    ) : (
      <Bar>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 basis-60 break-words" data-testid="lsp-state">
            {sentence(row, fresh)}
          </span>
          {row.state === "running" && row.hover && view && (
            <Button
              size="xs"
              variant="ghost"
              data-testid="lsp-describe"
              title={t("lsp.describe.why")}
              onClick={() =>
                press(async () => {
                  setDescribed(null);
                  const { parts } = await ask("hover", view.state.selection.main.head, view);
                  if (parts.length === 0) setNote(t("lsp.describe.none"));
                  else setDescribed({ text, parts });
                })
              }
            >
              {t("lsp.describe")}
            </Button>
          )}
          {row.state === "running" && row.definition && view && (
            <Button
              size="xs"
              variant="ghost"
              data-testid="lsp-define"
              title={t("lsp.define.why", { key: DEFINITION_KEY })}
              onClick={() => void define(view)}
            >
              {t("lsp.define")}
            </Button>
          )}
          {fresh !== null && fresh.problems.length > 0 && (
            <Button
              size="xs"
              variant="ghost"
              data-testid="lsp-list"
              aria-expanded={listed}
              onClick={() => setListed(!listed)}
            >
              {t(listed ? "lsp.list.hide" : "lsp.list.show")}
            </Button>
          )}
          {(row.state === "absent" || row.state === "unproven") && (
            <Button size="xs" variant="outline" data-testid="lsp-look" onClick={() => press(() => look(path, true))}>
              {t("lsp.look")}
            </Button>
          )}
          {row.state === "off" && row.offer && !asking && (
            <Button size="xs" variant="outline" data-testid="lsp-turn-on" onClick={() => setAsking(true)}>
              {t("lsp.turnOn")}
            </Button>
          )}
          {row.state === "stopped" && row.offer && (
            <Button size="xs" variant="outline" data-testid="lsp-again" onClick={() => turnOn(row.offer!)}>
              {t("lsp.again")}
            </Button>
          )}
          {row.on && (
            <Button
              size="xs"
              variant="ghost"
              data-testid="lsp-turn-off"
              title={t("lsp.turnOff.why")}
              onClick={() =>
                press(async () => {
                  const here = stay.current;
                  const next = await take(path, api.lspSwitch(path, null));
                  if (stay.current !== here) return;
                  sent.current = null;
                  // A look that began meanwhile can have been answered from before it was off.
                  if (next === null) await look(path);
                })
              }
            >
              {t("lsp.turnOff")}
            </Button>
          )}
        </div>
        {row.said !== null && <span>{t("lsp.said", { server: row.server ?? "", words: row.said })}</span>}
        {row.refused !== null && (
          <span data-testid="lsp-refused">{t("lsp.refused", { server: row.server ?? "", what: row.refused })}</span>
        )}
        {note !== null && (
          <span role="status" data-testid="lsp-note">
            {note}
          </span>
        )}
        {asking && row.state === "off" && row.offer && (
          <Consent offer={row.offer} server={row.server ?? ""} yes={() => turnOn(row.offer!)} no={() => setAsking(false)} />
        )}
        {described !== null && described.text === text && (
          <div className="max-h-48 overflow-auto rounded-md border p-2 select-text" data-testid="lsp-described">
            <Parts parts={described.parts} draw={draw} />
          </div>
        )}
        {found !== null && found.text === text && (
          <ul className="m-0 flex max-h-40 list-none flex-col gap-1 overflow-auto p-0" data-testid="lsp-places">
            {found.places.map((place, i) => (
              <li key={i} className="min-w-0 break-words">
                {place.closed === null ? (
                  <Button size="xs" variant="ghost" onClick={() => open(place.path, place.at.line + 1)}>
                    {place.path}:{place.at.line + 1}
                  </Button>
                ) : (
                  <>
                    {place.path}:{place.at.line + 1}. {t("lsp.define.closed", { why: place.closed })}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {listed && fresh !== null && (
          <ul className="m-0 flex max-h-40 list-none flex-col overflow-auto p-0" data-testid="lsp-problems">
            {fresh.problems.map((p, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="w-full cursor-pointer rounded-sm px-1 py-0.5 text-left break-words whitespace-pre-wrap text-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
                  onClick={() => {
                    if (!view) return;
                    const at = offset(view, p.from);
                    view.dispatch({
                      selection: { anchor: at },
                      effects: EditorView.scrollIntoView(at, { y: "center" }),
                    });
                    view.focus();
                  }}
                >
                  {t(`lsp.severity.${p.severity}`)} {p.from.line + 1}:{p.from.character + 1} {p.message}
                  {p.source !== null && ` (${p.source})`}
                </button>
              </li>
            ))}
            {fresh.more > 0 && <li>{t("lsp.list.more", { n: fresh.more })}</li>}
          </ul>
        )}
      </Bar>
    );

  return {
    extension,
    onView: setView,
    bar,
    format,
    /** The file on disk now holds `written`: some servers check again only then. */
    saved: (written: string) => {
      if (serving) hand(written);
    },
  };
}

/** What is true of the server now, in one sentence. Nothing here says "no errors" for it. */
function sentence(row: api.LanguageRow, fresh: api.LanguageReport | null): string {
  const server = row.server ?? "";
  switch (row.state) {
    case "absent":
      return t("lsp.absent", { why: row.why ?? "" });
    case "unproven":
      return row.why ?? "";
    case "off":
      return `${t("lsp.off", { server })}${row.why ? ` ${row.why}` : ""}`;
    case "idle":
      return t("lsp.idle", { server });
    case "starting":
      return t("lsp.starting", { server });
    case "stopped":
      return t("lsp.stopped", { server, why: row.why ?? "" });
    default: {
      const busy = row.busy === null ? "" : ` ${t("lsp.busy", { what: row.busy })}`;
      if (fresh === null) return t("lsp.waiting", { server }) + busy;
      const count = (severity: api.LanguageProblem["severity"]) =>
        fresh.problems.filter((p) => p.severity === severity).length;
      const errors = count("error");
      const warnings = count("warning");
      const notes = fresh.problems.length - errors - warnings;
      const said =
        fresh.problems.length === 0
          ? // While it is still reading the project, an empty list is not an answer yet.
            // Nor is one that may be about an earlier text.
            t(row.busy === null && !fresh.unnumbered ? "lsp.nothing" : "lsp.nothingYet", { server })
          : t("lsp.counts", { server, errors, warnings, notes }) +
            (fresh.more > 0 ? ` ${t("lsp.list.more", { n: fresh.more })}` : "");
      return said + busy + (fresh.unnumbered ? ` ${t("lsp.unnumbered")}` : "");
    }
  }
}

function Bar({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label={t("lsp.label")}
      data-testid="lsp-bar"
      className="flex max-h-[34vh] min-w-0 flex-none flex-col gap-2 overflow-auto border-t px-3 py-2 text-xs text-muted-foreground"
    >
      {children}
    </section>
  );
}

function Parts({ parts, draw }: { parts: api.LanguagePart[]; draw: (blocks: MdBlock[]) => ReactNode }) {
  return (
    <>
      {parts.map((part, i) =>
        part.markdown ? (
          <div key={i} className="flex min-w-0 flex-col gap-2">
            {draw(parseMarkdown(part.text))}
          </div>
        ) : (
          <pre key={i} className="m-0 font-mono text-sm break-words whitespace-pre-wrap text-foreground">
            {part.text}
          </pre>
        ),
      )}
    </>
  );
}

/** Everything a yes covers, on screen before the yes. */
function Consent({
  offer,
  server,
  yes,
  no,
}: {
  offer: api.LanguageOffer;
  server: string;
  yes: () => void;
  no: () => void;
}) {
  const fact = (label: string, value: string) => (
    <>
      <dt>{label}</dt>
      <dd className="m-0 font-mono break-all text-foreground select-text">{value}</dd>
    </>
  );
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-md border p-3 text-foreground" data-testid="lsp-consent">
      <p className="m-0">{t("lsp.consent.what", { server })}</p>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-muted-foreground">
        {fact(t("lsp.consent.program"), offer.program)}
        {offer.real !== null && fact(t("lsp.consent.real"), offer.real)}
        {fact(t("lsp.consent.args"), offer.args.length === 0 ? t("lsp.consent.noArgs") : offer.args.join(" "))}
        {fact(t("lsp.consent.folder"), offer.folder)}
      </dl>
      <p className="m-0">
        {offer.does} {t("lsp.consent.can")}
      </p>
      <div className="flex gap-2">
        <Button size="xs" data-testid="lsp-yes" onClick={yes}>
          {t("lsp.consent.yes")}
        </Button>
        <Button size="xs" variant="outline" data-testid="lsp-no" onClick={no}>
          {t("lsp.consent.no")}
        </Button>
      </div>
    </div>
  );
}
