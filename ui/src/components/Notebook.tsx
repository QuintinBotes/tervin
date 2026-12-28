/**
 * Notebooks: a project's prose with runnable commands in it.
 *
 * A notebook is a markdown file in `.tervin/notebooks/` — "how you get a database
 * running here", written down beside the code it is about, with the commands in it
 * runnable rather than copied out of a paragraph. `block-engine`'s `notebook.rs` owns the
 * format; this is the surface.
 *
 * ## What is in the file, and what is not
 *
 * A run leaves a Block, and the notebook records a *reference* to it: the id, the exit
 * code, the time, and the command as submitted. Never the output. Command output
 * routinely carries a token, an internal hostname or somebody's home directory, and this
 * file is committed — so what a run printed stays in the Blocks store, which keeps a Block
 * for as long as the database exists, and the panel resolves the reference when the
 * document is opened.
 *
 * That resolution has three outcomes and they are three different sentences. The Block is
 * here, and what is shown is the Block's. The reference is here and the Block is not,
 * which is *recorded* rather than never run — and deliberately not called "aged out",
 * because the retention window never prunes a Block: the reference arrived with a pull
 * from another machine, or this database was replaced, or the Block's write failed, and
 * those are indistinguishable from here. Or there is no reference at all, which is a cell
 * nobody has run.
 *
 * ## Nothing is written until somebody saves
 *
 * Running a cell does not touch the file. The reference it produces is held here and the
 * header says so, because a product that edited a committed file behind its author turns
 * a reviewable artefact into one with two authors. The same goes for prose: this panel
 * writes exactly once, through Save.
 *
 * ## The gate is the host's, and it applies to a file Tervin just wrote
 *
 * `notebook_plan` refuses until this project's `.tervin/` has been read and enabled, and
 * again after any of it changes — which includes a notebook saved a moment ago. That
 * reads as friction and is the rule working: consent is to bytes, and a route by which
 * writing a file inherited an approval would be a route by which anything that can write
 * one inherits it.
 *
 * ## Export is a file, and it is the one place output is written into a document
 *
 * Warp's notebook has a share-as-a-link half and Tervin refuses it permanently, so the
 * control here reads "Export to a file" and what comes back is the path that was
 * written. Exporting is also the one route by which what a run printed ends up inside a
 * document, which is why that is a control of its own, off unless it is turned on, with
 * the sentence saying what output routinely carries beside it.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { save as chooseDestination } from "@tauri-apps/plugin-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CommandDialog } from "@/components/ui/command";
import * as api from "../lib/api";
import { covering, mayCopy } from "../lib/cover";
import { CoveredText } from "../design/tervin/Covered";
import { parseMarkdown, type MdTarget } from "../lib/markdown";
import { describeError, errorCode, useWorkspace } from "../lib/store";
import { formatRunDuration } from "../lib/runrecord";
import {
  describeStepRun,
  livePorts,
  startStepRun,
  type StepRun,
  type StepRunHandle,
} from "../lib/steprunner";
import { MarkdownBlocks, followTarget } from "./MarkdownView";
import { holdUnsaved } from "./drafts";
import { paneObservability, stepPaneAccess } from "./TerminalPane";

/** A notebook as this panel holds it: the file, plus anything not in it yet. */
interface Open {
  /** The handle every command takes, relative to `.tervin/`. */
  path: string;
  /** What the file held when it was last read or written. Null before the first read. */
  file: api.NotebookView | null;
  /** The working copy. Equal to the file's segments until something is changed here. */
  segments: api.NotebookSegment[];
  /** Whether the working copy has anything the file does not. */
  dirty: boolean;
}

export function Notebook() {
  const s = useWorkspace();
  const [list, setList] = useState<api.NotebookList | null>(null);
  const [open, drawOpen] = useState<Open | null>(null);
  /**
   * What `open` is now, for an answer that arrives later.
   *
   * A save and a run both outlive the render that started them, and the `open` they closed
   * over is the document as it was then.
   */
  const opened = useRef<Open | null>(null);
  const setOpen = useCallback((next: Open | null) => {
    opened.current = next;
    drawOpen(next);
  }, []);
  /**
   * The saves the host has not answered, by path: what was submitted, and when it is over.
   *
   * One for each notebook at most. A second would have to name the text the first is still
   * writing as the old text, and be refused as stale over this panel's own save (#246).
   */
  const saving = useRef(new Map<string, { submitted: Open; over: Promise<unknown> }>());
  /** The same paths, for the Save buttons. */
  const [savingPaths, setSavingPaths] = useState<string[]>([]);
  /** Counts the documents asked for, so that only the last one asked for is opened. */
  const asked = useRef(0);
  const [editing, setEditing] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** What the last export wrote, or why it did not. Cleared when another one starts. */
  const [exported, setExported] = useState<string | null>(null);
  /** The run this panel started, so a run somebody else started is not drawn as ours. */
  const [runId, setRunId] = useState<string | null>(null);
  /**
   * Which cell that run is for.
   *
   * Held rather than worked out from the command, because a notebook may hold the same
   * command twice — `make test` in two places is an ordinary document — and a run
   * recorded against the wrong one of them would be a reference nobody could correct.
   */
  const [runCell, setRunCell] = useState<number | null>(null);
  const handle = useRef<StepRunHandle | null>(null);

  const close = () => s.setNotebooksOpen(false);

  /** Read the listing. On open, and again after a save adds a file to it. */
  const reload = useCallback(async () => {
    try {
      setList(await api.notebooks());
    } catch (e) {
      s.pushNotice(describeError(e));
    }
  }, [s]);

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Nothing is on screen once the panel is closed, so a refusal still to come goes to the rail.
  useEffect(
    () => () => {
      opened.current = null;
    },
    [],
  );

  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  const paneId = tab?.activePaneId ?? null;
  const run = runId && s.stepRun?.id === runId ? s.stepRun : null;
  /**
   * A sequence anywhere in the workspace that has not finished.
   *
   * `stepRun` is a single slot, so a second run would overwrite the first one's progress
   * and every sentence about either would be about whichever reported last. This is the
   * same guard `Workflows` keeps and for the same reason.
   */
  const unsaved = open?.dirty ? open.path : null;
  useEffect(() => (unsaved === null ? undefined : holdUnsaved(unsaved)), [unsaved]);
  const inFlight = s.stepRun && s.stepRun.outcome === null ? s.stepRun : null;

  const show = useCallback(async (path: string) => {
    setRefusal(null);
    setEditing(false);
    // The run belonged to the document being left. Kept, its cell number would be read
    // against the new one — an in-flight marker and a Cancel button on whichever cell of
    // this document happens to share the index. The run itself carries on; the rail is
    // where it reports, which is what makes leaving the panel a normal thing to do.
    setRunId(null);
    setRunCell(null);
    const ask = ++asked.current;
    const running = saving.current.get(path);
    if (running) {
      // Read now, the file may still be the one the save is replacing, and a change made to
      // that copy could not be saved.
      setOpen(null);
      setRefusal(`${path} is still being saved. It opens when that is done.`);
      await running.over;
      if (ask !== asked.current) return;
      setRefusal(null);
    }
    try {
      const file = await api.notebookOpen(path);
      if (ask !== asked.current) return;
      setOpen({ path, file, segments: file.segments, dirty: false });
    } catch (e) {
      if (ask === asked.current) setRefusal(describeError(e));
    }
  }, [setOpen]);

  /**
   * The notebook the palette named, opened once the listing has been read.
   *
   * Reading is what this does, and reading is ungated — so unlike a workflow there is no
   * consent to check on the way in. A path that has left the repository since the palette
   * drew its row is not filtered out here either: `notebook_open` refuses it by name, and
   * the host's own sentence is a better answer than a second one written here.
   *
   * Taken rather than remembered, for the reason `Workflows` gives: clearing the request
   * is what lets Back reach the list, and what lets a palette opened over this panel name
   * another document and be answered rather than silently ignored.
   */
  useEffect(() => {
    const path = s.notebookFocus;
    if (!list || !path) return;
    s.setNotebooksOpen(true, null);
    void show(path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, s.notebookFocus]);

  /**
   * Write the working copy, and take what the file then holds as the truth.
   *
   * Except for what was changed here while the save ran, which the file does not have
   * (#873): that stays, unsaved, on top of the file as it now is.
   */
  const save = useCallback(
    async (current: Open) => {
      const { path } = current;
      if (saving.current.has(path)) return null;
      setRefusal(null);
      const write = async () => {
        try {
          // What the file held when this copy was read: a file changed since is refused
          // rather than replaced (#246).
          const file = await api.notebookSave(
            path,
            { segments: current.segments },
            current.file?.text ?? null,
          );
          const now = opened.current;
          if (now?.path === path) {
            if (JSON.stringify(now.segments) === JSON.stringify(current.segments)) {
              setOpen({ path, file, segments: file.segments, dirty: false });
              setEditing(false);
            } else {
              const segments = withWrittenRuns(now.segments, current.segments, file.segments);
              setOpen({ path, file, segments, dirty: true });
            }
          }
          return file;
        } catch (e) {
          // Every refusal this raises — a path that is not a notebook path, too many cells,
          // too large — is about the document that was saved, so it belongs on that document
          // while it is on screen, and on the rail by name once it is not.
          if (opened.current?.path === path) setRefusal(describeError(e));
          else useWorkspace.getState().pushNotice(`${path}: ${describeError(e)}`);
          return null;
        }
      };
      const over = write();
      saving.current.set(path, { submitted: current, over });
      setSavingPaths([...saving.current.keys()]);
      const file = await over;
      saving.current.delete(path);
      setSavingPaths([...saving.current.keys()]);
      if (file) await reload();
      return file;
    },
    [reload, setOpen],
  );

  /**
   * Write one notebook to a file the user names, with or without what its runs printed.
   *
   * The host reads the file rather than taking the document from here, so what is
   * exported is what is on disk — which is why the panel says so when there is anything
   * unsaved, instead of writing out a version of the notebook nobody has saved.
   */
  const exportToFile = useCallback(async (current: Open, includeOutput: boolean) => {
    setExported(null);
    try {
      const destination = await chooseDestination({
        defaultPath: basename(current.path),
        filters: [{ name: "Markdown", extensions: ["md"] }],
      });
      // Null is the dialog being dismissed, which is not an error and gets no message.
      if (typeof destination !== "string") return;
      if (includeOutput && covering()) {
        // Read here only to ask about it; the host writes the file from the store.
        const runs = (current.file?.segments ?? []).flatMap((s) => (s.kind === "cell" ? s.evidence : []));
        const printed = await Promise.all(
          runs.filter((run) => run.kind === "block").map((run) => api.blockOutput(run.block_id)),
        );
        if (!(await mayCopy([...runs.map((run) => run.command), ...printed].join("\n")))) return;
      }
      const written = await api.notebookExport(current.path, destination, includeOutput);
      // The path the host used, not the one that went in: a `~/` is expanded on that
      // side, and a sentence naming a path nothing wrote to is a sentence that is wrong.
      let said = `Wrote ${written.bytes.toLocaleString()} bytes to ${written.path}.`;
      if (includeOutput) {
        // The counts are said rather than implied, because "with output" and "there was
        // no output to put in it" produce the same file and are not the same fact.
        said +=
          written.runs_written === 0
            ? " No run's output went into it."
            : ` What ${written.runs_written} run${written.runs_written === 1 ? "" : "s"} printed is in the file.`;
        if (written.runs_unresolved > 0) {
          // Counted rather than left out: a run whose Block this machine no longer has is
          // named in the file too, so the two cannot disagree about how many there were.
          said += ` ${written.runs_unresolved} recorded run${written.runs_unresolved === 1 ? " is" : "s are"} named in it with no output, because this machine does not have what ${written.runs_unresolved === 1 ? "it" : "they"} printed.`;
        }
      }
      setExported(said);
    } catch (e) {
      setExported(describeError(e));
    }
  }, []);

  /** Run one cell: the host renders the line, `steprunner` gates it and submits it. */
  const runOne = useCallback(
    async (current: Open, index: number) => {
      setRefusal(null);
      if (!paneId) {
        setRefusal("There is no pane to run a cell in.");
        return;
      }
      let plan: api.NotebookPlan;
      try {
        plan = await api.notebookPlan(current.path, index);
      } catch (e) {
        // `workspace_not_enabled` has a route, and `no_such_cell` and `no_such_notebook`
        // both mean this document is not what is on disk; all three are answerable here
        // rather than on the rail.
        const code = errorCode(e);
        if (
          code === "workspace_not_enabled" ||
          code === "no_such_cell" ||
          code === "no_such_notebook"
        ) {
          setRefusal(describeError(e));
        } else {
          s.pushNotice(describeError(e));
        }
        return;
      }

      // The host plans from the file and this panel is showing a copy of it, so the two
      // can differ: an editor, another window, a pull, or an edit here that was never
      // saved. Submitting the file's line while the screen shows another would be the
      // one thing this surface must never do — it is allowed to press Return precisely
      // because what it runs is what was read.
      const shown = current.segments.find(
        (segment) => segment.kind === "cell" && segment.index === index,
      );
      if (shown?.kind === "cell" && shown.command !== plan.command) {
        setRefusal(
          `This cell reads “${shown.command}” here and the file now holds ` +
            `“${plan.command}”. Nothing was submitted. Save this notebook, or open it ` +
            `again to see what is in the file.`,
        );
        return;
      }

      setRunCell(index);
      const started = startStepRun(
        {
          name: plan.name,
          paneId,
          cwd: s.panes[paneId]?.cwd ?? null,
          steps: [{ name: null, command: plan.command }],
        },
        livePorts(stepPaneAccess),
      );
      handle.current = started;
      setRunId(started.id);

      void started.outcome.then(() => {
        const finished = useWorkspace.getState().stepRun;
        if (!finished || finished.id !== started.id) return;
        // Said once on the rail as well, because a run outlives the panel: starting one
        // and going to watch the pane is the ordinary way to use this.
        useWorkspace.getState().pushNotice(describeStepRun(finished));
        const record = finished.done[0];
        if (!record) return;
        // Held rather than written. A reference the panel invented is not in the file
        // until somebody saves, and the header says so.
        //
        // Against the document the run was started from, and no other. A run outlives
        // the screen that started it — pressing Notebooks and opening another file is
        // the ordinary way to wait for a slow one — and matching on the cell index
        // alone would attach this Block's id, time and command to whatever document is
        // open when it finishes, mark that document dirty, and offer to commit a run
        // that file never had. That is the quiet falsehood `notebook.rs` says the
        // reference's `command` field exists to prevent, arrived at from the other side.
        // A record with nowhere to go is dropped: nothing was written, and the rail has
        // already said what the run did.
        const previous = opened.current;
        if (previous?.path === current.path) setOpen(withRun(previous, index, record));
      });
    },
    [paneId, s, setOpen],
  );

  return (
    <CommandDialog label="Notebooks" onClose={close} className="max-h-[78vh] w-[860px]">
      <div className="flex h-10 flex-none items-center gap-2.5 border-b px-4">
        <span className="text-xs font-medium text-muted-foreground">Notebooks</span>
        <span className="text-xs text-muted-foreground min-w-0 overflow-hidden text-ellipsis whitespace-nowrap min-h-0 flex-1" title={list?.project_root}>
          {open
            ? `${open.path}${open.dirty ? " · unsaved" : ""}`
            : list
              ? `.tervin/notebooks/ in ${list.project_root}`
              : "Reading .tervin/…"}
        </span>
        {open && (
          <Button
            variant="ghost" size="sm"
            data-testid="notebook-back"
            onClick={() => {
              asked.current += 1;
              setOpen(null);
              setEditing(false);
              setRefusal(null);
              // Both halves of "this panel is showing a run". `runCell` left behind
              // would paint the next document's cell of that number as in flight.
              setRunId(null);
              setRunCell(null);
            }}
          >
            Notebooks
          </Button>
        )}
        <Button variant="ghost" size="sm" data-testid="notebooks-close" onClick={close}>
          Close
        </Button>
      </div>

      {refusal && (
        <div
          className="text-xs text-foreground py-1.5 px-2.5 text-pretty"
          data-testid="notebook-refusal"
        >
          {refusal}
        </div>
      )}

      {exported && (
        // The path, in full and selectable: it is the whole answer to "where did it
        // go", and there is no second place to look it up.
        <div
          className="text-xs text-muted-foreground select-text py-1.5 px-2.5 text-pretty"
          data-testid="notebook-export-result"
        >
          {exported}
        </div>
      )}

      {open === null ? (
        <ListView
          list={list}
          onOpen={(path) => void show(path)}
          onCreate={(name) => void create(name)}
        />
      ) : editing ? (
        <EditView
          open={open}
          saving={savingPaths.includes(open.path)}
          onChange={(segments) => setOpen({ ...open, segments, dirty: true })}
          onCancel={() => {
            // Back to the file, which is the only thing that was ever true. During a save
            // that is what was submitted, since the file is about to hold it.
            setEditing(false);
            setRefusal(null);
            const running = saving.current.get(open.path);
            if (running) setOpen(running.submitted);
            else if (open.file) setOpen({ ...open, segments: open.file.segments, dirty: false });
          }}
          onSave={() => void save(open)}
        />
      ) : (
        <ReadView
          open={open}
          saving={savingPaths.includes(open.path)}
          run={run}
          runCell={runCell}
          inFlight={inFlight}
          paneId={paneId}
          onEdit={() => setEditing(true)}
          onSave={() => void save(open)}
          onExport={(includeOutput) => void exportToFile(open, includeOutput)}
          onRun={(index) => void runOne(open, index)}
          onCancelRun={() => handle.current?.cancel()}
          onFollow={(target) =>
            // The document's own path, absolute where the host can be asked about it:
            // a relative link in a notebook is relative to the notebook, and
            // `project_root` is the only thing here that says where that is. A
            // `~/` prefix is the host's to expand, which it already does.
            void followTarget(target, `${list?.project_root ?? "."}/.tervin/${open.path}`, {
              notice: (message) => useWorkspace.getState().pushNotice(message),
              // A link out of a notebook opens the document viewer, which is the one
              // place a markdown file is read. This panel is about one file.
              open: (path) => useWorkspace.getState().setMarkdownFile(path),
              scrollTo: () => {},
            })
          }
        />
      )}
    </CommandDialog>
  );

  /** Create a notebook, which is writing the file: it is in the listing from then on. */
  async function create(name: string) {
    const path = `notebooks/${name.trim().endsWith(".md") ? name.trim() : `${name.trim()}.md`}`;
    asked.current += 1;
    // Its answer would be taken for this one's, and the file it is writing is not this one.
    if (saving.current.has(path)) {
      setRefusal(`${path} is still being saved, so no notebook of that name was created.`);
      return;
    }
    const draft: Open = {
      path,
      file: null,
      // A heading, because a notebook with no title is listed by its file name and the
      // first thing anybody does is give it one.
      segments: [{ kind: "prose", text: `# ${name.trim()}\n` }],
      dirty: true,
    };
    setOpen(draft);
    const written = await save(draft);
    // The name is the host's to accept or refuse — there is one rule for what a notebook
    // path is and it is not repeated here. A refused one leaves the draft on screen with
    // the sentence saying why, rather than a file nobody asked for.
    // Only on that file: another notebook may be on screen by now.
    if (written && opened.current?.file === written) setEditing(true);
  }
}

/** The file's own name, which is what a save dialog should open with. */
function basename(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/**
 * A copy changed during a save, with the runs that save wrote no longer drawn as unsaved.
 *
 * A submitted run the file does not hold was dropped by the per-cell cap. It goes here too,
 * because evidence is matched to the front of `runs` and a gap would shift the rest.
 */
function withWrittenRuns(
  segments: api.NotebookSegment[],
  submitted: api.NotebookSegment[],
  file: api.NotebookSegment[],
): api.NotebookSegment[] {
  const sent = new Set(
    submitted.flatMap((s) => (s.kind === "cell" ? s.runs.map((run) => run.block_id) : [])),
  );
  const written = new Map(
    file
      .flatMap((s) => (s.kind === "cell" ? s.evidence : []))
      .map((evidence) => [evidence.block_id, evidence] as const),
  );
  return segments.map((segment) => {
    if (segment.kind !== "cell") return segment;
    const runs = segment.runs.filter((run) => !sent.has(run.block_id) || written.has(run.block_id));
    return { ...segment, runs, evidence: runs.flatMap((run) => written.get(run.block_id) ?? []) };
  });
}

/** Append a run reference to one cell of the working copy. */
function withRun(
  open: Open,
  index: number,
  record: { blockId: string; command: string; status: string; exitCode: number | null; startedAt: string },
): Open {
  const segments = open.segments.map((segment) => {
    if (segment.kind !== "cell" || segment.index !== index) return segment;
    return {
      ...segment,
      runs: [
        ...segment.runs,
        {
          block_id: record.blockId,
          at: record.startedAt,
          exit_code: record.exitCode,
          status: record.status,
          // As submitted, which is not the cell's text when the approval sheet edited it.
          command: record.command,
          unrecognised: [],
        },
      ],
    };
  });
  return { ...open, segments, dirty: true };
}

/** Every notebook in the directory, and the way to start one. */
function ListView({
  list,
  onOpen,
  onCreate,
}: {
  list: api.NotebookList | null;
  onOpen: (path: string) => void;
  onCreate: (name: string) => void;
}) {
  const [name, setName] = useState("");
  if (!list) return <div data-slot="empty" className="p-6 text-sm text-muted-foreground max-w-[62ch]">Reading this project's notebooks…</div>;

  return (
    <>
      <div className="min-h-0 min-w-0 flex-1 overflow-auto">
        {list.notebooks.length === 0 && list.problems.length === 0 && (
          <div data-slot="empty" className="p-6 text-sm text-muted-foreground max-w-[62ch]" data-testid="notebooks-empty">
            This project has no notebooks. <strong>New notebook</strong> below writes one:
            a markdown file in <code>.tervin/notebooks/</code>, committed to the
            repository, holding prose and command cells that run one at a time.
          </div>
        )}

        {list.notebooks.map((notebook) => (
          <div
            key={notebook.path}
            data-testid="notebook-row"
            className="flex min-w-0 cursor-pointer flex-col gap-0.5 px-2.5 py-1.5 outline-none hover:bg-accent focus-visible:bg-accent"
            role="button"
            tabIndex={0}
            onClick={() => onOpen(notebook.path)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpen(notebook.path);
              }
            }}
          >
            <div className="flex min-w-0 gap-1.5 items-baseline">
              <span className="overflow-hidden text-ellipsis whitespace-nowrap min-w-[12rem]"  title={notebook.name}>
                {notebook.name}
              </span>
              <span className="text-xs text-muted-foreground min-w-0 overflow-hidden text-ellipsis whitespace-nowrap min-h-0 flex-1">
                {notebook.path}
              </span>
              {/* Said as what it is. A cell is a command line, and "3 cells" reads as
                  three commands rather than three paragraphs. */}
              <Badge variant="outline">
                {notebook.cells} command{notebook.cells === 1 ? "" : "s"}
              </Badge>
              {notebook.runs > 0 && (
                <Badge variant="outline">
                  {notebook.runs} run{notebook.runs === 1 ? "" : "s"} recorded
                </Badge>
              )}
            </div>
          </div>
        ))}

        {list.problems.map((problem) => (
          <div
            key={problem.path}
            data-testid="notebook-problem"
            className="flex min-w-0 flex-col gap-0.5 py-1.5 px-2.5"
          >
            <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{problem.path}</span>
            <span className="text-xs text-muted-foreground select-text text-pretty">
              {problem.sentence}
            </span>
          </div>
        ))}

        {list.truncated && (
          <div className="text-xs text-muted-foreground py-1.5 px-2.5">
            Discovery stopped at its cap, so this is part of what is in there rather than
            all of it.
          </div>
        )}
      </div>

      <Footer>
        <Input
          className="min-h-0 min-w-0 flex-1"
          data-testid="notebook-new-name"
          placeholder="New notebook name"
          value={name}
          spellCheck={false}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && name.trim()) {
              e.preventDefault();
              onCreate(name);
              setName("");
            }
          }}
        />
        <Button
          variant="outline" size="sm"
          data-testid="notebook-create"
          disabled={name.trim().length === 0}
          title={name.trim().length === 0 ? "Type a name first." : undefined}
          onClick={() => {
            onCreate(name);
            setName("");
          }}
        >
          New notebook
        </Button>
      </Footer>
    </>
  );
}

/** One notebook, drawn as the document it is. */
function ReadView({
  open,
  saving,
  run,
  runCell,
  inFlight,
  paneId,
  onEdit,
  onSave,
  onExport,
  onRun,
  onCancelRun,
  onFollow,
}: {
  open: Open;
  saving: boolean;
  run: StepRun | null;
  runCell: number | null;
  inFlight: StepRun | null;
  paneId: string | null;
  onEdit: () => void;
  onSave: () => void;
  onExport: (includeOutput: boolean) => void;
  onRun: (index: number) => void;
  onCancelRun: () => void;
  onFollow: (target: MdTarget) => void;
}) {
  /**
   * Whether an export should carry what the runs printed.
   *
   * Off by default, and component state rather than the store on purpose: this is the one
   * control in the panel that decides whether a token, an internal hostname or a home
   * directory ends up in a file, and a remembered answer would make the one somebody gave
   * about one notebook the answer for the next. Reaching a second document means going
   * back to the list, which unmounts this — so the reset is structural rather than a
   * `useEffect` that has to be kept in step with what counts as a new document.
   */
  const [withOutput, setWithOutput] = useState(false);
  const readiness = paneId ? paneObservability(paneId) : ({ kind: "no-shell" } as const);
  /**
   * Why no cell can be run right now, or null.
   *
   * One sentence, said once above the document and carried on every disabled Run as its
   * title: a control that is off with no reason is the silent disabled control this
   * project treats as a defect, and the same sentence repeated under every cell is
   * noise rather than an explanation.
   */
  const blocked =
    open.file === null
      ? "This notebook has not been written yet. A cell is run as the file has it, so save it first."
      : inFlight
        ? `“${inFlight.name}” has not finished. Tervin follows one sequence at a time.`
        : readiness.kind === "no-shell"
          ? "The focused pane has no shell running, so there is nothing to submit a command to."
          : readiness.kind === "unobserved"
            ? readiness.reason
            : null;

  return (
    <>
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col select-text overflow-auto p-3 gap-3"
        data-testid="notebook-document"
      >
        {open.file?.runs_dropped ? (
          <div className="text-xs text-muted-foreground" data-testid="notebook-runs-dropped">
            {open.file.runs_dropped} older run reference
            {open.file.runs_dropped === 1 ? " was" : "s were"} dropped: a notebook keeps the
            most recent few per cell. The Blocks themselves are still in the history.
          </div>
        ) : null}

        {open.file?.problems.map((problem) => (
          <div
            key={`${problem.line}-${problem.detail}`}
            className="text-xs text-foreground text-pretty"
            data-testid="notebook-file-problem"
          >
            Line {problem.line}: {problem.detail}
          </div>
        ))}

        {blocked !== null && (
          <span className="text-xs text-foreground text-pretty" data-testid="notebook-blocked">
            {blocked}
          </span>
        )}

        {open.segments.length === 0 && (
          <div data-slot="empty" className="p-6 text-sm text-muted-foreground max-w-[62ch]" data-testid="notebook-empty">
            This notebook is empty. <strong>Edit</strong> below adds prose and command
            cells; a cell is one command, run one at a time.
          </div>
        )}

        {open.segments.map((segment, i) =>
          segment.kind === "prose" ? (
            <Prose key={`p${i}`} text={segment.text} onFollow={onFollow} />
          ) : (
            <CellView
              key={`c${segment.index}`}
              cell={segment}
              running={run !== null && run.outcome === null && segment.index === runCell}
              run={segment.index === runCell ? run : null}
              blocked={blocked}
              onRun={() => onRun(segment.index)}
              onCancel={onCancelRun}
            />
          ),
        )}
      </div>

      {/* Its own strip rather than a control in the footer: the one thing here that
          decides whether command output ends up in a file needs the sentence about what
          output carries next to it, and a footer row has no space for one. */}
      <div
        className="flex min-w-0 flex-col flex-none gap-1.5 py-1.5 px-2 border-t"
        data-testid="notebook-export-controls"
      >
        <div className="flex min-w-0 gap-2 items-center">
          <Button
            variant="outline" size="sm"
            data-testid="notebook-export"
            onClick={() => onExport(withOutput)}
            disabled={open.file === null}
            title={
              open.file === null
                ? "This notebook has not been written yet. An export is of the file, so save it first."
                : undefined
            }
          >
            Export to a file
          </Button>
          <label className="flex min-w-0 items-center gap-1.5 cursor-pointer">
            <input className="size-4 flex-none accent-primary"
              type="checkbox"
              data-testid="notebook-export-output"
              checked={withOutput}
              onChange={(e) => setWithOutput(e.target.checked)}
            />
            <span className="text-xs text-muted-foreground">Include what each run printed</span>
          </label>
        </div>
        <span className="text-xs text-muted-foreground text-pretty">
          Export writes the markdown where you point it on this machine. Nothing is sent
          anywhere.
          {withOutput
            ? " This puts what each run printed into the exported file. Output routinely carries a token, a hostname or a home directory; the committed notebook never holds it."
            : " What each run printed stays in the Blocks history and is not in the file."}
          {open.dirty
            ? " The export is the file on disk, so nothing unsaved here is in it."
            : ""}
        </span>
      </div>

      <Footer>
        <span className="text-xs text-muted-foreground min-h-0 min-w-0 flex-1 text-pretty">
          {open.dirty
            ? "Not written yet. Saving records the prose and a reference to each run: its Block id, exit code and time. Never its output."
            : "A cell is put to Tervin Rules, typed at the focused pane's prompt, and sent. What it prints stays in the Blocks history."}
        </span>
        <Button variant="outline" size="sm" data-testid="notebook-edit" onClick={onEdit}>
          Edit
        </Button>
        <Button
          variant="default" size="sm"
          data-testid="notebook-save"
          onClick={onSave}
          disabled={saving || !open.dirty}
          title={open.dirty ? undefined : "Nothing here differs from the file."}
        >
          {saving ? "Saving…" : "Save"}
        </Button>
      </Footer>
    </>
  );
}

/** Markdown, through the one parser and the one renderer this product has. */
function Prose({ text, onFollow }: { text: string; onFollow: (target: MdTarget) => void }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  if (blocks.length === 0) return null;
  return (
    <div
      className="flex min-w-0 flex-col gap-2.5 max-w-[74ch]"
      data-testid="notebook-prose"
    >
      <MarkdownBlocks blocks={blocks} onFollow={onFollow} />
    </div>
  );
}

/** One command cell: the line, the control that runs it, and what running it did. */
function CellView({
  cell,
  run,
  running,
  blocked,
  onRun,
  onCancel,
}: {
  cell: Extract<api.NotebookSegment, { kind: "cell" }>;
  run: StepRun | null;
  running: boolean;
  blocked: string | null;
  onRun: () => void;
  onCancel: () => void;
}) {
  /** References this window made and nobody has saved, which the file does not have. */
  const unsaved = cell.runs.slice(cell.evidence.length);

  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid="notebook-cell">
      <div className="flex min-w-0 gap-1.5 items-start">
        {/* Its own element and never assembled from parts: this is the string that goes
            to the prompt, and it is what a reader will select and copy. */}
        <pre
          className="font-mono select-text min-h-0 min-w-0 flex-1 m-0 p-1.5 whitespace-pre-wrap break-all rounded-md border bg-muted text-xs"
          data-testid="notebook-command"
        >
          {cell.command}
        </pre>
        {running ? (
          <Button variant="outline" size="sm" data-testid="notebook-cancel" onClick={onCancel}>
            Cancel
          </Button>
        ) : (
          <Button
            variant="outline" size="sm"
            data-testid="notebook-run"
            onClick={onRun}
            disabled={blocked !== null}
            title={blocked ?? undefined}
          >
            Run
          </Button>
        )}
      </div>

      {run && (
        <span className="text-xs text-muted-foreground text-pretty" data-testid="notebook-run-status">
          {describeStepRun(run)}
        </span>
      )}

      {cell.evidence.map((evidence, i) => (
        <Evidence key={`${i}-${evidence.block_id}`} evidence={evidence} />
      ))}

      {unsaved.map((reference, i) => (
        <div
          key={`u${i}-${reference.block_id}`}
          className="text-xs text-muted-foreground text-pretty"
          data-testid="notebook-unsaved-run"
        >
          Ran just now: {reference.status}
          {reference.exit_code === null ? "" : ` · exit ${reference.exit_code}`}. Not in
          the file until you save.
        </div>
      ))}
    </div>
  );
}

/**
 * A recorded stamp in the machine's own format, as the Block row draws it.
 *
 * Returned as written when it will not parse: a notebook arrives with `git clone`, so
 * this string was produced by a build and a machine that are not necessarily this one,
 * and "Invalid Date" claims to have read something Tervin could not.
 */
function stamp(at: string): string {
  const parsed = new Date(at);
  return Number.isNaN(parsed.getTime()) ? at : parsed.toLocaleString();
}

/** What one recorded run resolved to. Two outcomes, and two different sentences. */
function Evidence({ evidence }: { evidence: api.NotebookRunEvidence }) {
  const [full, setFull] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  if (evidence.kind === "unresolved") {
    return (
      <div
        className="flex min-w-0 flex-col gap-0.5 text-pretty"
        data-testid="notebook-run-unresolved"
      >
        <span className="text-xs text-muted-foreground">
          Recorded here: {evidence.status ?? "ran"}
          {evidence.exit_code === null ? "" : ` · exit ${evidence.exit_code}`}
          {evidence.at ? ` · ${stamp(evidence.at)}` : ""}
        </span>
        {/* Neither "aged out" nor "never run": retention never prunes a Block, so the
            first names something that cannot have happened, and the second is false.
            Another machine is offered as an example rather than the diagnosis, since a
            replaced database or a Block write that failed leave the same gap. */}
        <span className="text-xs text-muted-foreground">
          Block {evidence.block_id} is not in this machine's history, so what it printed
          cannot be shown. The run may have happened on another machine and arrived here
          with the file.
        </span>
        <span className="font-mono text-xs text-muted-foreground select-text break-all">
          <CoveredText text={evidence.command} />
        </span>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-0.5" data-testid="notebook-run-block">
      <span className="text-xs text-muted-foreground">
        {evidence.status}
        {evidence.exit_code === null ? "" : ` · exit ${evidence.exit_code}`} ·{" "}
        {stamp(evidence.started_at)}
        {evidence.duration_ms === null ? "" : ` · ${formatRunDuration(evidence.duration_ms)}`}
      </span>
      {/* The command the Block ran, which is not the cell's text once either has been
          edited. Shown so the two can be compared rather than assumed equal. */}
      {evidence.command && (
        <span className="font-mono text-xs text-muted-foreground select-text break-all">
          <CoveredText text={evidence.command} />
        </span>
      )}
      {(full ?? evidence.preview) && (
        <pre
          className="font-mono select-text m-0 p-1.5 whitespace-pre-wrap break-all max-h-[16rem] overflow-auto rounded-md border bg-muted text-xs"
          data-testid="notebook-run-output"
        >
          <CoveredText text={full ?? evidence.preview} />
        </pre>
      )}
      {failed && <span className="text-xs text-foreground">{failed}</span>}
      {full === null && evidence.preview_truncated && (
        <Button
          variant="ghost" size="sm"
          data-testid="notebook-show-output"
          onClick={() => {
            setFailed(null);
            api
              .blockOutput(evidence.block_id)
              .then(setFull)
              .catch((e) => setFailed(describeError(e)));
          }}
        >
          Show all {evidence.output_bytes.toLocaleString()} bytes
        </Button>
      )}
    </div>
  );
}

/** The editor: prose and commands as text, because that is what they are. */
function EditView({
  open,
  saving,
  onChange,
  onCancel,
  onSave,
}: {
  open: Open;
  saving: boolean;
  onChange: (segments: api.NotebookSegment[]) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  /** Rewrite one segment, keeping the rest. */
  const replace = (at: number, next: api.NotebookSegment) =>
    onChange(open.segments.map((segment, i) => (i === at ? next : segment)));

  const remove = (at: number) => onChange(renumber(open.segments.filter((_, i) => i !== at)));

  const add = (kind: "prose" | "cell") =>
    onChange(
      renumber([
        ...open.segments,
        kind === "prose"
          ? { kind: "prose", text: "" }
          : { kind: "cell", index: 0, info: "", command: "", runs: [], evidence: [] },
      ]),
    );

  return (
    <>
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto p-2.5 gap-2.5"
        data-testid="notebook-editor"
      >
        {open.segments.map((segment, i) => (
          <div key={i} className="flex min-w-0 flex-col gap-1">
            <div className="flex min-w-0 gap-1.5 items-baseline">
              <span className="text-xs text-muted-foreground min-h-0 min-w-0 flex-1">
                {segment.kind === "prose" ? "Prose · markdown" : "Command cell"}
                {segment.kind === "cell" && segment.runs.length > 0
                  ? ` · ${segment.runs.length} run${segment.runs.length === 1 ? "" : "s"} recorded`
                  : ""}
              </span>
              <Button
                variant="ghost" size="sm"
                data-testid="notebook-remove-segment"
                onClick={() => remove(i)}
              >
                Remove
              </Button>
            </div>
            <textarea
              className={`w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 resize-y ${segment.kind === "cell" ? "font-mono" : ""}`}
              data-testid={segment.kind === "prose" ? "notebook-prose-input" : "notebook-command-input"}
              value={segment.kind === "prose" ? segment.text : segment.command}
              spellCheck={false}
              rows={segment.kind === "prose" ? 4 : 2}
              onChange={(e) =>
                replace(
                  i,
                  segment.kind === "prose"
                    ? { ...segment, text: e.target.value }
                    : { ...segment, command: e.target.value },
                )
              }
            />
          </div>
        ))}

        <div className="flex min-w-0 items-center gap-1.5">
          <Button variant="outline" size="sm" data-testid="notebook-add-prose" onClick={() => add("prose")}>
            Add prose
          </Button>
          <Button variant="outline" size="sm" data-testid="notebook-add-cell" onClick={() => add("cell")}>
            Add command cell
          </Button>
        </div>

        <span className="text-xs text-muted-foreground text-pretty">
          The file is markdown: prose is written as markdown and each command cell is a
          fenced block Tervin marks as runnable. It stays readable in any editor and in a
          pull request.
        </span>
      </div>

      <Footer>
        <div className="min-h-0 min-w-0 flex-1" />
        <Button variant="outline" size="sm" data-testid="notebook-cancel-edit" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="default" size="sm" data-testid="notebook-save-edit" onClick={onSave} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </Footer>
    </>
  );
}

/**
 * Give every cell its position among the cells again.
 *
 * The index is the handle the host takes, and it counts cells rather than segments — so
 * adding a paragraph in the middle must not silently point a Run at the cell after it.
 */
function renumber(segments: api.NotebookSegment[]): api.NotebookSegment[] {
  let index = 0;
  return segments.map((segment) =>
    segment.kind === "cell" ? { ...segment, index: index++ } : segment,
  );
}

/** The shared footer, so the three screens cannot drift apart visually. */
function Footer({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="flex min-w-0 flex-none py-1.5 px-2 border-t gap-1.5 items-center"
    >
      {children}
    </div>
  );
}
