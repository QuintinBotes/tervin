/**
 * The folder of a shell kept on a host, read only (spec 057, slice 2): its files, what Git there
 * reports, and a search, in the columns that otherwise show this Mac.
 *
 * It stands in for `children` only after a press, and the first press since Tervin started shows
 * every script that can be sent. Each row and button after that is one read and one connection.
 * Nothing here writes, and no path in it is given to anything that opens one on this Mac.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Literal, Runs } from "@/design/tervin/Literal";
import * as api from "../lib/api";
import { focusedHost, focusedKept, heardAt } from "../lib/hostpane";
import { drawHost, heldFor, holdHost, readHost, useHostRead, type HostHeld, type HostView } from "../lib/hostread";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { Chevron, TREE_ROW, TreeMark } from "./FileExplorer";
import { RepositoryState, type StageGroup } from "./GitPanel";

const PRE = "m-0 max-h-60 overflow-auto rounded-md border p-2 font-mono whitespace-pre-wrap [overflow-wrap:anywhere] select-text";
/** Two names that differ in a space are two names. */
const KEEP = { whiteSpace: "pre" } as const;
const QUIET = "px-4 py-3 text-xs text-pretty text-muted-foreground";

const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

export function HostProject({ view, children }: { view: HostView; children: ReactNode }) {
  const host = useWorkspace(focusedHost);
  const session = useWorkspace(focusedKept);
  const held = useHostRead((all) => (session ? heldFor(all, session) : null));
  const mac = !host || !session || !held || held.at === "mac";
  return (
    <>
      {/* Hidden and not taken away, so that this Mac's tree is as it was left. */}
      <div style={{ display: mac ? "contents" : "none" }}>{children}</div>
      {!mac && (
        <section
          key={session}
          aria-label={t("hostRead.sheet", { host })}
          data-testid={`host-project-${view}`}
          className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-auto bg-background text-foreground"
        >
          {held.at === "sheet" ? (
            <ReadSheet
              key={session}
              session={session}
              host={host}
              why={held.problem}
              back={t("hostRead.back")}
              onBack={() => holdHost(session, { at: "mac" })}
              onYes={(agreement, pressed) => {
                drawHost(session, agreement);
                if (!pressed) return;
                const { view } = heldFor(useHostRead.getState(), session);
                void (view === "changes" ? readStatus(session, host) : readFolder(session, host, ""));
              }}
            />
          ) : <Host session={session} host={host} held={held} />}
        </section>
      )}
    </>
  );
}

/**
 * Every script a read there can send, and the yes. `onYes` is called at once where the yes was given
 * since Tervin started, and then nothing was pressed.
 */
export function ReadSheet({ session, host, why, back, onYes, onBack }: {
  session: string;
  host: string;
  why: string | null;
  /** The way out, in words. */
  back: string;
  onYes: (agreement: string, pressed: boolean) => void;
  onBack: () => void;
}) {
  const [sheet, setSheet] = useState<api.HostReadSheet | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const gone = useRef(false);
  const yes = useRef(onYes);
  yes.current = onYes;

  // Local: it reads this Mac's ssh config and reaches no host.
  useEffect(() => {
    gone.current = false;
    let old = false;
    api.remoteReadSheet(session).then(
      ([shown, agreed]) => {
        if (old) return;
        if (agreed) yes.current(agreed, false);
        else setSheet(shown);
      },
      (e) => !old && setProblem(describeError(e)),
    );
    return () => {
      old = true;
      gone.current = true;
    };
  }, [session]);

  async function agree(shown: api.HostReadSheet) {
    try {
      const agreement = await api.remoteReadAgree(shown);
      // The person went back to this Mac, or on to another pane, while it was checked.
      if (gone.current) return;
      yes.current(agreement, true);
    } catch (e) {
      setSheet(null);
      setProblem(describeError(e));
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-2 px-4 py-3 text-xs" data-testid="host-read-sheet">
      <span className="text-sm font-medium">{t("hostRead.sheet", { host })}</span>
      {problem ? (
        <p role="alert" className="m-0 text-pretty text-destructive [overflow-wrap:anywhere]">{problem}</p>
      ) : (
        !sheet && <p role="status" className="m-0 text-muted-foreground">{t("hostRead.sheet.asking")}</p>
      )}
      {why && !problem && (
        <p role="alert" className="m-0 text-pretty text-destructive [overflow-wrap:anywhere]">{why}</p>
      )}
      {sheet && (
        <>
          {sheet.crosses.map((line) => (
            <p key={line} className="m-0 text-pretty [overflow-wrap:anywhere]">{line}</p>
          ))}
          <dl className="m-0 flex flex-col gap-1 [&_dd]:m-0 [&_dd]:font-mono [&_dd]:[overflow-wrap:anywhere] [&_dt]:text-muted-foreground">
            <dt>{t("hostRead.folder")}</dt>
            <dd><Literal text={sheet.folder} /></dd>
            <dt>{t("keptShell.reaches")}</dt>
            <dd>{sheet.resolved}</dd>
            <dt>{t("keptShell.key")}</dt>
            <dd>{sheet.hostKeys.join("\n")}</dd>
            <dt>{t("keptShell.options")}</dt>
            <dd>{sheet.options}</dd>
            <dt>{t("keptShell.runs")}</dt>
            <dd>{sheet.commandLine}</dd>
          </dl>
          <span className="text-muted-foreground">{t("hostRead.start")}</span>
          <pre className={PRE}>{sheet.start}</pre>
          {sheet.reads.map((read) => (
            <div key={read.what} className="flex min-w-0 flex-col gap-1">
              <span className="text-muted-foreground">{read.what}</span>
              <pre className={PRE}>{read.script}</pre>
            </div>
          ))}
          <p className="m-0 text-pretty">{t("hostRead.agree", { host })}</p>
        </>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="xs" variant="outline" onClick={onBack}>
          {back}
        </Button>
        {sheet && <Button size="xs" onClick={() => void agree(sheet)}>{t("hostRead.press")}</Button>}
      </div>
    </div>
  );
}

async function readFolder(session: string, host: string, path: string) {
  const answer = await readHost(session, host, { kind: "folder", path });
  if (!answer) return;
  const { folders, open } = heldFor(useHostRead.getState(), session);
  holdHost(session, {
    folders: { ...folders, [path]: answer },
    open: path && !open.includes(path) ? [...open, path] : open,
  });
}

async function readStatus(session: string, host: string) {
  const status = await readHost(session, host, { kind: "status" });
  if (status) holdHost(session, { status });
}

async function openThere(session: string, host: string, title: string, ask: api.HostAsk, line: number | null = null) {
  const answer = await readHost(session, host, ask);
  // It takes the keyboard, so it does not open over a pane the person has gone on to, or this Mac.
  const here = focusedKept(useWorkspace.getState()) === session && heldFor(useHostRead.getState(), session).at === "host";
  if (answer && here) {
    useWorkspace.setState({ hostText: { session, host, title, answer, line } });
  }
}

const VIEWS = ["files", "changes", "search"] as const;

function Host({ session, host, held }: { session: string; host: string; held: HostHeld }) {
  const answer = { files: held.folders[""], changes: held.status, search: held.hits }[held.view];
  return (
    <>
      <div className="flex min-w-0 flex-none flex-wrap items-center gap-1 border-b px-4 py-2">
        {VIEWS.map((view) => (
          <Button
            key={view}
            size="xs"
            variant={held.view === view ? "secondary" : "ghost"}
            aria-pressed={held.view === view}
            onClick={() => holdHost(session, { view, problem: null })}
          >
            {t(`hostRead.${view}`)}
          </Button>
        ))}
        <span className="min-w-0 flex-1" />
        <Button size="xs" variant="outline" onClick={() => holdHost(session, { at: "mac" })}>
          {t("hostRead.back")}
        </Button>
      </div>
      <p role="status" className="m-0 flex-none border-b px-4 py-2 text-xs text-pretty" data-testid="host-read-says">
        {held.busy
          ? t("hostRead.asking", { host })
          : answer
            ? t("hostRead.says", { host, at: heardAt(answer.at) })
            : host}
      </p>
      {held.problem && (
        <p role="alert" className="m-0 flex-none px-4 py-2 text-xs text-pretty text-destructive [overflow-wrap:anywhere]">
          {held.problem}
        </p>
      )}
      {held.view === "files" && <Files session={session} host={host} held={held} />}
      {held.view === "changes" && <Changes session={session} host={host} held={held} />}
      {held.view === "search" && <Search session={session} host={host} held={held} />}
    </>
  );
}

type Part = { session: string; host: string; held: HostHeld };

export function HostNotes({ answer }: { answer: api.HostReadAnswer }) {
  return answer.notes.map((note) => (
    <p key={note} className="m-0 px-4 py-1 text-xs text-pretty [overflow-wrap:anywhere]" data-testid="host-read-note">
      {note}
    </p>
  ));
}

/** The one control that reads a whole view. */
function ReadAgain({ again, first, onPress }: { again: boolean; first: string; onPress: () => void }) {
  return (
    <div className="flex-none px-4 py-2">
      <Button size="xs" variant="outline" onClick={onPress}>
        {again ? t("hostRead.again") : first}
      </Button>
    </div>
  );
}

function Files({ session, host, held }: Part) {
  const rows: ReactNode[] = [];
  const walk = (folder: string, depth: number) => {
    const answer = held.folders[folder];
    if (answer?.found.kind !== "folder") return;
    for (const entry of answer.found.entries) {
      const path = join(folder, entry.name);
      const open = entry.is_dir && held.open.includes(path);
      const press = () => {
        if (!entry.opens) return;
        if (!entry.is_dir) return void openThere(session, host, path, { kind: "file", path });
        if (open) holdHost(session, { open: held.open.filter((one) => one !== path) });
        else void readFolder(session, host, path);
      };
      rows.push(
        <div
          key={path}
          role="treeitem"
          aria-level={depth + 1}
          aria-expanded={entry.is_dir ? open : undefined}
          aria-disabled={!entry.opens || undefined}
          aria-selected={false}
          tabIndex={0}
          className={TREE_ROW}
          style={{ paddingLeft: 14 + depth * 10 }}
          onClick={press}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            press();
          }}
        >
          <span className="flex w-2.5 flex-none">{entry.is_dir && <Chevron open={open} />}</span>
          <TreeMark isDir={entry.is_dir} open={open} />
          <span className="min-w-0 flex-1 truncate font-mono text-xs" style={KEEP}><Runs text={entry.name} /></span>
          {entry.symlink && <span className="flex-none text-xs text-muted-foreground">{t("hostRead.link")}</span>}
          {!entry.opens && <span className="flex-none text-xs text-muted-foreground">{t("hostRead.unopened")}</span>}
        </div>,
      );
      if (open) walk(path, depth + 1);
    }
    if (answer.found.entries.length === 0) {
      rows.push(<p key={`${folder}/`} className={QUIET}>{t("hostRead.emptyFolder")}</p>);
    }
    if (answer.notes.length > 0) rows.push(<HostNotes key={`${folder}//`} answer={answer} />);
  };
  walk("", 0);
  return (
    <>
      <ReadAgain
        again={!!held.folders[""]}
        first={t("hostRead.readFolder")}
        onPress={() => {
          // What was listed under it is as old as it was.
          holdHost(session, { open: [] });
          void readFolder(session, host, "");
        }}
      />
      <div role="tree" aria-label={t("hostRead.sheet", { host })}>{rows}</div>
    </>
  );
}

function Changes({ session, host, held }: Part) {
  const found = held.status?.found;
  const [said, setSaid] = useState<string | null>(null);

  function open(file: api.FileStatus, group: StageGroup, prefix: string) {
    setSaid(null);
    if (file.stage !== "untracked") {
      const ask = { kind: "diff", path: file.path, from: file.original_path, staged: group === "staged" } as const;
      return void openThere(session, host, `${t(`gitPanel.${group}`)}: ${file.path}`, ask);
    }
    // Git has nothing to compare it with, so it is read as the file it is.
    if (file.path.endsWith("/")) return setSaid(t("hostRead.untrackedFolder"));
    if (!file.path.startsWith(prefix)) return setSaid(t("hostRead.outside", { folder: prefix }));
    void openThere(session, host, file.path, { kind: "file", path: file.path.slice(prefix.length) });
  }

  return (
    <>
      <ReadAgain again={!!found} first={t("hostRead.readStatus")} onPress={() => void readStatus(session, host)} />
      {said && <p role="alert" className="m-0 px-4 py-1 text-xs text-pretty">{said}</p>}
      {held.status && found?.kind === "status" && (
        <>
          <HostNotes answer={held.status} />
          <RepositoryState git={found.status} onOpen={(file, group) => open(file, group, found.prefix)} />
          {found.status.files.length === 0 && held.status.notes.length === 0 && <p className={QUIET}>{t("hostRead.clean")}</p>}
        </>
      )}
    </>
  );
}

function Search({ session, host, held }: Part) {
  const [words, setWords] = useState("");
  const found = held.hits?.found;

  async function search(kind: "text" | "names") {
    if (!words.trim()) return;
    const hits = await readHost(session, host, { kind, words });
    if (hits) holdHost(session, { hits });
  }

  return (
    <>
      <form
        className="flex min-w-0 flex-none flex-wrap items-center gap-2 px-4 py-2"
        onSubmit={(e) => {
          e.preventDefault();
          void search("text");
        }}
      >
        <Input
          aria-label={t("hostRead.words", { host })}
          placeholder={t("hostRead.words", { host })}
          value={words}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          className="min-w-0 flex-1 basis-32 font-mono text-xs"
          onChange={(e) => setWords(e.target.value)}
        />
        <Button type="submit" size="xs" variant="outline">{t("hostRead.inText")}</Button>
        <Button type="button" size="xs" variant="outline" onClick={() => void search("names")}>{t("hostRead.inNames")}</Button>
      </form>
      {held.hits && found?.kind === "hits" && (
        <>
          <HostNotes answer={held.hits} />
          {/* An answer that is a part of one says nothing of the rest. */}
          {found.hits.length === 0 && held.hits.notes.length === 0 && <p className={QUIET}>{t("hostRead.none", { host })}</p>}
          {found.hits.map((hit, i) => (
            <button
              key={i}
              type="button"
              aria-disabled={!hit.opens || undefined}
              className="flex w-full min-w-0 cursor-pointer flex-col px-4 py-1 text-left font-mono text-xs hover:bg-accent focus-visible:bg-accent"
              onClick={() => hit.opens && void openThere(session, host, hit.path, { kind: "file", path: hit.path }, hit.line)}
            >
              <span className="[overflow-wrap:anywhere]">
                <Literal text={hit.path} />
                {hit.line !== null && `:${hit.line}`}
                {!hit.opens && ` (${t("hostRead.unopened")})`}
              </span>
              {hit.text !== null && (
                <span className="truncate text-muted-foreground" style={KEEP}><Runs text={hit.text.trim()} /></span>
              )}
            </button>
          ))}
        </>
      )}
    </>
  );
}
