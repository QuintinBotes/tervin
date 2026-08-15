/**
 * The command palette.
 *
 * One fuzzy-searchable surface over actions, panes, Blocks, aliases, and the workflows
 * and notebooks this project committed. Ranking is context-aware only in the sense that
 * exact prefix matches win — deliberately simple, because a palette that reorders
 * unpredictably is worse than one that is boring and learnable.
 *
 * ## No row here runs anything
 *
 * A row fills the focused pane or opens a surface; pressing Return in a pane is a
 * separate act by a person. `TESTING.md` 4.5 holds that for the three pickers and it is
 * the rule this file follows too — which is why a workflow row opens the workflow panel
 * with its rendered lines on screen rather than starting the sequence. The palette
 * offers; the surface that shows the commands is where they are agreed to.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../lib/api";
import { keymapFor } from "../lib/keymap";
import { defaultPaneFields, LAYOUT_MODES, useWorkspace, type Surface } from "../lib/store";
import { chooseProject } from "../App";
import { writeToPane } from "./TerminalPane";

interface Entry {
  id: string;
  label: string;
  category: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette({ onNewPane }: { onNewPane: () => void }) {
  const s = useWorkspace();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<api.Completion[]>([]);

  // Project files, ranked by the same matcher the composer uses.
  //
  // Fetched rather than filtered locally: the index can hold 200k paths, and
  // shipping that to the frontend to filter would cost far more than a query.
  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(() => {
      void api
        .pathComplete(query, "any", null, 30)
        .then((next) => {
          if (!cancelled) setFiles(next);
        })
        .catch(() => {
          if (!cancelled) setFiles([]);
        });
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // The same keymap the window handler resolves against — `keymapFor` caches on the
  // overrides, so this is the object, not a copy of it. Every chord below is read out
  // of it rather than written beside the entry: a hint is a promise about a key, and
  // one written as a literal keeps making that promise after the binding has moved.
  // Ten of them were literals, and two disagreed with the keymap the day this was
  // written — "⌘⇧I" in an order `formatChord` never emits, and a Zoom hint naming a
  // chord that does not zoom.
  const keymap = keymapFor(s.keybindings);

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    /**
     * The chord for an action, or nothing at all.
     *
     * `keysFor` answers null for an action left unbound in settings and for one that
     * has left `DEFAULT_BINDINGS` since. A row then shows no hint, which is the honest
     * shape: the entry still runs, and there is no key to name.
     */
    const chord = (action: string): string | undefined => keymap.keysFor(action) ?? undefined;

    out.push({
      id: "pane.new",
      label: "New pane",
      category: "Workspace",
      hint: chord("pane.new"),
      run: onNewPane,
    });
    // The same pane `⌘D` produces, down to the default terminal profile: a split from
    // the palette and a split from the keyboard opening different terminals would be
    // one feature with two answers.
    const freshPane = () => {
      const profile = defaultPaneFields(s);
      return {
        id: crypto.randomUUID(),
        title: "Shell",
        ...profile,
        cwd: profile.cwd ?? s.environment?.project_root ?? ".",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      };
    };
    // Discoverable here as well as in the Deck, because until now the only way to
    // start a Thread was to notice the Send button had renamed itself.
    out.push({
      id: "thread.new",
      label: "New Thread",
      category: "Agents",
      hint: chord("thread.new"),
      run: () => {
        s.startNewThread();
        s.setSurface("agents");
      },
    });
    // One entry per named terminal, so opening a profile is a search rather than a
    // trip through Settings. Nothing is added when the user has none.
    for (const profile of s.terminalProfiles?.profiles ?? []) {
      out.push({
        id: `terminal.profile.${profile.id}`,
        label: `New pane · ${profile.name}`,
        category: "Terminal profiles",
        hint:
          s.terminalProfiles?.default_profile === profile.id
            ? "default for new panes"
            : undefined,
        run: () => void s.launchTerminalProfile(profile.id),
      });
    }
    out.push({
      id: "commands.history",
      label: "Command history",
      category: "Workspace",
      hint: chord("commands.history"),
      run: () => s.setCommandHistory(true),
    });
    out.push({
      id: "commands.saved",
      label: "Saved commands",
      category: "Workspace",
      hint: chord("commands.saved"),
      run: () => s.setSavedCommands(true),
    });
    // The route to the committed `.tervin/`. It is here and not on a chord or a button
    // because opening a project deliberately does not put this in front of anyone: the
    // notice rail says the directory exists, and this is what that sentence points at.
    // Named with the directory so searching for either word finds it.
    out.push({
      id: "project.directory",
      label: "Project directory: what .tervin/ holds",
      category: "Workspace",
      // No hint until the directory has actually been read. A row that said "found ·
      // not enabled" before anything was looked at would be reporting a state from
      // the fact that a store field is null.
      hint: !s.workspaceDir
        ? undefined
        : !s.workspaceDir.present
          ? "this project has none"
          : s.workspaceDir.consent.state === "given"
            ? "enabled"
            : "found · not enabled",
      run: () => s.setWorkspaceDirOpen(true),
    });
    // The route to running a committed workflow, and the only one: a workflow is never
    // offered by a pane or started by opening a project. The hint counts what the
    // directory listing found rather than reading the files a second time, and stays
    // blank until it has been read, for the reason the row above gives.
    out.push({
      id: "workflows.open",
      label: "Workflows: run a committed sequence of commands",
      category: "Workspace",
      hint: !s.workspaceDir
        ? undefined
        : workflowCount(s.workspaceDir) === 0
          ? "this project has none"
          : `${workflowCount(s.workspaceDir)} in .tervin/` +
            (s.workspaceDir.consent.state === "given" ? "" : " · not enabled"),
      run: () => s.setWorkflowsOpen(true),
    });
    // Notebooks, beside the workflows they share a directory with. A notebook is prose
    // with commands in it, so the label says both: someone looking for "the document
    // about the database" and someone looking for a command should find the same row.
    out.push({
      id: "notebooks.open",
      label: "Notebooks: prose and commands committed to this project",
      category: "Workspace",
      hint: !s.workspaceDir
        ? undefined
        : notebookCount(s.workspaceDir) === 0
          ? "this project has none"
          : `${notebookCount(s.workspaceDir)} in .tervin/` +
            (s.workspaceDir.consent.state === "given" ? "" : " · reading only"),
      run: () => s.setNotebooksOpen(true),
    });
    // Labelled for what the list actually holds. "Paste history" alone would read as the
    // system pasteboard's, which is a list Tervin cannot see and does not keep.
    out.push({
      id: "paste.history",
      label: "Paste history: what was copied or pasted here",
      category: "Workspace",
      hint: chord("paste.history"),
      run: () => s.setPasteHistory(true),
    });
    out.push({
      id: "directory.jump",
      label: "Jump to a directory",
      category: "Workspace",
      hint: chord("directory.jump"),
      run: () => s.setDirectoryJump(true),
    });
    // The project root decides what the file index holds, what `@path` completes
    // against and where a Thread starts, and it is inferred at launch — an inference
    // that is wrong whenever the binary was started from a subdirectory. The top bar
    // used to carry this on the button showing the project; that button is now the
    // identity button and opens this palette, so this row is the route. Losing it
    // would have been invisible: nothing in the interface says the root is a guess.
    out.push({
      id: "project.open",
      label: "Open a different project",
      category: "Workspace",
      hint: s.environment?.project_root ?? undefined,
      run: () => void chooseProject(s),
    });
    // Also the last two entries of the top bar's overflow menu, which was removed
    // when Settings was promoted to a button beside it. `search.open` acts on a pane,
    // so the surface is switched first — asking to find something in the terminal
    // from the Review surface otherwise opens a search over a terminal nobody can see.
    out.push({
      id: "search.terminal",
      label: "Find in terminal",
      category: "Workspace",
      hint: chord("search.open"),
      run: () => {
        s.setSurface("terminal");
        s.setSearch(true);
      },
    });
    // The two entries whose id is not the binding's id: the palette named these before
    // the keymap did. The lookup names the binding rather than the entry being renamed
    // to match — an entry id is the key React lists it under and the handle the
    // selection is read through, and renaming one to fix a hint would be moving a
    // second thing to fix a first.
    out.push({
      id: "split.h",
      label: "Split right",
      category: "Workspace",
      hint: chord("pane.split.right"),
      run: () => s.splitFocusedPane("row", freshPane()),
    });
    out.push({
      id: "split.v",
      label: "Split down",
      category: "Workspace",
      hint: chord("pane.split.down"),
      run: () => s.splitFocusedPane("column", freshPane()),
    });
    out.push({
      id: "pane.zoom",
      label: "Zoom pane",
      category: "Workspace",
      hint: chord("pane.zoom"),
      run: () => s.toggleZoom(),
    });
    // Reachable without the chord, and labelled for the state it is in: "Broadcast" on a
    // row that switches it off would be a control whose label describes what is already
    // true. The store does the deciding and the saying — a mode that writes into shells
    // you are not looking at cannot be disclosed on the keyboard path and silent here.
    out.push({
      id: "input.broadcast",
      label: s.broadcast
        ? "Stop broadcasting input"
        : "Broadcast input to every pane in this tab",
      category: "Workspace",
      hint: chord("input.broadcast"),
      run: () => {
        if (!s.broadcast) s.setSurface("terminal");
        s.toggleBroadcast();
      },
    });
    // Labelled for what it does next, like Broadcast above it, and it runs the store's
    // rule rather than flipping the flag here — so the surface where the inspector
    // cannot act says so from this row exactly as it does from the chord.
    out.push({
      id: "inspector.toggle",
      label: s.inspectorOpen ? "Hide the context inspector" : "Show the context inspector",
      category: "Workspace",
      hint: chord("inspector.toggle"),
      run: () => s.toggleInspector(),
    });
    out.push({
      id: "pane.swap",
      label: "Swap pane with next",
      category: "Workspace",
      run: () => s.swapFocusedPane(),
    });
    out.push({
      id: "pane.detach",
      label: "Detach pane to new tab",
      category: "Workspace",
      hint: chord("pane.detach"),
      run: () => {
        // The focused pane of the active tab, which is the pane every other entry here
        // acts on. `detachPane` answers for itself when there is nothing to move.
        const paneId = s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId;
        if (paneId) s.detachPane(paneId);
      },
    });
    // Surfaces, so every one is reachable from the keyboard.
    const surfaces: [Surface, string][] = [
      ["terminal", "Terminal"],
      ["plan", "Plan"],
      ["agents", "Agents"],
      ["review", "Review"],
    ];
    for (const [id, label] of surfaces) {
      out.push({
        id: `surface.${id}`,
        label: `Go to ${label}`,
        category: "Surface",
        run: () => s.setSurface(id),
      });
    }
    // Layout modes, which are surfaces with zone 4 arranged: a row here is the whole of
    // what a mode is. They sit beside the Surface rows rather than replacing them because
    // they are not the same request — "Go to Review" leaves the inspector however the
    // user left it, and Review Desk is the arrangement. The category column says which is
    // which, and the hint says what the row will do before it is pressed.
    for (const mode of LAYOUT_MODES) {
      out.push({
        id: `layout.${mode.id}`,
        label: mode.label,
        category: "Layout",
        hint: mode.hint,
        run: () => s.applyLayoutMode(mode),
      });
    }
    // The list of every binding, reachable from the surface people already open when
    // they cannot remember one. Its own chord is shown beside it, which is how somebody
    // who found it here stops needing to.
    out.push({
      id: "keybindings.reference",
      label: "Keyboard reference",
      category: "Workspace",
      hint: chord("keybindings.reference"),
      run: () => s.setReference(true),
    });
    out.push({
      id: "settings",
      label: "Open settings",
      category: "Workspace",
      // The third id the keymap spells differently — `settings.open` there.
      hint: chord("settings.open"),
      run: () => s.setSettings(true),
    });

    // Agent profiles: this is the fast path for switching account or install.
    for (const profile of s.agents?.profiles ?? []) {
      out.push({
        id: `agent.${profile.id}`,
        label: `Agent: ${profile.name}`,
        category: "Agents",
        hint: profile.badge ?? profile.runtime_id,
        run: () => s.setActiveProfile(profile.id),
      });
    }

    // One row per file this project committed to `.tervin/`, so a workflow somebody wrote
    // down in the repository is reachable by its own name rather than only by remembering
    // that a panel lists it.
    //
    // Read from the listing already in the store rather than from the file index: that
    // index walks with `.hidden(true)`, so `.tervin/` is invisible to `pathComplete` and
    // to the file rows below by construction, and a query aimed there would come back
    // empty without saying why.
    //
    // **Activating one opens it. Nothing here runs.** That is the picker rule — every
    // other row in every picker fills the pane and waits for a person to press Return —
    // and it matters most here, because a palette row that submitted a multi-step
    // sequence would be the most dangerous control in the product and would sit two
    // characters of fuzzy match from an empty query. The panel is where the rendered
    // lines are shown and where consent to them is given.
    //
    // The directory's other two members are deliberately not rows, and the reason is that
    // neither has a surface to open. A committed layout is spec 05's and nothing takes one
    // by name; a committed `commands.toml` is listed by the project-directory panel and is
    // *not* in the saved-commands store, so a row for one could only open a panel that
    // does not know about it.
    for (const entry of s.workspaceDir?.entries ?? []) {
      const enabled = s.workspaceDir?.consent.state === "given";
      if (entry.member === "workflow") {
        out.push({
          id: `workflow.${entry.path}`,
          label: entry.name,
          category: "Workflow",
          // Counted as command lines rather than as steps: discovery does not carry which
          // of the two formats the file is in, and a Warp workflow's `command:` is one
          // command however many lines it spans. "3 steps" against a Warp file would be
          // describing it in words its author never used.
          hint:
            plural(entry.commands.length, "command line") + (enabled ? "" : " · not enabled"),
          run: () => s.setWorkflowsOpen(true, entry.path),
        });
      } else if (entry.member === "notebook") {
        out.push({
          id: `notebook.${entry.path}`,
          label: entry.name,
          category: "Notebook",
          // "reading only" rather than "not enabled", as the panel row above says it: a
          // notebook opens either way, and it is running a cell of one that is gated.
          hint:
            (entry.commands.length === 0
              ? "no runnable cells"
              : plural(entry.commands.length, "cell")) + (enabled ? "" : " · reading only"),
          run: () => s.setNotebooksOpen(true, entry.path),
        });
      }
    }

    // Recent Blocks, so a command can be found and re-run without leaving the
    // keyboard.
    for (const block of s.blocks.slice(0, 60)) {
      if (!block.command) continue;
      out.push({
        id: `block.${block.id}`,
        label: block.command,
        category: "History",
        hint: block.status,
        run: () => {
          const tab = s.tabs.find((t) => t.id === s.activeTabId);
          if (tab?.activePaneId) writeToPane(tab.activePaneId, block.command);
        },
      });
    }

    // Shell aliases are runnable things too, shown with what they expand to.
    for (const [name, expansion] of Object.entries(s.environment?.aliases.aliases ?? {})) {
      out.push({
        id: `alias.${name}`,
        label: name,
        category: "Alias",
        hint: expansion,
        run: () => {
          const tab = s.tabs.find((t) => t.id === s.activeTabId);
          if (tab?.activePaneId) writeToPane(tab.activePaneId, name);
        },
      });
    }

    return out;
  }, [s, keymap, onNewPane]);

  const results = useMemo(() => {
    const ranked = rank(entries, query).slice(0, 40);

    // File hits arrive already ranked by the Rust matcher, so they are appended
    // rather than re-scored — re-ranking them here with the simpler local scorer
    // would be strictly worse.
    const fileEntries: Entry[] = files.map((file) => ({
      id: `file.${file.path}`,
      label: file.path,
      category: file.is_dir ? "Folder" : "File",
      hint: file.is_dir ? "cd" : "open",
      run: () => {
        const tab = s.tabs.find((t) => t.id === s.activeTabId);
        if (!tab?.activePaneId) return;
        // A folder is somewhere to go; a file is something to open.
        writeToPane(
          tab.activePaneId,
          file.is_dir ? `cd ${shellQuote(file.path)}` : `${shellQuote(file.path)}`,
        );
      },
    }));

    // Interleave: when the query looks like a path, files lead.
    const looksLikePath = query.includes("/") || query.includes(".");
    return looksLikePath
      ? [...fileEntries, ...ranked].slice(0, 60)
      : [...ranked, ...fileEntries].slice(0, 60);
  }, [entries, query, files, s]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  function runSelected() {
    const entry = results[index];
    if (!entry) return;
    entry.run();
    s.setPalette(false);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={() => s.setPalette(false)}
      style={{
        position: "fixed",
        inset: 0,
        background: "color-mix(in srgb, var(--tervin-bg) 60%, transparent)",
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-start",
        paddingTop: "12vh",
        zIndex: 200,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="col"
        style={{
          width: "min(680px, 92vw)",
          background: "var(--tervin-raised)",
          border: "1px solid var(--tervin-line)",
          borderRadius: "var(--radius-lg)",
          overflow: "hidden",
          maxHeight: "70vh",
        }}
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((i) => Math.min(i + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              runSelected();
            } else if (e.key === "Escape") {
              s.setPalette(false);
            }
          }}
          placeholder="Actions, layouts, agents, workflows, history, aliases…"
          aria-label="Search commands"
          data-testid="palette-input"
          style={{
            border: "none",
            borderBottom: "1px solid var(--tervin-line)",
            borderRadius: 0,
            padding: "var(--sp-3) var(--sp-4)",
            fontSize: "var(--text-title)",
            background: "transparent",
          }}
        />

        <div style={{ overflow: "auto", minHeight: 0 }}>
          {results.length === 0 ? (
            <div className="empty">
              Nothing matches “{query}”. The palette covers actions, layouts, agent
              profiles, this project's committed workflows and notebooks, command history,
              your shell aliases, and every file in the project.
            </div>
          ) : (
            results.map((entry, i) => (
              <button
                key={entry.id}
                data-testid="palette-result"
                onMouseEnter={() => setIndex(i)}
                onClick={runSelected}
                className="row"
                style={{
                  width: "100%",
                  padding: "var(--sp-2) var(--sp-4)",
                  gap: "var(--sp-2)",
                  background: i === index ? "var(--tervin-panel)" : "transparent",
                  borderLeft:
                    i === index ? "2px solid var(--tervin-accent)" : "2px solid transparent",
                  textAlign: "left",
                }}
              >
                <span className="meta" style={{ width: 74, flex: "none" }}>
                  {entry.category}
                </span>
                <span className="truncate grow mono">{entry.label}</span>
                {entry.hint && (
                  <span className="meta truncate" style={{ maxWidth: 220 }}>
                    {entry.hint}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Rank entries against a query.
 *
 * Subsequence matching so "mcp" finds "Mission Control Pane", with exact prefix
 * and word-boundary matches promoted. Kept simple and stable on purpose.
 */
function rank(entries: Entry[], query: string): Entry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;

  const scored: { entry: Entry; score: number }[] = [];
  for (const entry of entries) {
    const haystack = `${entry.label} ${entry.category} ${entry.hint ?? ""}`.toLowerCase();
    const label = entry.label.toLowerCase();

    let score = -1;
    if (label.startsWith(q)) score = 1000;
    else if (label.includes(q)) score = 700;
    else if (haystack.includes(q)) score = 400;
    else if (isSubsequence(q, label)) score = 200;
    else if (isSubsequence(q, haystack)) score = 100;

    if (score > 0) {
      // Shorter labels win ties: they are usually the more general action.
      scored.push({ entry, score: score - Math.min(label.length, 99) / 100 });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.entry);
}

/**
 * Quote a path for a shell command line.
 *
 * A path with a space typed unquoted becomes two arguments, which is a confusing
 * failure when it happens by way of a completion the user did not type.
 */
function shellQuote(path: string): string {
  return /[^\w./@-]/.test(path) ? `'${path.replace(/'/g, "'\\''")}'` : path;
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (const ch of haystack) {
    if (ch === needle[i]) i++;
    if (i === needle.length) return true;
  }
  return needle.length === 0;
}

/**
 * How many workflows the `.tervin/` listing found.
 *
 * From the listing already in the store rather than a second read of the directory: the
 * palette's hint is a count, and a count worth a round trip on every keystroke is not.
 */
function workflowCount(dir: api.WorkspaceDirectory): number {
  return dir.entries.filter((e) => e.member === "workflow").length;
}

/**
 * How many notebooks the directory listing found.
 *
 * The hint says "reading only" rather than "not enabled" where consent is missing,
 * because a notebook can be read either way — it is a document — and only running a cell
 * of one is gated.
 */
function notebookCount(dir: api.WorkspaceDirectory): number {
  return dir.entries.filter((e) => e.member === "notebook").length;
}

/**
 * A count and the thing counted, pluralised.
 *
 * "1 cells" in a hint is small and it is the kind of small that makes a reader stop
 * trusting the numbers beside it, which here are counts of command lines somebody is
 * deciding whether to run.
 */
function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
