/**
 * @vitest-environment jsdom
 *
 * What Tervin looks like with nothing in it.
 *
 * Spec 20.13, and Paper Chrome's rule for the state every one of these surfaces is in on
 * the first launch: *an empty state describes the next action in one sentence and offers
 * the shortcut that performs it.* The model is the palette's own — "No matches. ⌘⏎ runs
 * it in the focused pane." — and what makes it a rule rather than a preference is that
 * the alternative is a dead end. "Nothing here." tells a reader the software is working
 * and gives them nowhere to go.
 *
 * `base.css` has carried the first half of that rule as a comment since the class was
 * written ("an empty state says what would appear and how to make it appear"), and the
 * call sites answered the first clause and skipped the second. So the enforcement is
 * here, over every site at once, because a rule that lives in a comment above a CSS rule
 * is a rule nothing checks.
 *
 * ## The three routes, and why the third one exists
 *
 * "The shortcut that performs it" is not always a chord, and pretending otherwise would
 * be the honesty rule failing in the direction that costs most — an empty state naming a
 * key that does nothing is worse than one naming no key at all. So a `list` entry
 * carries exactly one of:
 *
 * - **`chord`** — an action id. `Shortcut` prints the user's own binding for it, and the
 *   id must be one `ACTION_STATUS` says is dispatched. Three ids in that table are
 *   `where: "none"`; an empty state offering one of them is a defect this file fails on.
 * - **`control`** — the label of a button that is on screen beside the sentence. Weaker
 *   to read and stronger to test: the DOM half finds the button by its accessible name,
 *   so a renamed or removed control turns this file red.
 * - **`path`** — neither exists, and the sentence names a file, a directory or the event
 *   that fills the list instead. This is not a loophole; it is the honest answer where
 *   Tervin refuses to write the thing that would fill the list. `.tervin/` is read and
 *   never written, so a button here that created a workflow would be a capability the
 *   product declines to have, and the audit log is written by the rules engine, so a
 *   control in Settings that added to it would be offering to forge a record. Every one
 *   of these carries `because`, and the eight of them are pinned by name, so a ninth is
 *   a decision somebody makes in this file rather than a sentence that quietly stops
 *   offering anything.
 *
 * A fifth kind, `derived`, exists for exactly one site and is the rule one level up: the
 * History surface draws its list and a summary of that list side by side, both empty on
 * a fresh profile, and two key caps on one screen for one action is "one action" broken
 * at the level of the screen rather than the element.
 *
 * ## What the two halves each prove
 *
 * **The scan is the enumeration.** It finds every `.empty` and `.empty-row` element in
 * every non-test source under `ui/src`, matches each against `SITES`, and fails on an
 * unrecorded site or a stale entry. That is the "every list-rendering surface" half of
 * the exit criterion: `SURFACES` then accounts for all thirty-five components and
 * `App.tsx`, each either owning sites here or carrying the reason it renders no list
 * that can be empty. Both lists are checked against the files on disk, so a component
 * added later cannot slip past either.
 *
 * **The DOM half proves the routes are real.** A `<Shortcut>` in the source is a claim;
 * mounting the surface with nothing in it and reading `keysFor` back out of the rendered
 * key cap is the check. All thirteen `chord` routes are mounted, across the eleven
 * surfaces that carry one.
 * Four of the ten `control` ones are — Save a command, New notebook and Rescan twice —
 * and the other six are not, because they live inside the Settings dialog or a notebook
 * a mount would have to author first. Those six are covered by the source scan only:
 * `names_no_control_that_the_surface_does_not_draw` proves a button or a label with that
 * text exists *somewhere in the product*, which is weaker than proving it is on screen
 * beside the sentence, and that gap is real rather than papered over.
 *
 * **What neither half can say.** Whether the sentence is *good*. A route can be present,
 * dispatched, and still name the wrong action for the surface it is on; no test written
 * in this repository can tell. What these can say is that no empty state is silent, that
 * none of them offers a key that does nothing, and that none of them points at a control
 * that is not there.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import * as api from "../lib/api";
import { ACTION_STATUS, keymapFor } from "../lib/keymap";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { installBrowserGaps, mountApp, resetWorkspace } from "../app.harness";
import { AgentDeck } from "./AgentDeck";
import { LedgerSurface } from "../surfaces/ledger/LedgerSurface";
import { BlocksPanel } from "./BlocksPanel";
import { CommandHistory } from "./CommandHistory";
import { ConnectionsPanel } from "./ConnectionsPanel";
import { ContextInspector } from "./ContextInspector";
import { DirectoryJump } from "./DirectoryJump";
import { FileExplorer } from "./FileExplorer";
import { HistorySurface } from "../surfaces/history/HistorySurface";
import { Notebook } from "./Notebook";
import { PasteHistory } from "./PasteHistory";
import { PlanSurface } from "./PlanSurface";
import { PromptHistory } from "./PromptHistory";
import { SavedCommands } from "./SavedCommands";
import { ThreadPanel } from "./ThreadPanel";
import { ReviewSurface } from "../surfaces/review/ReviewSurface";
import { UNBUILT, UnbuiltSurface } from "./UnbuiltSurface";
import { useDebug } from "../surfaces/debug/useDebug";
// Aliased, because this file already has a `SURFACES` of its own: the accounting table
// below, which is a component census rather than the shell's list of places.
import { SURFACES as SHELL_SURFACES } from "../App";

// ------------------------------------------------------------------ the source scan

/** `ui/src`, found from either working directory vitest may be started in. */
function uiSrc(): string {
  for (const candidate of ["ui/src", "src"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(resolve(path, "App.tsx"))) return path;
  }
  throw new Error(`ui/src was not found from ${process.cwd()}`);
}

/** Every shipped `.tsx` under `ui/src`, relative, sorted. Tests are not shipped. */
function shippedSources(): string[] {
  const root = uiSrc();
  const out: string[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(resolve(dir, entry.name), rel);
      else if (entry.name.endsWith(".tsx") && !entry.name.includes(".test.")) out.push(rel);
    }
  };
  walk(root, "");
  return out;
}

function read(rel: string): string {
  return readFileSync(resolve(uiSrc(), rel), "utf8");
}

/**
 * One `.empty` or `.empty-row` element, from its opening tag to its matching close.
 *
 * Depth-counted rather than matched with a regular expression, because two of these
 * blocks contain a nested `<div>` and every one of them contains a `{…}` expression that
 * a lazy match would end on. `<div` and `</div>` are the only tokens counted: no empty
 * state in this product is written with a self-closing `<div/>`, and one appearing would
 * make the depth never return to zero, which fails loudly rather than silently.
 */
function emptyBlocks(source: string): { line: number; block: string }[] {
  // `empty` and `empty-row` are the two empty *states*; anything after them is another
  // class on the same element, which is why the tail is there. It has to require the
  // space: `[^"]*` alone also swallowed `empty-surface`, the layout wrapper spec 39.2
  // added — so the wrapper was enumerated as a site, took its inner block's entry, and
  // left the real empty state reported as unrecorded. A container is not an empty state.
  const open = /<div\s+className="empty(?:-row)?(?:\s[^"]*)?"/g;
  const out: { line: number; block: string }[] = [];
  for (let m = open.exec(source); m !== null; m = open.exec(source)) {
    let depth = 0;
    let j = m.index;
    while (j < source.length) {
      if (source.startsWith("<div", j)) {
        depth += 1;
        j += 4;
      } else if (source.startsWith("</div>", j)) {
        depth -= 1;
        j += 6;
        if (depth === 0) break;
      } else {
        j += 1;
      }
    }
    out.push({
      line: source.slice(0, m.index).split("\n").length,
      block: source.slice(m.index, j),
    });
  }
  // A hook supplies the prose at a spread site. Keep each binding in the census;
  // the mounted check below verifies its words and routes against the hook's real data.
  for (const match of source.matchAll(/<Empty\s+\{\.\.\.[\w.]+\}\s*\/>/g)) {
    out.push({ line: source.slice(0, match.index).split("\n").length, block: match[0] });
  }
  return out;
}

/**
 * The prose a reader would see, near enough to match a recorded fragment against.
 *
 * Comments go first and both kinds of them, because several of these blocks explain in a
 * comment why the sentence beside them says what it says — a scan that read comments
 * would match a site against its own justification. `{" "}` is JSX's explicit space and
 * becomes one; every other brace expression is left in place, so a recorded fragment has
 * to be literal text the call site wrote rather than a value it interpolates.
 */
function plain(block: string): string {
  return block
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ")
    .replace(/\{" "\}/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Every `<Shortcut action="…">` in a block, in source order. */
function shortcutsIn(block: string): string[] {
  return [...block.matchAll(/<Shortcut\s+action="([^"]+)"/g)].map((m) => m[1]!);
}

/** Every balanced `{…}` region removed, handlers and all. */
function stripBraces(source: string): string {
  let out = "";
  let depth = 0;
  for (const ch of source) {
    if (ch === "{") depth += 1;
    else if (ch === "}") depth = Math.max(0, depth - 1);
    else if (depth === 0) out += ch;
  }
  return out;
}

/** Every `<strong>…</strong>` in a block: the way a call site names a control. */
function controlsIn(block: string): string[] {
  return [...block.replace(/\s+/g, " ").matchAll(/<strong>([^<]+)<\/strong>/g)].map((m) =>
    m[1]!.trim(),
  );
}

// ------------------------------------------------------------------- the inventory

/**
 * What kind of nothing this is.
 *
 * The distinction is the whole reason the rule is enforceable. An empty *list* can be
 * filled, so it owes the reader a route. A query that matched nothing, a read still in
 * flight and a source that refused are three different facts about the world, and none
 * of them is answered by offering a chord — "⌘T opens a shell" under a failed database
 * read would be advice about the wrong problem.
 */
type Kind =
  /** The list is empty and can be filled. Owes exactly one route. */
  | "list"
  /** A query returned nothing. Owes what is searched, so a miss is readable. */
  | "no-match"
  /** Nothing has been typed yet. Owes what typing will search. */
  | "prompt"
  /** A read that has not answered. Owes nothing but the fact that it is running. */
  | "pending"
  /** The source refused, or the capability is absent. Owes a reason, per the honesty rule. */
  | "unavailable"
  /**
   * A summary of a list that is drawn beside it, on the same screen, at the same time.
   *
   * One site, and it earns the kind rather than bending `list` to fit. The History
   * surface draws its Blocks in the left column and counts them in the right, so on an
   * empty History both empty states are on screen at once — and two key caps for one
   * action is the "one action" rule broken at the level above the one it is usually
   * broken at. The list owns the route; the summary says what it will hold and points
   * at the column that offers the way in.
   */
  | "derived"
  /**
   * Not a site at all: the Glow library's `Empty`, which draws the class and holds no
   * prose of its own.
   *
   * One entry, and it is a kind rather than an exemption because the difference is real.
   * Every other row here is a place in the product where somebody wrote a sentence, and
   * this file's job is to read those sentences back. `design/glow/Empty.tsx` has none to
   * read, because the absence, the sentence and the route all arrive as props, so the
   * checks that measure prose would be measuring an empty string. What it contributes instead is
   * the rule as a type: its `route` prop is a union of the same three shapes recorded
   * above, so a surface built from it cannot omit the way out, where a hand-written site
   * can and six of them did. As the surfaces are re-composed on to it, each arrives here
   * as an ordinary site with the words it passes in.
   */
  | "component";

type Route =
  /** An id in `DEFAULT_BINDINGS`, printed through `Shortcut` as the user's own chord. */
  | { chord: string }
  /** A button on screen beside the sentence, named in `<strong>`. */
  | { control: string }
  /** Neither exists. `because` says why, and the sentence names a path instead. */
  | { path: string };

interface Site {
  /** Relative to `ui/src`. */
  file: string;
  /** The hook property passed to a Glow Empty whose prose is derived outside the JSX. */
  binding?: string;
  /**
   * A fragment of the sentence, unique in its file: the key, and the record of what the
   * sentence says. Null where the whole sentence arrives from elsewhere at runtime, in
   * which case `because` says where from.
   */
  says: string | null;
  kind: Kind;
  /**
   * One per branch. Two entries here means the element draws one of two sentences, and
   * the DOM half is what asserts a reader sees one route rather than two.
   */
  routes?: Route[];
  /** Required on `path` routes and on a null `says`. */
  because?: string;
}

/**
 * Every `.empty` and `.empty-row` in the product, in file order.
 *
 * Grouped by the surface it belongs to rather than sorted, because the question a reader
 * brings here is "what does this surface say when it is empty", and the answer for a
 * surface is often three sentences that have to be read together — one for the read that
 * has not come back, one for the read that failed, and one for the list that is genuinely
 * empty. Splitting those apart is how a surface ends up apologising in one state and
 * teaching in another.
 */
const SITES: Site[] = [
  {
    file: "surfaces/review/ReviewSurface.tsx", binding: "review.unavailable", says: null,
    kind: "unavailable",
    because: "useChanges supplies the seven unbuilt tabs' absence and their spec route; the review census below reads both off the hook.",
  },
  {
    file: "surfaces/review/ReviewSurface.tsx", binding: "review.empty", says: null,
    kind: "unavailable",
    because: "useChanges supplies the changed-files empty state and its route; the review census below reads it off the hook.",
  },
  {
    file: "surfaces/debug/DebugSurface.tsx", binding: "debug.empty.feed", says: null,
    kind: "list", routes: [{ chord: "thread.new" }],
    because: "useDebug supplies the empty feed's Thread route; the mounted census checks it.",
  },
  {
    file: "surfaces/debug/DebugSurface.tsx", binding: "debug.empty.noMatch", says: null,
    kind: "no-match",
    because: "useDebug names the exact severity and source match and offers All to clear it.",
  },
  {
    file: "surfaces/debug/DebugSurface.tsx", binding: "debug.empty.query", says: null,
    kind: "unavailable",
    because: "useDebug keeps the query refusal and offers Terminal as the way off the surface.",
  },
  {
    file: "surfaces/debug/DebugSurface.tsx", binding: "debug.empty.unread", says: null,
    kind: "unavailable",
    because: "useDebug counts unanswered bodies and keeps the leave-and-return retry route.",
  },
  {
    file: "surfaces/debug/DebugSurface.tsx", binding: "debug.empty.dock", says: null,
    kind: "list", routes: [{ chord: "surface.terminal" }],
    because: "useDebug supplies the empty dock's Terminal chord; the mounted census checks it.",
  },
  {
    // It moved with the surface: the well is `surfaces/terminal/` now, and this sentence
    // is the well's own rather than the window's.
    file: "surfaces/terminal/TerminalSurface.tsx",
    says: "No panes open.",
    kind: "list",
    routes: [{ chord: "pane.new" }],
  },

  {
    file: "components/AgentDeck.tsx",
    says: "No agent Threads yet.",
    kind: "list",
    // Three arms, and each offers the same chord because the same thing fills the list
    // whichever is true. They are three sentences rather than one because "none", "not
    // read yet" and "could not be read" are three different claims — and the middle one
    // used to be told as the first, so a relaunched window said "No agent Threads yet"
    // beside a database holding ten of them.
    routes: [{ chord: "thread.new" }, { chord: "thread.new" }, { chord: "thread.new" }],
  },

  {
    file: "components/AgentDeck.tsx",
    says: "No Thread matches",
    kind: "list",
    // The route out of a filter is the filter itself, which is the box directly above
    // this sentence and already has the cursor in it. A chord would be the wrong offer —
    // nothing is missing, the query is just narrow, and the list is full behind it.
    routes: [{ control: "Clear" }],
  },

  {
    file: "components/ApprovalInbox.tsx",
    says: "Nothing is waiting on you.",
    kind: "list",
    // The one route out of an empty queue, and it deliberately does not point at
    // anything that would fill it: nothing a person presses puts a request here. An
    // agent asking to run something does, which is not an action this sentence could
    // offer. What it offers instead is where the answers already given are kept, because
    // the question somebody brings to an empty queue is "did I miss one" — and the
    // Ledger is the surface that answers it.
    //
    // The band the queue sits in is drawn either way now. It used to be absent when
    // nothing was waiting, which is what `SURFACES` recorded, and the redesign draws the
    // container on Agents whether or not it holds a row: a zone that appears and
    // disappears under a reader who is looking for it is worse than one that says it is
    // empty.
    routes: [{ chord: "surface.ledger" }],
  },

  {
    file: "components/BlocksPanel.tsx",
    says: "No Blocks match this filter",
    kind: "no-match",
    // The other half of the same element's branch: `s.blocks` is a query result, so an
    // empty one under a filter is not an empty archive, and the first-run sentence below
    // would send a reader off to set up shell integration that is already working.
    //
    // No `control` route, and that is the honest answer rather than an omission. The way
    // out is the search box and the three filter buttons in `HistorySurface`, and neither
    // can be recorded: the box is an `<input>` with a placeholder, which is not a control
    // `names_no_control_that_the_surface_does_not_draw` can find, and each filter is a
    // `<button>{label}</button>` whose text arrives as a prop — the scan reads the label
    // off the source and there is none there to read. Recording one anyway would be a
    // route this file cannot check, which is the thing the `control` kind exists to be.
  },

  {
    file: "components/BlocksPanel.tsx",
    says: "No Blocks yet.",
    kind: "list",
    routes: [{ chord: "pane.new" }],
  },

  {
    file: "components/CommandHistory.tsx",
    says: "Commands appear here as you run them",
    kind: "list",
    // Deliberately the way back rather than ⌘T. The chord resolves from inside an
    // overlay — `Keymap.resolve` falls back to the `global` bindings — so offering it
    // would open a shell behind a picker that is still covering the screen.
    routes: [{ chord: "overlay.close" }],
  },

  {
    file: "components/CommandPalette.tsx",
    says: "The palette covers actions and the chords they are bound to",
    kind: "no-match",
  },

  {
    file: "components/CommandPalette.tsx",
    says: null,
    kind: "prompt",
    because:
      "The rows are replaced by the question a row asked, and the question is the row's: " +
      "`Ask.prompt`, written where the row is built. One row uses it, renaming the " +
      "active tab, which has nowhere else to take a name from, and its sentence is " +
      "written at that row rather than here. What this file can " +
      "still read is the branch beside it, which says that an empty box sends nothing " +
      "rather than leaving a Return that appears to have been ignored.",
  },

  {
    file: "components/CompletionMenu.tsx",
    says: null,
    kind: "unavailable",
    because:
      "`EmptyReason` in the same file, which is five branches: no readable command line, " +
      "an empty prompt, a shell still answering, a driver that failed, and a shell that " +
      "answered with nothing. Each carries its own reason, which is what this kind owes.",
  },

  {
    file: "components/ConnectionsPanel.tsx",
    says: "Looking for shells, hosts, sessions and devices",
    kind: "pending",
  },
  {
    file: "components/ConnectionsPanel.tsx",
    says: "None yet.",
    kind: "list",
    routes: [{ control: "name" }],
  },
  {
    file: "components/ConnectionsPanel.tsx",
    says: "No shell was found on this machine.",
    kind: "list",
    routes: [{ control: "Rescan" }],
  },
  {
    file: "components/ConnectionsPanel.tsx",
    says: "No hosts in ~/.ssh/config.",
    kind: "list",
    routes: [{ control: "Rescan" }],
  },
  {
    file: "components/ConnectionsPanel.tsx",
    says: "An arrangement is the tabs and panes you are in",
    kind: "list",
    // Two branches, and the second one is the reason this is written twice: the control
    // it names is not drawn when nothing open can be reopened, so the sentence asks the
    // same question the row below it asks.
    routes: [{ control: "Save this arrangement" }, { path: "no arrangement to save" }],
    because:
      "With no restartable pane open there is no Save control on screen to name, so the " +
      "sentence says what an arrangement is and why there is none rather than pointing " +
      "at a button that is not there.",
  },

  {
    file: "components/ContextInspector.tsx",
    says: "No Thread in focus, so there is no activity to show.",
    kind: "list",
    routes: [{ chord: "surface.agents" }],
  },

  {
    file: "components/DebugSurface.tsx",
    says: "No log lines yet.",
    kind: "list",
    // A Thread is the source that fills this on purpose. The other two write here as a
    // consequence of something else — a pane exits, an adapter reports a diagnostic —
    // and offering a chord for "close a pane" as the way to fill a log would be pointing
    // at the wrong action to make the sentence come out.
    routes: [{ chord: "thread.new" }],
  },
  {
    file: "components/DebugSurface.tsx",
    says: "No line matches this filter.",
    kind: "no-match",
  },
  {
    file: "components/DebugSurface.tsx",
    says: "No command in this list reported an error or a warning.",
    kind: "list",
    // The dock fills from commands finishing, not from anything on this surface, so the
    // route is the surface a command is run on. Nothing here creates a diagnostic —
    // offering a control that did would be offering to fake one.
    routes: [{ chord: "surface.terminal" }],
  },
  {
    file: "components/DebugSurface.tsx",
    says: "Tervin could not read the recent commands",
    // The dock's own listing query failed, so it knows nothing about any command rather
    // than knowing that none reported anything. The sentence above it would be a claim
    // about every one of them, made on a read that never came back.
    kind: "unavailable",
  },
  {
    file: "components/DebugSurface.tsx",
    says: "reported an error or a warning and Tervin could not read",
    // Not a list that is empty: the summaries say these Blocks parsed into something and
    // the bodies did not come back. `readBlockDiagnostics` swallows the failure on
    // purpose — it runs on opening a surface rather than on a press — and this sentence
    // is where that silence stops being invisible.
    kind: "unavailable",
  },

  {
    file: "components/DirectoryJump.tsx",
    says: "Directories appear here as you cd into them.",
    kind: "list",
    routes: [{ chord: "overlay.close" }],
  },

  {
    file: "components/FileExplorer.tsx",
    says: "Nothing here.",
    kind: "list",
    routes: [{ chord: "pane.new" }],
  },

  {
    // The search failing, which is not the same as the search finding nothing. `says` is
    // null because the sentence is the host's own: a failing `path_complete` or a
    // failing `path_index_status` carries its reason back, and writing a replacement
    // here would mean the panel guessing at what went wrong.
    //
    // No route: there is nothing for a reader to press. Retrying is typing another
    // character, which they are already doing.
    file: "components/FileExplorer.tsx",
    says: null,
    kind: "unavailable",
    because:
      "the sentence is whatever the host said the search failed with, through describeError",
  },

  {
    file: "components/GitPanel.tsx",
    says: "This project is not a git repository.",
    kind: "unavailable",
  },

  {
    file: "components/HistorySurface.tsx",
    says: "Nothing to summarise yet.",
    kind: "derived",
  },

  {
    file: "surfaces/history/HistorySurface.tsx",
    says: "Nothing to summarise yet.",
    kind: "derived",
  },

  {
    file: "components/LedgerSurface.tsx",
    says: "Nothing has run yet.",
    kind: "list",
    // A shell, because that is genuinely what fills this list: a row appears when a
    // command finishes or a gate refuses one, and there is nothing on the Ledger surface
    // to press that would put one there. A control living here would be a way in that
    // does not exist.
    routes: [{ chord: "pane.new" }],
  },

  {
    file: "components/FileCompare.tsx",
    says: null,
    kind: "unavailable",
    because:
      "`diffLines`'s own sentence about two versions it would not line up, printed " +
      "verbatim the way the host's refusals are. It names both sizes, says both versions " +
      "are below unaligned, and says nothing has been written either way — which is the " +
      "reassurance that matters on a screen holding somebody's unsaved edit. Restating " +
      "it here would be a second copy of a sentence that has to stay exact.",
  },

  {
    file: "components/KeyReference.tsx",
    says: "This lists Tervin's own bindings",
    kind: "no-match",
  },

  {
    file: "components/MarkdownView.tsx",
    says: null,
    kind: "unavailable",
    because:
      "The refusal is the host's own sentence about a file it would not read, passed " +
      "through verbatim rather than restated here.",
  },
  {
    file: "components/MarkdownView.tsx",
    says: "This file is empty.",
    kind: "list",
    // Was `unavailable` on the argument that a file with nothing in it is a fact about
    // disk and there was no editor to offer. There is one now, so the sentence owes the
    // route the rest of them owe — and the recorded route is the *editable* branch. The
    // other branch is a file the host could not open for writing: it names no control on
    // purpose, because the panel deliberately draws none, and an empty state pointing at
    // a button that is not there is the failure this file exists to catch.
    routes: [{ control: "Edit" }],
  },

  {
    file: "components/Notebook.tsx",
    says: "Reading this project's notebooks",
    kind: "pending",
  },
  {
    file: "components/Notebook.tsx",
    says: "This project has no notebooks.",
    kind: "list",
    routes: [{ control: "New notebook" }],
  },
  {
    file: "components/Notebook.tsx",
    says: "This notebook is empty.",
    kind: "list",
    routes: [{ control: "Edit" }],
  },

  {
    file: "components/PasteHistory.tsx",
    says: "Paste history is switched off in Settings",
    kind: "list",
    routes: [{ chord: "settings.open" }, { chord: "overlay.close" }],
  },

  {
    file: "components/PathComplete.tsx",
    says: "Could not complete paths:",
    kind: "unavailable",
  },

  {
    file: "components/PathComplete.tsx",
    says: "Type to search the project's files.",
    kind: "prompt",
  },

  {
    file: "components/PlanSurface.tsx",
    says: "No Thread selected.",
    kind: "list",
    routes: [{ chord: "surface.agents" }],
  },
  {
    file: "components/PlanSurface.tsx",
    says: "This Thread has not proposed a plan.",
    kind: "list",
    // Two of the three arms offer a route, and they are the two where doing something
    // would produce a plan: a runtime that supports plan mode on a Thread not started in
    // it, and one whose support is conditional and says on what. The third arm is a
    // runtime that reports no plans at all, and a chord there would be an offer to try
    // again at something that cannot work — `unavailable` with the runtime's own reason
    // is what it draws.
    routes: [{ chord: "thread.new" }, { chord: "thread.new" }],
  },

  {
    file: "components/ProjectInstructions.tsx",
    says: "Could not read the project:",
    kind: "unavailable",
  },
  {
    file: "components/ProjectInstructions.tsx",
    says: "Looking for instruction files",
    kind: "pending",
  },
  {
    file: "components/ProjectInstructions.tsx",
    says: "No instruction files here.",
    kind: "list",
    routes: [{ path: "AGENTS.md at the project root" }],
    because:
      "An instruction file is committed by whoever wrote it and read by the agents, not " +
      "by Tervin — this panel lists what is there and writes none of it, so the sentence " +
      "names the file most agents read instead of offering a control that would.",
  },

  {
    file: "components/PromptHistory.tsx",
    says: "No agent prompts recorded yet.",
    kind: "list",
    routes: [{ chord: "thread.new" }],
  },

  {
    file: "components/ReviewPanel.tsx",
    says: null,
    kind: "list",
    routes: [{ path: "the worktree chooser above" }],
    because:
      "`emptyStateFor` in the same file, which is three sentences chosen by what is on " +
      "disk. There is no control to name and deliberately no chord: the thing that fills " +
      "Review is editing files, and Tervin never commits on your behalf — which is what " +
      "all three of them end by saying.",
  },
  {
    file: "components/ReviewPanel.tsx",
    says: "Select a file to see its diff.",
    kind: "prompt",
  },
  {
    file: "components/ReviewPanel.tsx",
    says: "is a binary file.",
    kind: "unavailable",
  },

  {
    file: "components/SavedCommands.tsx",
    says: "Nothing saved yet.",
    kind: "list",
    routes: [{ control: "Save a command" }],
  },

  {
    file: "components/SettingsPanel.tsx",
    says: "No host is allowed without asking.",
    kind: "list",
    routes: [{ control: "Always allow" }],
  },
  {
    file: "components/SettingsPanel.tsx",
    says: "Tervin could not read the audit log",
    kind: "unavailable",
  },
  {
    file: "components/SettingsPanel.tsx",
    says: "Nothing recorded yet.",
    kind: "list",
    routes: [{ path: "the rules engine's own writes" }],
    because:
      "An append-only log written by the rules engine when an agent asks to run " +
      "something. It is not a list anything in this dialog adds to, and it must not " +
      "read as one: the sentence says what writes an entry.",
  },

  // The same three, one directory over. Settings is a surface composed from the Glow
  // library since phase 2c, and Policy is where its clipboard consent and the audit log
  // are drawn; `components/SettingsPanel.tsx` stays on disk unread until 2c retires it,
  // which is why both files are recorded here and why neither entry covers the other.
  {
    file: "surfaces/settings/rules.tsx",
    says: "No host is allowed without asking.",
    kind: "list",
    routes: [{ control: "Always allow" }],
  },
  {
    file: "surfaces/settings/rules.tsx",
    says: "Tervin could not read the audit log",
    kind: "unavailable",
  },
  {
    file: "surfaces/settings/rules.tsx",
    says: "Nothing recorded yet.",
    kind: "list",
    routes: [{ path: "the rules engine's own writes" }],
    because:
      "An append-only log written by the rules engine when an agent asks to run " +
      "something. It is not a list anything in Settings adds to, and it must not " +
      "read as one: the sentence says what writes an entry.",
  },

  // The Tasks surface had three sites here, its sequences list, its triggers column and
  // its background-work list, and they went with the surface in phase 2b. The background
  // work is drawn by the Deck, whose own empty state is recorded above; the other two were
  // second readings of `.tervin/` that the Workflows panel and Settings → Triggers each
  // already draw, and both of those are still here with their `path` routes intact.

  {
    file: "components/ThreadPanel.tsx",
    says: "Describe a task in the composer below and send it with",
    kind: "list",
    routes: [{ chord: "composer.send" }],
  },
  {
    file: "components/ThreadPanel.tsx",
    says: "Nothing has happened on this Thread yet",
    // `pending` rather than `list`, and the kind carries no route because there is
    // nothing to offer: a Thread exists, it has been asked for something, and the only
    // honest thing to say is that nothing has come back. A chord under this would be
    // advice about a problem the reader does not have. The scan could not see this site
    // before, because the timeline drew no element at all for a Thread with no events:
    // the region was simply blank.
    // `ContextInspector.tsx` answers the same case one column over and on the same
    // screen, opening on this same clause and then naming what will appear. This column
    // stops at the absence rather than saying the rest of it twice on one screen.
    kind: "pending",
  },

  {
    file: "components/Triggers.tsx",
    says: "Your triggers could not be read:",
    kind: "unavailable",
  },
  {
    file: "components/Triggers.tsx",
    says: "Reading your triggers",
    kind: "pending",
  },
  {
    file: "components/Triggers.tsx",
    says: "You have no triggers.",
    kind: "list",
    routes: [{ control: "Add a trigger" }],
  },
  {
    file: "components/Triggers.tsx",
    says: "This project has no committed triggers.",
    kind: "list",
    routes: [{ control: "Open the project directory" }],
  },

  {
    file: "components/UniversalSearch.tsx",
    says: "Type to search what the open panes are holding",
    kind: "prompt",
  },
  {
    file: "components/UniversalSearch.tsx",
    says: "Blocks, prompts, files and commits were not searched.",
    kind: "unavailable",
  },
  {
    file: "components/UniversalSearch.tsx",
    says: null,
    kind: "unavailable",
    because:
      "The host's own sentence about a source that stood itself down, drawn verbatim. " +
      "`SearchReport.unavailable` is required to carry the reason, which is why this " +
      "file restates none of them.",
  },
  {
    file: "components/UniversalSearch.tsx",
    says: "and this build could not draw",
    kind: "unavailable",
  },
  {
    file: "components/UniversalSearch.tsx",
    says: null,
    kind: "no-match",
    because:
      "`SECTIONS[source].empty(query)` in the same file: one sentence per source, each " +
      "naming what that source searches so a miss says which. The sixth is written for a " +
      "source this build does not know, so a newer host cannot draw an empty box.",
  },

  {
    file: "components/Workflows.tsx",
    says: "Reading this project's workflows",
    kind: "pending",
  },
  {
    file: "components/Workflows.tsx",
    says: "This project has no workflows.",
    kind: "list",
    routes: [{ path: ".tervin/workflows/" }],
    because:
      "Tervin reads `.tervin/` and never writes it, so there is no control here that " +
      "would create a workflow and there must not be one. The sentence names the " +
      "directory and the format, which is what a reader can act on.",
  },

  {
    file: "components/WorkspaceDirectory.tsx",
    says: "Reading this project's .tervin/ directory",
    kind: "pending",
  },
  {
    file: "components/WorkspaceDirectory.tsx",
    says: "This project has no .tervin/ directory.",
    kind: "list",
    routes: [{ path: ".tervin/" }],
    because: "The same refusal as Workflows: this panel reads that directory and never writes it.",
  },
  {
    file: "components/WorkspaceDirectory.tsx",
    says: "and nothing in it yet.",
    kind: "list",
    routes: [{ path: ".tervin/" }],
    because:
      "The same refusal again, one level in. The sentence names which of the four kinds " +
      "of file is written by a control — notebooks — and that control is on another panel.",
  },

  {
    file: "design/glow/Empty.tsx",
    says: null,
    kind: "component",
    because:
      "The Glow library's `Empty`, and the one entry in this list that is not a site. It " +
      "draws `.empty` with no prose of its own: the absence, the sentence and the route " +
      "all arrive as props, which is why `says` is null and why the two kinds of check " +
      "below skip it. What it enforces instead is stronger than what this file can read " +
      "off a call site: its `route` prop is a union of the same three this table records, " +
      "so an empty state built from it cannot be written without one, where a hand-written " +
      "site can and six of them were. Every surface re-composed on to it lands here as a " +
      "site of its own with the sentence it passes in.",
  },
];

/**
 * Every component, and what it draws when there is nothing to draw.
 *
 * The exit criterion says "every list-rendering surface", which is only checkable if the
 * set of surfaces is enumerated rather than sampled. So this covers all of them, and the
 * ones with nothing to say carry the reason — because "renders no list" is a claim, and
 * three of these were true only until somebody added a list.
 */
// Composed surfaces pass their words and routes through props. Keep their sites in the
// census and assert the rendered route instead of guessing values out of a hook.
const COMPOSED_SITES = [
  { file: "surfaces/ledger/LedgerSurface.tsx", testId: "ledger-empty", chord: "pane.new" },
  { file: "surfaces/ledger/LedgerSurface.tsx", testId: "ledger-nomatch", control: "Clear the search and filters" },
  // Four, because the Threads column answers three different things at zero and a fourth
  // when a query matches none of them. "None", "not read yet" and "could not be read" are
  // different claims and only the first is news: a relaunched window drew the first over a
  // database holding ten Threads, which was a false sentence about the one thing the
  // column exists to list. All three offer the same chord, because the same act fills the
  // list whichever is true.
  { file: "surfaces/terminal/ThreadsColumn.tsx", testId: "threads-empty", chord: "thread.new" },
  { file: "surfaces/terminal/ThreadsColumn.tsx", testId: "threads-empty", chord: "thread.new" },
  { file: "surfaces/terminal/ThreadsColumn.tsx", testId: "threads-empty", chord: "thread.new" },
  { file: "surfaces/terminal/ThreadsColumn.tsx", testId: "threads-nomatch", control: "Clear" },
  // Five on Agents. Three at zero, for the reason the Threads column has three: "none",
  // "not read yet" and "could not be read" are different claims and only the first is news.
  // One for a query or a filter that matches none of them, whose way out is the control
  // beside the sentence rather than a chord, because nothing is missing and the table is
  // full behind it.
  { file: "surfaces/agents/AgentsSurface.tsx", testId: "agents-empty", chord: "thread.new" },
  { file: "surfaces/agents/AgentsSurface.tsx", testId: "agents-empty", chord: "thread.new" },
  { file: "surfaces/agents/AgentsSurface.tsx", testId: "agents-empty", chord: "thread.new" },
  { file: "surfaces/agents/AgentsSurface.tsx", testId: "agents-nomatch", control: "Clear" },
  // And the fifth is the empty queue, which is the one empty state in the product that
  // deliberately does not point at anything that would fill it: nothing a person presses
  // puts a request there. An agent asking to run something does, which is not an action a
  // sentence could offer. What it offers instead is where the answers already given are
  // kept, because the question somebody brings to an empty queue is "did I miss one".
  {
    file: "surfaces/agents/AgentsSurface.tsx",
    testId: "agents-inbox-empty",
    chord: "surface.ledger",
  },
];

const SURFACES: Record<string, { lists: boolean; because?: string }> = {
  "surfaces/debug/DebugSurface.tsx": { lists: true },
  "App.tsx": {
    lists: false,
    because:
      "The switch between the surfaces, and no list of its own. The one empty state it " +
      "drew was the well's, 'No panes open.', and it moved with the well into " +
      "surfaces/terminal/TerminalSurface.tsx, where the sentence belongs to the thing " +
      "that is absent rather than to the window around it.",
  },
  "components/AgentDeck.tsx": { lists: true },
  // Was `lists: false` on the argument that the queue is absent entirely when nothing is
  // waiting, so there is no empty state to record. The redesign draws the band either
  // way — the reasoning is at the top of its `return` — and the sentence it draws at zero
  // is enumerated above like every other one.
  "components/ApprovalInbox.tsx": { lists: true },
  "components/ApprovalSheet.tsx": {
    lists: false,
    because:
      "Drawn only for a request that exists. Its three lists — reasons, categories, side " +
      "effects — are parts of that request, and each is already guarded by its own length.",
  },
  "components/BlocksPanel.tsx": { lists: true },
  "components/CommandHistory.tsx": { lists: true },
  "components/CommandPalette.tsx": { lists: true },
  "components/CompletionMenu.tsx": { lists: true },
  "components/CodeEditor.tsx": {
    lists: false,
    because:
      "One file, editable. It renders a single element for CodeMirror to mount into and " +
      "draws no list of its own — an empty file is an empty buffer with a cursor in it, " +
      "which is legible, and the two nothings that need a sentence are `MarkdownView`'s: " +
      "a file it refused to read, and a file with no characters that cannot be written.",
  },
  "components/FileCompare.tsx": { lists: true },
  "components/ConnectionsPanel.tsx": { lists: true },
  "components/ContextInspector.tsx": { lists: true },
  "components/DebugSurface.tsx": { lists: true },
  "components/DirectoryJump.tsx": { lists: true },
  "components/FileExplorer.tsx": { lists: true },
  "components/FileView.tsx": {
    lists: false,
    because:
      "The viewer's plain-text body. It draws one row per line of a file it is only " +
      "ever handed after `fs_read_text` answered, and the two nothings a file can be " +
      "— refused, or empty — are both answered by `MarkdownView` one level up, where " +
      "one sentence covers them for a rendered document and a printed file alike.",
  },
  "components/GitPanel.tsx": { lists: true },
  "components/HistorySurface.tsx": { lists: true },
  "surfaces/history/HistorySurface.tsx": { lists: true },
  "surfaces/history/PromptsAbout.tsx": {
    lists: false, because: "The preserved prompts disclosure contains prose and no list.",
  },
  "components/LedgerSurface.tsx": { lists: true },
  "surfaces/ledger/LedgerSurface.tsx": { lists: true },
  "surfaces/settings/SettingsSurface.tsx": {
    lists: false,
    because:
      "Its two Glow Empty call sites (the unbuilt sections, and the phase 8 notice beside the " +
      "notification rows) are registered by the settings folder's own census, " +
      "says_what_is_absent_and_which_phase_brings_it_on_every_unbuilt_section, which reads " +
      "them off the section module; SELF_CENSUSED below names the file for the walk.",
  },
  "surfaces/settings/rules.tsx": { lists: true },
  "surfaces/settings/about.tsx": { lists: false, because: "A version readout and links; no list." },
  "surfaces/settings/agents.tsx": { lists: false, because: "Profile controls; its rows are forms, not a list that can be empty." },
  "surfaces/settings/appearance.tsx": { lists: false, because: "Pickers and switches; the palette cards are a fixed set." },
  "surfaces/settings/controls.tsx": { lists: false, because: "The folder's row primitives; it draws no list of its own." },
  "surfaces/settings/keyboard.tsx": { lists: false, because: "The bindings table is never empty: every action has a row." },
  "surfaces/settings/ledger.tsx": { lists: false, because: "The seal's controls; the runs live on the Ledger surface." },
  "surfaces/settings/macos.tsx": { lists: false, because: "A fixed set of notification switches." },
  "surfaces/settings/terminal.tsx": { lists: false, because: "Shell and profile forms; the profile list always has the default row." },
  "surfaces/terminal/Composer.tsx": {
    lists: false,
    because:
      "One box and the controls around it. Its two lists are the held prompts and the " +
      "at-sign path picker, and both are absences rather than empty states: a composer " +
      "holding nothing draws no queue, and `PathComplete` one level down owns the " +
      "sentence for a query that matches no file.",
  },
  "surfaces/terminal/Dock.tsx": {
    lists: false,
    because:
      "The graph and the track. A fleet with no agents in it is the Glow `Graph`'s own " +
      "'No agents running', which is a panel inside a dock rather than a surface and has " +
      "no route out of it to offer; the absence of edges is a sentence of the dock's own " +
      "beside it, and it is not an empty state either, because the graph is not empty.",
  },
  "surfaces/agents/AgentsSurface.tsx": { lists: true },
  "surfaces/terminal/TerminalSurface.tsx": { lists: true },
  "surfaces/terminal/ThreadsColumn.tsx": { lists: true },
  "components/KeyReference.tsx": { lists: true },
  "components/Mark.tsx": { lists: false, because: "The mark: one inline SVG and no data." },
  "components/MarkdownView.tsx": { lists: true },
  "components/Notebook.tsx": { lists: true },
  "components/PaneTree.tsx": {
    lists: false,
    because:
      "A split node always has two children and a leaf has none to list. The workspace " +
      "with no panes in it is `App.tsx`'s empty state, one level up, because that is " +
      "where the tree is absent rather than empty.",
  },
  "components/PasteHistory.tsx": { lists: true },
  "components/PathComplete.tsx": { lists: true },
  "components/PlanSurface.tsx": { lists: true },
  "components/ProjectInstructions.tsx": { lists: true },
  "components/PromptHistory.tsx": { lists: true },
  "components/ReviewPanel.tsx": { lists: true },
  "surfaces/review/ReviewSurface.tsx": { lists: true },
  "components/SavedCommands.tsx": { lists: true },
  "components/SearchOverlay.tsx": {
    lists: false,
    because:
      "Find-in-terminal renders no rows: the matches are highlighted in the pane by " +
      "xterm, and the overlay carries a query field and a two-word readout of whether " +
      "the query matched. A sentence in a 62-pixel status column is not an empty state.",
  },
  "components/SettingsPanel.tsx": { lists: true },
  "components/Surface.tsx": {
    lists: false,
    because:
      "The redesign's shared vocabulary — the surface header, the filter chip, the data " +
      "table, the run row and the notice strip — and every list it draws is the call " +
      "site's, passed in as children. A `DataTable` with no rows under it draws its " +
      "header and stops, because what is missing and what to do about it are facts " +
      "about the surface rather than about a table. " +
      "**The empty state is deliberately not here.** It is two class names in " +
      "`base.css`, `.empty-lead` and `.empty-way`, and the sentences stay literal at " +
      "their call sites: the scan above finds every empty state by reading " +
      "`<div className=\"empty\">` out of the sources and matching the prose inside it, " +
      "so a component taking the sentence as a prop would leave one enumerated site " +
      "where there are sixty and nothing would fail to say so.",
  },
  "components/Shortcut.tsx": {
    lists: false,
    because: "One key cap. It is what the empty states in this table are drawn with.",
  },
  "components/UnbuiltSurface.tsx": {
    lists: false,
    because:
      "The four surfaces the v3 build has not written yet, each drawing the Glow " +
      "library's `Empty` rather than a `.empty` of its own, so the sentence is a prop " +
      "and the block the scan above reads is `design/glow/Empty.tsx`'s, recorded there. " +
      "What holds the words is the mounted claim below, " +
      "`every_surface_the_build_has_not_written_yet_says_so_and_names_the_specification`, " +
      "which reads each absence and its route off the rendered surface. That is stronger " +
      "than a recorded fragment, because it is what a reader sees.",
  },
  "components/TerminalPane.tsx": {
    lists: false,
    because:
      "The well. Scrollback lives inside xterm and never becomes React state, so there " +
      "is no list here to be empty — a pane with no output is a shell at a prompt, which " +
      "is not an empty state but the normal one.",
  },
  "components/ThemeEditor.tsx": {
    lists: false,
    because: "Sixteen fixed ANSI slots and three chromes. Neither can be empty.",
  },
  "components/ThreadPanel.tsx": { lists: true },
  "components/Triggers.tsx": { lists: true },
  "components/UniversalSearch.tsx": { lists: true },
  "components/Workflows.tsx": { lists: true },
  "components/WorkspaceDirectory.tsx": { lists: true },
};

describe("every empty state in the product is enumerated", () => {
  it("records_every_site_and_records_no_site_that_is_gone", () => {
    const found: string[] = [];
    const unmatched: string[] = [];
    const used = new Set<number>();

    for (const file of shippedSources()) {
      const source = read(file);
      for (const { line, block } of emptyBlocks(source)) {
        found.push(`${file}:${line}`);
        const text = plain(block);
        const index = SITES.findIndex(
          (site, i) =>
            !used.has(i) &&
            site.file === file &&
            (site.binding ? block.includes(`{...${site.binding}}`)
              : site.says === null ? text.replace(/\{[^}]*\}/g, "").trim() === "" : text.includes(site.says)),
        );
        if (index === -1) unmatched.push(`${file}:${line} — ${text.slice(0, 120)}`);
        else used.add(index);
      }
    }

    expect(
      unmatched,
      "an empty state with no entry in SITES. Add one, with the kind and the route.",
    ).toEqual([]);
    const stale = SITES.filter((_, i) => !used.has(i)).map((s) => `${s.file} — ${s.says}`);
    expect(stale, "an entry in SITES matching no element. Delete it with the sentence.").toEqual([]);
    // A floor rather than an equality, so adding an empty state does not fail here as
    // well as above — but low enough that a scan silently finding nothing fails loudly.
    expect(found.length).toBeGreaterThanOrEqual(50);
  });

  it("registers_the_history_glow_empty_sites_and_their_routes", () => {
    // Glow owns the .empty markup, so the site census reads the literal absence props.
    const history = read("surfaces/history/HistorySurface.tsx");
    const sites = [...history.matchAll(/<Empty\b[^>]*absent="([^"]+)"/g)].map((match) => match[1]);
    expect(sites.sort()).toEqual(["No Blocks match this filter.", "No Blocks yet."]);
    expect(history).toContain('action: "pane.new"');
    expect(history).toContain('label: "Clear filters", onPress: history.clearFilters');
  });

  it("accounts_for_every_component_and_not_for_a_component_that_is_gone", () => {
    const onDisk = shippedSources().filter((f) =>
      f === "App.tsx" || f.startsWith("components/") || f.startsWith("surfaces/"),
    );
    expect(Object.keys(SURFACES).sort()).toEqual(onDisk.sort());

    // The two halves have to agree: a file that owns sites is a file that renders lists,
    // and a file that renders lists has to own at least one site. Without this a
    // component could be marked `lists: false` and keep drawing an unrecorded empty box.
    const withSites = new Set([...SITES, ...COMPOSED_SITES].map((s) => s.file));
    for (const [file, surface] of Object.entries(SURFACES)) {
      expect(surface.lists, `${file}: marked as rendering lists`).toBe(withSites.has(file));
      if (!surface.lists) expect(surface.because, `${file}: no reason given`).toBeTruthy();
    }
  });
});

// A composed surface whose Empty sites are registered by their own census below rather than
// in COMPOSED_SITES: the Review surface spreads its two Empty props and
// `registers_every_Glow_Empty_call_in_the_review_surface` walks them by name. Two
// conventions for one census is a debt the retirement task settles; until then each file is
// counted once, here or there, and never nowhere.
const SELF_CENSUSED = new Set([
  "surfaces/review/ReviewSurface.tsx",
  "surfaces/settings/SettingsSurface.tsx",
  // History registers its two Glow Empty sites in SITES above and reads them off the surface
  // in its own case below; counted there, not here.
  "surfaces/history/HistorySurface.tsx",
  // Debug registers its five spread sites in SITES above with their bindings and checks
  // them mounted below.
  "surfaces/debug/DebugSurface.tsx",
]);

describe("composed surfaces keep their Empty sites in the census", () => {
  it("records_every_composed_empty_and_no_site_that_is_gone", () => {
    const found = shippedSources()
      .filter((file) => file.startsWith("surfaces/") && !SELF_CENSUSED.has(file))
      .flatMap((file) => [...read(file).matchAll(/<Empty\b/g)].map(() => file));
    for (const file of SELF_CENSUSED) expect(read(file)).toMatch(/<Empty\b/);
    expect(found.sort()).toEqual(COMPOSED_SITES.map((site) => site.file).sort());
    for (const site of COMPOSED_SITES) expect(read(site.file)).toContain(`data-testid="${site.testId}"`);
  });

  it("the_composed_ledger_empty_names_the_shell_chord_that_fills_it", async () => {
    vi.spyOn(api, "ledgerRecent").mockResolvedValue([]);
    const { container } = render(<LedgerSurface />);
    await waitFor(() => expect(container.querySelector('[data-testid="ledger-empty"] .empty')).not.toBeNull());
    const site = COMPOSED_SITES.find((entry) => entry.testId === "ledger-empty")!;
    const empty = container.querySelector(`[data-testid="${site.testId}"] .empty`)!;
    expect(empty.textContent).toContain("Nothing has run yet.");
    expect(empty.textContent).toContain("opens a shell");
    expect(empty.querySelectorAll("kbd")).toHaveLength(1);
    expect(empty.querySelector("kbd")?.textContent).toBe(chordFor(site.chord!));
  });

  it("the_composed_ledger_no_match_names_and_performs_its_clear_control", async () => {
    vi.spyOn(api, "ledgerRecent").mockResolvedValue([{
      id: "run", parent_id: null, actor: { kind: "human" }, intent: "cargo test",
      cwd: "/repo", repo_root: "/repo", worktree: null, branch: "main",
      started_at: "2026-01-01T00:00:00Z", ended_at: "2026-01-01T00:00:12Z",
      exit_code: 0, outcome: "ok", gate: "ungated", thread_id: null, block_id: null,
      cost_json: null, seq: 1, prev_hash: "0".repeat(64), hash: "a".repeat(64),
    }]);
    const { container } = render(<LedgerSurface />);
    await waitFor(() => expect(container.querySelectorAll(".glow-row")).toHaveLength(1));
    fireEvent.change(container.querySelector('[data-testid="ledger-search"]')!, { target: { value: "no match" } });
    const site = COMPOSED_SITES.find((entry) => entry.testId === "ledger-nomatch")!;
    const empty = container.querySelector(`[data-testid="${site.testId}"] .empty`)!;
    expect(empty.textContent).toContain("No run matches that.");
    expect(empty.textContent).toContain("one row this window loaded");
    const control = empty.querySelector("button")!;
    expect(control.textContent).toBe(site.control);
    fireEvent.click(control);
    expect(container.querySelectorAll(".glow-row")).toHaveLength(1);
    expect(container.querySelector('[data-testid="ledger-nomatch"]')).toBeNull();
  });
});

describe("the two rungs the stylesheet gives an empty state", () => {
  /** The shipped stylesheet, found from either working directory vitest may run in. */
  function baseCss(): string {
    for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
      const path = resolve(process.cwd(), candidate);
      if (existsSync(path)) return readFileSync(path, "utf8");
    }
    throw new Error(`base.css was not found from ${process.cwd()}`);
  }

  /** The declarations of one rule, by property. */
  function ruleOf(css: string, selector: string): Record<string, string> {
    const at = css.indexOf(`\n${selector} {`);
    expect(at, `base.css declares no ${selector} rule`).toBeGreaterThan(-1);
    const body = css.slice(at + selector.length + 4, css.indexOf("}", at));
    return Object.fromEntries(
      body
        .split(";")
        .map((d) => d.split(":").map((x) => x.trim()))
        .filter((pair) => pair.length === 2 && pair[0])
        .map((pair) => [pair[0]!, pair[1]!]),
    );
  }

  it("gives_a_surface_and_a_list_two_insets_and_one_ink", () => {
    // Two rungs because an empty state has two homes: what a surface draws instead of
    // its rows, and what one list draws while the groups around it still have some. The
    // ink is shared deliberately — an empty state is the same *kind* of sentence in both
    // places, and two greys for it would read as two different things being said.
    const css = baseCss();
    const surface = ruleOf(css, ".empty");
    const row = ruleOf(css, ".empty-row");

    expect(surface.padding).toBe("var(--sp-9)");
    expect(row.padding).toBe("var(--sp-2) var(--sp-6)");
    expect(row.color).toBe(surface.color);
    expect(surface.color).toBe("var(--tervin-muted)");
    // A measure on both, because these are paragraphs rather than labels and a sentence
    // running the width of a 2560px workspace is unreadable at either rung.
    expect(surface["max-width"]).toBe("62ch");
    expect(row["max-width"]).toBe("62ch");
  });

  it("uses_both_rungs_rather_than_declaring_one_nothing_wears", () => {
    // The failure spec 20 has hit twice: a rung defined, argued for, and read by nothing
    // — `--h-24` sat through four surfaces being built against it. A class is invisible
    // to `tokens.test.ts`, which tracks custom properties, so the check is here.
    const files = shippedSources();
    const wearing = (name: string) =>
      files.filter((f) => new RegExp(`className="${name}[" ]`).test(read(f)));
    expect(wearing("empty").length, ".empty is declared and worn by nothing").toBeGreaterThan(10);
    expect(wearing("empty-row").length, ".empty-row is declared and worn by nothing").toBeGreaterThan(
      4,
    );
  });
});

describe("an empty state names one action and the route to it", () => {
  const sites = SITES.map((site) => {
    const source = read(site.file);
    const block = emptyBlocks(source).find((b) =>
      site.binding ? b.block.includes(`{...${site.binding}}`) : site.says === null
        ? plain(b.block).replace(/\{[^}]*\}/g, "").trim() === ""
        : plain(b.block).includes(site.says),
    );
    return { site, block: block?.block ?? "", line: block?.line ?? 0 };
  });

  it("gives_every_empty_list_exactly_one_route_per_branch", () => {
    for (const { site, block, line } of sites) {
      if (site.kind !== "list") continue;
      const where = `${site.file}:${line}`;
      expect(site.routes, `${where}: a list with no route`).toBeTruthy();
      expect(site.routes!.length, `${where}: a list with no route`).toBeGreaterThan(0);
      // Spread sites are checked against the hook's rendered result below, since their
      // JSX deliberately carries no route literals for a static scan to read.
      if (site.binding) continue;

      const chords = site.routes!.flatMap((r) => ("chord" in r ? [r.chord] : []));
      const controls = site.routes!.flatMap((r) => ("control" in r ? [r.control] : []));
      const paths = site.routes!.flatMap((r) => ("path" in r ? [r.path] : []));

      // Every recorded chord is written at the site, and every chord written at the site
      // is recorded. One direction alone lets a second offer arrive unrecorded.
      expect(shortcutsIn(block).sort(), `${where}: chords`).toEqual([...chords].sort());
      for (const control of controls) {
        expect(controlsIn(block), `${where}: names the control "${control}"`).toContain(control);
      }
      if (paths.length > 0) {
        expect(site.because, `${where}: a path route with no reason`).toBeTruthy();
      }
    }
  });

  it("never_offers_a_key_that_nothing_dispatches", () => {
    // The honesty rule at the smallest scale it operates at. Three ids in `ACTION_STATUS`
    // are `where: "none"` — they are in the bindings table, they are rebindable in
    // Settings, and pressing them does nothing at all. A key cap for one of those in an
    // empty state is a dead end wearing the costume of a way out.
    const offered = SITES.flatMap((s) => s.routes ?? []).flatMap((r) =>
      "chord" in r ? [r.chord] : [],
    );
    // Thirteen routes across eleven surfaces — two of the surfaces draw one of two
    // sentences depending on state. A floor rather than an equality, so adding a route
    // does not fail here; low enough that the list emptying out does.
    expect(offered.length, "no empty state offers a chord at all").toBeGreaterThanOrEqual(13);
    for (const id of offered) {
      const status = ACTION_STATUS[id];
      expect(status, `${id} is offered by an empty state and is not a known action`).toBeTruthy();
      expect(status!.where, `${id} is offered by an empty state and nothing dispatches it`).not.toBe(
        "none",
      );
    }
  });

  it("says_something_rather_than_apologising", () => {
    // The rule this slice exists for, and it is a claim about *shape* rather than about
    // length. "Nothing here." is one statement: it reports the absence and stops, which
    // is the apology form. An empty state is two — what is absent, and what to do about
    // it — and the second one is what six of these sites did not have. Counted on the
    // literal prose with interpolations removed, so a value supplied at runtime cannot
    // stand in for a sentence somebody wrote. The palette's own model is exactly two
    // ("No matches. ⌘⏎ runs it in the focused pane."), and so is the shortest one that
    // ships: "No panes open. ⌘T opens a shell."
    for (const { site, block, line } of sites) {
      if (site.says === null) continue;
      const text = plain(block);
      if (site.kind === "list" || site.kind === "derived") {
        // A sentence boundary is punctuation followed by space, which is why `AGENTS.md`
        // and `.tervin/workflows/` do not count as two: the split needs the space.
        const statements = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 2);
        expect(
          statements.length,
          `${site.file}:${line} — "${text}" reports the absence and offers nothing`,
        ).toBeGreaterThanOrEqual(2);
      } else {
        // The other four kinds owe something different and mostly unmeasurable — a
        // reason, or what was searched — and some of them are honestly one statement: a
        // read that has not answered owes the fact that it is running and nothing else.
        // So this is a floor against a blank, not a claim about shape.
        //
        // "This file is empty." used to be the example here, on the grounds that it was
        // the whole truth about a file with no blocks in it and there was no editor to
        // offer. There is one now, and that site moved to `list` with the control that
        // fills it — which is the rule working rather than an exception being retired.
        expect(text.length, `${site.file}:${line} — "${text}" says nothing`).toBeGreaterThan(15);
      }
    }
  });

  it("keeps_the_route_of_last_resort_rare_and_argued", () => {
    // `path` is the honest answer where Tervin refuses to write the thing that would fill
    // the list, and it is also the easiest route to reach for when writing a sentence is
    // hard. Pinned by name so a new one is a decision made here rather than a drift.
    //
    // Seven since phase 2b, and the two that left were the Tasks surface's: its
    // sequences list, which was the same `.tervin/` refusal the Workflows panel still
    // carries, and its triggers group, whose route was a chord already drawn two lines
    // above it. Both went with the surface rather than being argued away.
    //
    // The four surfaces the build has not written yet are deliberately not in this
    // count. They route by `path` too, at the Glow `Empty` rather than at a site of
    // their own, and the reason is the same refusal one level up: nothing a reader can
    // press builds a surface, so the sentence names the specification. They are counted
    // by `UNBUILT` and asserted in the mounted half.
    const paths = SITES.filter((s) => (s.routes ?? []).some((r) => "path" in r));
    expect(paths.map((s) => `${s.file}: ${s.says ?? "(computed)"}`)).toEqual([
      "components/ConnectionsPanel.tsx: An arrangement is the tabs and panes you are in",
      "components/ProjectInstructions.tsx: No instruction files here.",
      "components/ReviewPanel.tsx: (computed)",
      "components/SettingsPanel.tsx: Nothing recorded yet.",
      // The audit log again, on the surface that draws it now. It is the same refusal
      // rather than an eighth: the rules engine writes the log and Settings reads it, and
      // the entry above it goes when 2c retires the file that one names.
      "surfaces/settings/rules.tsx: Nothing recorded yet.",
      "components/Workflows.tsx: This project has no workflows.",
      "components/WorkspaceDirectory.tsx: This project has no .tervin/ directory.",
      "components/WorkspaceDirectory.tsx: and nothing in it yet.",
    ]);
    for (const site of paths) expect(site.because, `${site.file}: no reason`).toBeTruthy();
  });

  it("requires_a_reason_wherever_the_sentence_comes_from_somewhere_else", () => {
    // A block with no literal text in it is a block whose sentence this file cannot read.
    // The reason is what a later reader has instead — without it, an empty state could be
    // emptied of its prose and this scan would go on passing.
    for (const site of SITES) {
      if (site.says !== null) continue;
      expect(site.because, `${site.file}: a computed sentence with no note`).toBeTruthy();
    }
  });
});

// ---------------------------------------------------------------- the mounted half

/** The chord a stock keymap prints for an action, which is what a key cap must hold. */
function chordFor(action: string): string {
  const chord = keymapFor({}).keysFor(action);
  if (!chord) throw new Error(`${action} is unbound in the default keymap`);
  return chord;
}

/**
 * The empty state a surface drew, and the single key cap in it.
 *
 * Two assertions in one helper because they are one claim: a reader sees one route. A
 * `.empty` holding two key caps is a menu, and a `.empty` holding none has gone back to
 * being an apology — neither is visible from the source scan, which reads branches it
 * cannot know are exclusive.
 */
function routeOf(container: HTMLElement): { text: string; caps: string[] } {
  const nodes = [...container.querySelectorAll(".empty, .empty-row")];
  expect(nodes.length, "no empty state was drawn").toBeGreaterThan(0);
  const node = nodes[0] as HTMLElement;
  return {
    text: node.textContent ?? "",
    caps: [...node.querySelectorAll("kbd")].map((k) => k.textContent ?? ""),
  };
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  installBrowserGaps();
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    blocks: [],
    runningBlocks: {},
    finishedBlocks: {},
    threads: {},
    activeThreadId: null,
    tasks: [],
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    dismissedNotices: [],
    pendingApprovals: [],
    gitStatus: null,
    connections: null,
    layouts: null,
    keybindings: {},
    inspectorPin: null,
  });
});

afterEach(cleanup);

describe("a surface with nothing in it offers the chord that fills it", () => {
  it("registers_each_debug_empty_binding_with_the_words_and_routes_the_hook_returns", async () => {
    vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
    vi.spyOn(api, "on").mockResolvedValue(() => {});
    const { result } = renderHook(() => useDebug());
    await act(async () => {});
    const registered = SITES.filter((site) => site.file === "surfaces/debug/DebugSurface.tsx");
    expect(registered.map((site) => site.binding).sort()).toEqual(
      Object.keys(result.current.empty).map((key) => `debug.empty.${key}`).sort(),
    );
    for (const site of registered) {
      const key = site.binding!.split(".").at(-1)! as keyof typeof result.current.empty;
      const empty = result.current.empty[key];
      expect(empty.absent.length).toBeGreaterThan(15);
      if (site.kind === "list") {
        expect(empty.route.kind).toBe("chord");
        if (empty.route.kind === "chord") {
          expect(site.routes).toEqual([{ chord: empty.route.action }]);
        }
      } else {
        expect(empty.route.kind).toBe("control");
      }
    }
  });

  it("the_deck_offers_the_chord_that_starts_a_thread", () => {
    // The history read has to have answered. "None", "not read yet" and "could not be
    // read" are three sentences now and only the first is the one this is about.
    useWorkspace.setState({ threadsLoaded: "loaded" });
    const { container } = render(<AgentDeck />);
    const { text, caps } = routeOf(container);
    expect(text).toContain("No agent Threads yet");
    expect(caps).toEqual([chordFor("thread.new")]);
  });

  it("the_thread_timeline_offers_the_chord_that_sends_a_prompt", () => {
    const { container } = render(<ThreadPanel />);
    const { text, caps } = routeOf(container);
    expect(text).toContain("Describe a task in the composer below");
    expect(caps).toEqual([chordFor("composer.send")]);
  });

  it("the_plan_surface_offers_the_chord_that_reaches_agents", () => {
    const { container } = render(<PlanSurface />);
    const { text, caps } = routeOf(container);
    expect(text).toContain("No Thread selected");
    expect(caps).toEqual([chordFor("surface.agents")]);
  });

  /**
   * A Thread with the plan capability the case is about, and its runtime's launch modes.
   *
   * Both, because the empty state needs both and they answer different questions.
   * `plan_mode` is what the runtime can do; `launch_options[runtime].modes` is whether
   * anything in the composer can ask it to. `modes: []` is not an omission in the Codex
   * case below — it is exactly what `CodexRuntime` declares.
   */
  function planThread(
    plan: unknown,
    runtimeId: string,
    modes: api.LaunchChoice[],
  ): void {
    useWorkspace.setState({
      activeThreadId: "thr_plan",
      threads: {
        thr_plan: {
          id: "thr_plan",
          profileId: "p1",
          runtimeId,
          title: "look at the parser",
          state: "executing",
          events: [],
          capabilities: { plan_mode: plan } as unknown as api.Capabilities,
          permissions: null,
          paneId: null,
          info: null,
        } as unknown as ThreadView,
      },
      agents: {
        profiles: [],
        default_profile: null,
        launch_options: { [runtimeId]: { models: [], efforts: [], modes } },
        tiers: {},
        profiles_path: "",
        mcp_path: "",
      } as unknown as api.AgentsOverview,
    });
  }

  /** The Start mode option Claude Code's adapter declares, as it declares it. */
  const PLAN_MODE: api.LaunchChoice = { value: "plan", label: "Plan" };

  it("the_plan_surface_offers_a_new_thread_when_the_runtime_can_plan_and_this_one_did_not", () => {
    // The distinction the second empty state exists for. A runtime that supports plan
    // mode and a Thread that was not started in it is the one case where doing something
    // else would produce a plan; a runtime that reports none is `unavailable` and gets no
    // offer at all, which the source scan records and this proves is not a chord.
    planThread({ level: "supported" }, "claude-code", [PLAN_MODE]);
    const { container } = render(<PlanSurface />);
    const { text, caps } = routeOf(container);
    expect(text).toContain("has not proposed a plan");
    expect(caps).toEqual([chordFor("thread.new")]);
  });

  it("the_plan_surface_says_what_a_conditional_plan_capability_is_conditional_on", () => {
    // `Partial` used to fall into the arm that says "This runtime does not report
    // plans", which for Claude Code is false twice over — it reports them by two
    // routes, each with a condition. The note is the capability's own sentence and is
    // shown verbatim, which is the whole meaning of `Partial`: a reader waiting for a
    // plan learns why one has not arrived rather than being told it never will.
    const note =
      "Two routes, each with a condition. `ExitPlanMode` is only offered to a session " +
      "started in plan mode; otherwise a file written into the plans directory is the plan.";
    planThread({ level: "partial", note }, "claude-code", [PLAN_MODE]);
    const { container } = render(<PlanSurface />);
    const { text, caps } = routeOf(container);
    expect(text).toContain(note);
    expect(text).not.toContain("does not report plans");
    expect(caps).toEqual([chordFor("thread.new")]);
    expect(text).toContain("Start mode: Plan");
  });

  it("the_plan_surface_offers_no_start_mode_to_a_runtime_that_has_none", () => {
    // Codex, verbatim, and the pair that comes apart. It declares `plan_mode: Partial`
    // — it reports a plan when it makes one — and no launch modes whatsoever, because
    // `codex exec` has no flag to ask for planning and `session_metadata` says offering
    // a picker would be offering something that cannot work. Keyed on the level alone,
    // the surface printed that note and then told the reader to set a Start mode that no
    // composer draws, contradicting the sentence one line above it.
    const note =
      "Codex reports a plan when it makes one, but `codex exec` has no way to ask for " +
      "plan mode.";
    planThread({ level: "partial", note }, "codex", []);
    const { container } = render(<PlanSurface />);
    const { text, caps } = routeOf(container);
    expect(text).toContain(note);
    expect(text).not.toContain("Start mode");
    // And no route offered either: `New Thread` is only an answer because of the mode
    // you would set in it, so without the mode it is not one.
    expect(caps).toEqual([]);
  });

  it("the_blocks_panel_offers_the_chord_that_opens_a_shell", () => {
    const { container } = render(<BlocksPanel />);
    const { text, caps } = routeOf(container);
    expect(text).toContain("No Blocks yet");
    expect(caps).toEqual([chordFor("pane.new")]);
  });

  it("the_history_surface_puts_one_route_on_the_screen_and_not_one_per_column", async () => {
    // The rule at the level above a single element. Both of History's columns are empty
    // on a fresh profile and both draw an empty state; the list owns the route and the
    // summary beside it says what it will hold. Before this, both said "⌘T opens a
    // shell" — the same offer twice, six inches apart, which reads as two things to do.
    vi.spyOn(api, "blockTagsAll").mockResolvedValue([]);
    vi.spyOn(api, "blockHostsAll").mockResolvedValue([]);
    const { container } = render(<HistorySurface />);
    await waitFor(() => expect(container.querySelector(".empty")).toBeTruthy());

    const caps = [...container.querySelectorAll(".empty kbd, .empty-row kbd")].map(
      (k) => k.textContent,
    );
    expect(caps, "History put more than one way in on one screen").toEqual([chordFor("pane.new")]);

    const list = container.querySelector(".empty") as HTMLElement;
    expect(list.textContent).toContain("No Blocks yet");
    const summary = container.querySelector('[data-testid="history-summary-empty"]') as HTMLElement;
    expect(summary, "the summary column drew nothing").toBeTruthy();
    expect(summary.textContent).toContain("Nothing to summarise yet");
    expect(summary.querySelector("kbd")).toBeNull();
  });

  it("the_history_no_match_route_clears_the_filters_instead_of_offering_another_shell", async () => {
    vi.spyOn(api, "blockTagsAll").mockResolvedValue([]);
    vi.spyOn(api, "blockHostsAll").mockResolvedValue([]);
    const { container } = render(<HistorySurface />);
    fireEvent.click(screen.getByRole("button", { name: "Noted 0" }));
    const empty = container.querySelector(".empty")!;
    expect(empty.textContent).toContain("No Blocks match this filter.");
    expect(empty.querySelector("kbd")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(container.querySelector(".empty")?.textContent).toContain("No Blocks yet."));
    expect(container.querySelectorAll(".empty kbd")).toHaveLength(1);
  });

  it("the_file_explorer_offers_the_chord_that_opens_a_shell", async () => {
    vi.spyOn(api, "fsListDir").mockResolvedValue([]);
    const { container } = render(<FileExplorer />);
    await waitFor(() => expect(container.querySelector(".empty")).toBeTruthy());
    const { text, caps } = routeOf(container);
    expect(text).toContain("Nothing here");
    expect(caps).toEqual([chordFor("pane.new")]);
  });

  it("the_inspector_offers_the_chord_that_reaches_agents_when_no_thread_is_in_focus", () => {
    const { container } = render(<ContextInspector />);
    const node = container.querySelector('[data-testid="inspector-activity-empty"]') as HTMLElement;
    expect(node, "the inspector drew no empty activity state").toBeTruthy();
    expect(node.textContent).toContain("No Thread in focus");
    expect([...node.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual([
      chordFor("surface.agents"),
    ]);
  });

  it("the_command_history_offers_the_way_back_to_the_pane", async () => {
    vi.spyOn(api, "commandHistory").mockResolvedValue([]);
    const { container } = render(<CommandHistory />);
    await waitFor(() => expect(container.querySelector(".empty")).toBeTruthy());
    const { text, caps } = routeOf(container);
    expect(text).toContain("Commands appear here as you run them");
    expect(caps).toEqual([chordFor("overlay.close")]);
  });

  it("the_directory_picker_offers_the_way_back_to_the_pane", async () => {
    vi.spyOn(api, "recentDirectories").mockResolvedValue([]);
    const { container } = render(<DirectoryJump />);
    await waitFor(() => expect(container.querySelector(".empty")).toBeTruthy());
    const { text, caps } = routeOf(container);
    expect(text).toContain("Directories appear here as you cd into them");
    expect(caps).toEqual([chordFor("overlay.close")]);
  });

  it("the_paste_picker_offers_settings_when_it_is_switched_off_and_the_pane_when_it_is_on", () => {
    useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, pasteHistory: false } });
    const off = render(<PasteHistory />);
    expect(routeOf(off.container).caps).toEqual([chordFor("settings.open")]);
    expect(routeOf(off.container).text).toContain("switched off in Settings");
    cleanup();

    useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, pasteHistory: true } });
    const on = render(<PasteHistory />);
    expect(routeOf(on.container).caps).toEqual([chordFor("overlay.close")]);
    expect(routeOf(on.container).text).toContain("What you copy or paste inside Tervin");
  });

  it("the_prompt_history_offers_the_chord_that_starts_a_thread", async () => {
    vi.spyOn(api, "promptsSearch").mockResolvedValue([]);
    vi.spyOn(api, "historyRetention").mockRejectedValue(new Error("no host"));
    const { container } = render(<PromptHistory />);
    await waitFor(() => expect(container.querySelector(".empty")).toBeTruthy());
    const { text, caps } = routeOf(container);
    expect(text).toContain("No agent prompts recorded yet");
    expect(caps).toEqual([chordFor("thread.new")]);
  });
});

describe("a surface with no chord names a control that is on screen", () => {
  /** The accessible names of every button drawn, which is what a sentence may name. */
  function buttons(container: HTMLElement): string[] {
    return [...container.querySelectorAll("button")].map((b) => (b.textContent ?? "").trim());
  }

  it("the_saved_commands_picker_names_the_button_that_writes_one", async () => {
    vi.spyOn(api, "savedCommands").mockResolvedValue([]);
    const { container } = render(<SavedCommands />);
    await waitFor(() => expect(container.querySelector(".empty")).toBeTruthy());
    expect(routeOf(container).text).toContain("Save a command");
    expect(buttons(container)).toContain("Save a command");
  });

  it("the_notebooks_panel_names_the_button_that_writes_one", async () => {
    vi.spyOn(api, "notebooks").mockResolvedValue({
      present: true,
      notebooks: [],
      problems: [],
      truncated: false,
      project_root: "/proj",
    } as unknown as api.NotebookList);
    const { container } = render(<Notebook />);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="notebooks-empty"]')).toBeTruthy(),
    );
    expect(container.querySelector('[data-testid="notebooks-empty"]')!.textContent).toContain(
      "New notebook",
    );
    expect(buttons(container)).toContain("New notebook");
  });

  it("the_connections_panel_says_what_an_empty_shell_list_and_an_empty_ssh_list_mean", async () => {
    // Two lists that used to draw a heading over a band with nothing under it. A machine
    // with no shell on it is the state where the panel has the most to say and said the
    // least, and the two are separately reachable — this seeds both at once because they
    // are both consequences of one scan coming back with nothing.
    vi.spyOn(api, "connectionProfiles").mockResolvedValue({
      profiles: [],
      unreadable: [],
    } as unknown as api.SavedConnections);
    vi.spyOn(api, "sshKeyStatus").mockResolvedValue([]);
    useWorkspace.setState({
      connections: {
        shells: [],
        ssh_hosts: [],
        ssh_warnings: [],
        multiplexers: [],
        wsl: [],
      } as unknown as api.Connections,
      layouts: { configurations: [], unreadable: [] },
    });
    const { container } = render(<ConnectionsPanel />);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="connections-shells-empty"]')).toBeTruthy(),
    );
    const shells = container.querySelector('[data-testid="connections-shells-empty"]')!;
    const ssh = container.querySelector('[data-testid="connections-ssh-empty"]')!;
    expect(shells.textContent).toContain("Rescan");
    expect(ssh.textContent).toContain("~/.ssh/config");
    expect(ssh.textContent).toContain("Rescan");
    expect(buttons(container)).toContain("Rescan");

    // And the group heading no longer reports the same absence the row below it reports.
    // Two sentences for one fact is how one of them comes to be the stale one — the hint
    // says what the group *is*, in both states, and the row says what to do about it
    // being empty. Both halves asserted, because deleting the branch and deleting the
    // hint look identical from the negative assertion alone.
    expect(container.textContent).toContain("Read from ~/.ssh/config");
    expect(container.textContent).not.toContain("No hosts found in ~/.ssh/config");
  });

  it("names_no_control_that_the_surface_does_not_draw", () => {
    // The claim that makes a `control` route worth more than prose: every label recorded
    // in SITES is a button somebody can press. The five surfaces above are mounted, which
    // is the stronger check; this covers the other five, which live inside the Settings
    // dialog and a notebook and are exercised by their own suites.
    //
    // `<button>` and `<label>` and nothing else, and that is not pedantry — the first
    // draft searched for the label between any two angle brackets, and a mutation
    // renaming the Save a command *button* passed it, because a `<span className="label">`
    // two hundred lines away carries the same words as the overlay's heading. A sentence
    // that says "Save a command below" is pointing at a control, and a heading is not
    // one. `<label>` is in because one of the ten controls is a checkbox — "Ticking
    // Always allow on a request adds one here" — and a tick is a control that is pressed
    // by its label rather than by a button.
    const labels = new Set<string>();
    for (const file of Object.keys(SURFACES)) {
      const source = read(file);
      for (const tag of ["button", "label"] as const)
      for (let at = source.indexOf(`<${tag}`); at !== -1; at = source.indexOf(`<${tag}`, at + 1)) {
        let depth = 0;
        let j = at;
        while (j < source.length) {
          if (source.startsWith(`<${tag}`, j)) {
            depth += 1;
            j += tag.length + 1;
          } else if (source.startsWith(`</${tag}>`, j)) {
            depth -= 1;
            j += tag.length + 3;
            if (depth === 0) break;
          } else {
            j += 1;
          }
        }
        // Braces first and balanced, because a handler is `onClick={(e) => {…}}` and
        // both the arrow and the nested body defeat a lazy match: stripping tags first
        // would end the opening tag on the `>` inside the arrow and leave half the
        // attributes standing in for the label.
        labels.add(
          stripBraces(source.slice(at, j))
            .replace(/<[^>]*>/g, " ")
            .replace(/\s+/g, " ")
            .trim(),
        );
      }
    }

    const controls = SITES.flatMap((s) => s.routes ?? []).flatMap((r) =>
      "control" in r ? [r.control] : [],
    );
    expect(controls.length).toBeGreaterThanOrEqual(8);
    for (const label of controls) {
      // Exact, or the label followed by the rest of a phrase — "Always allow from
      // {host}" is the checkbox a sentence calls "Always allow". Deliberately not a
      // substring match anywhere in the string: "name" is a real control label and
      // would match half the interface.
      const drawn = [...labels].some((l) => l === label || l.startsWith(`${label} `));
      expect(drawn, `no button or label draws the control "${label}"`).toBe(true);
    }
  });
});

describe("a workspace with nothing in it lands somewhere legible", () => {
  it("a_workspace_with_no_pane_left_says_how_to_open_one", async () => {
    // The other landing, and the one that would otherwise be a blank rectangle: the last
    // pane closed, or a first pane that never opened. Reached here by emptying the store
    // rather than by killing a PTY, which is stated rather than glossed — what is proven
    // is that `App` draws the sentence for that state and that the sentence carries the
    // user's own chord, not that a failed spawn arrives at it.
    resetWorkspace();
    const view = await mountApp();
    await act(async () => {
      useWorkspace.setState({ tabs: [], activeTabId: null, panes: {} });
    });

    // Inside the stack rather than the first `.empty` in the document: the Terminal
    // surface has three columns now, and a workspace with no panes in it usually has no
    // Threads either, so the column beside the well draws its own empty state first.
    const empty = view.container.querySelector(
      '[data-testid="terminal-stack"] .empty',
    ) as HTMLElement;
    expect(empty, "a workspace with no pane in it drew nothing at all").toBeTruthy();
    expect(empty.textContent).toContain("No panes open");
    expect([...empty.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual([
      chordFor("pane.new"),
    ]);
  });
});

describe("a surface the v3 build has not written yet", () => {
  /**
   * Every id `SURFACES` holds, and the four `UNBUILT` claims are not written.
   *
   * Aliased to `SHELL_SURFACES` on the import, because this file's own `SURFACES` is the
   * component census further up. Read through a function rather than once at the top of
   * the `describe` for a second reason: `UnbuiltSurface.tsx` imports `App.tsx` and
   * `App.tsx` imports it back, and the component reads the list at render time for that
   * same reason, which its own comment gives.
   */
  const lists = () => ({
    all: SHELL_SURFACES.map((surface) => surface.id),
    absent: UNBUILT.map((entry) => entry.surface),
  });

  /**
   * Every `s.surface === "id"` comparison `App.tsx` writes, which is how the surface area
   * decides what to render.
   *
   * Read as source rather than by mounting, because the claim is about the *set* of
   * surfaces the switch has a case for, and mounting answers one surface at a time. A
   * couple of these comparisons are outside the switch, which makes this a superset of
   * the switch's own ids and so makes the assertion below stronger rather than weaker: an
   * id in `UNBUILT` must not be compared against anywhere in that file.
   */
  function comparedInApp(): Set<string> {
    const source = read("App.tsx");
    const found = [...source.matchAll(/s\.surface === "([a-z]+)"/g)].map(([, id]) => id!);
    // A regex that had stopped matching would make the emptiness assertion below pass
    // against nothing at all, which is the one way this guard can go quiet.
    expect(found.length, "no surface comparison was found in App.tsx").toBeGreaterThan(5);
    return new Set(found);
  }

  /**
   * The list and the one list agree.
   *
   * `App.tsx` mounts `UnbuiltSurface` unconditionally, on every surface, and the component
   * decides for itself whether to draw. That is deliberate, so the set of unwritten
   * surfaces lives in one place; the cost is that an entry left behind when its surface is
   * built would paint "not built in this tree yet" over the thing that was built. Nothing
   * about that would look wrong in a diff, so it is a test.
   */
  it("names_only_surfaces_the_one_list_has_and_none_that_the_app_renders_a_component_for", () => {
    const { all, absent } = lists();
    expect(
      absent.filter((id) => !all.includes(id)),
      "UNBUILT names a surface that is not in SURFACES, so nothing would ever reach it",
    ).toEqual([]);

    const rendered = comparedInApp();
    expect(
      absent.filter((id) => rendered.has(id)),
      "a surface is both in UNBUILT and rendered by App.tsx, so the absence is drawn " +
        "over whatever was built. Delete the UNBUILT entry in the commit that builds it.",
    ).toEqual([]);

    // And the four are still four, in rail order, so the set moving is a decision made
    // here rather than a line that drifted.
    expect(absent).toEqual(["overview", "board", "runs", "insights"]);
  });

  /**
   * Each of the four, mounted, read for the two things it is allowed to say.
   *
   * The source scan cannot reach these: they draw the Glow library's `Empty`, so the
   * `.empty` block on disk is that component's and the words arrive as props. What is
   * asserted instead is what a reader sees: the absence names the surface, the route
   * names the specification, and the phase says when it arrives.
   *
   * **The label is the one list's**, looked up here the way the component looks it up, so
   * a surface renamed on the rail is renamed in the sentence on its face.
   *
   * **And that nothing else is on them.** The honesty rule's failure mode here is not a
   * missing sentence; it is a surface that looks built. A chip, a count or a control on
   * one of these would be a picture of a feature the tree does not have, so the claim is
   * that the whole surface is the sentence.
   */
  it("every_surface_the_build_has_not_written_yet_says_so_and_names_the_specification", () => {
    for (const entry of UNBUILT) {
      const label = SHELL_SURFACES.find((surface) => surface.id === entry.surface)!.label;
      const { container } = render(<UnbuiltSurface surface={entry.surface} />);
      const empty = container.querySelector(".empty") as HTMLElement;
      expect(empty, `${entry.surface} drew no empty state`).toBeTruthy();
      const text = empty.textContent ?? "";
      expect(text).toContain(`The ${label} surface is not built in this tree yet`);
      // The route: the specification, its section, and which phase writes the surface.
      expect(text).toContain(
        "docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md section 6",
      );
      expect(text).toContain(`${entry.phase} of the v3 build adds it`);
      // No key cap, because there is no key: nothing a reader presses builds a surface.
      expect([...empty.querySelectorAll("kbd")]).toHaveLength(0);
      // And nothing anywhere on the surface that could be read as a capability.
      expect(container.querySelectorAll("button")).toHaveLength(0);
      expect(container.querySelectorAll("input")).toHaveLength(0);
      cleanup();
    }
  });

  it("draws_nothing_at_all_on_a_surface_the_tree_does_have", () => {
    // The other direction, and the one that would be invisible: a component that drew its
    // absence over a built surface would put "not built yet" on top of the Ledger. The
    // eight are the complement rather than a list written here, so a surface built later
    // is covered by this the moment its `UNBUILT` entry goes.
    const { all, absent } = lists();
    const built = all.filter((id) => !absent.includes(id));
    // A floor rather than the arithmetic identity: `built` is derived as the complement, so
    // asserting it equals `all` minus `absent` is true by construction and would let an
    // absence list that grew to cover every surface pass this test over a zero-iteration loop.
    expect(built.length, "the complement is empty, so this test asserts nothing").toBeGreaterThan(0);
    for (const surface of built) {
      const { container } = render(<UnbuiltSurface surface={surface} />);
      expect(container.textContent, `${surface} was drawn as unbuilt`).toBe("");
      cleanup();
    }
  });
});

/** Both Glow call sites are recorded even though their words live in useChanges. */
const REVIEW_EMPTY_SITES = ["review.unavailable", "review.empty"];

describe("Review's Glow Empty sites", () => {
  beforeEach(() => {
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);
    vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
    useWorkspace.setState({ reviewFile: null, diffSideBySide: false });
  });

  it("registers_every_Glow_Empty_call_in_the_review_surface", () => {
    const calls = [...read("surfaces/review/ReviewSurface.tsx").matchAll(/<Empty\s+\{\.\.\.([^}]+)\}/g)]
      .map((match) => match[1]);
    expect(calls).toEqual(REVIEW_EMPTY_SITES);
  });

  it("gives_an_empty_checkout_its_absence_and_the_path_that_fills_it", async () => {
    const view = render(<ReviewSurface />);
    await waitFor(() => expect(view.getByTestId("review-empty").textContent).toContain("No uncommitted changes"));
    const empty = view.getByTestId("review-empty");
    expect(empty.querySelectorAll(".empty")).toHaveLength(1);
    expect(empty.querySelector(".glow-empty-route")!.textContent).toContain("Your project directory");
    expect(empty.textContent).toContain("Tervin never commits on your behalf.");
  });

  it("each_unbuilt_review_tab_names_phase_7_and_section_10_without_offering_an_action", async () => {
    const view = render(<ReviewSurface />);
    const tabs = view.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Changes", "Graph", "Conflicts", "Rebase", "Blame", "Stashes", "Pull requests", "Launchpad",
    ]);
    for (const tab of tabs.slice(1)) {
      fireEvent.click(tab);
      const empty = view.container.querySelector(".empty")!;
      expect(empty.textContent).toContain(`The ${tab.textContent} tab is not built in this tree yet`);
      expect(empty.textContent).toContain("docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md section 10");
      expect(empty.textContent).toContain("phase 7 of the v3 build adds it");
      expect(empty.querySelectorAll("button, input, select")).toHaveLength(0);
      expect(view.queryByTestId("review-files")).toBeNull();
      expect(view.container.textContent).not.toContain("Sends to github.com");
    }
    fireEvent.click(tabs[0]!);
    await waitFor(() => expect(view.queryByTestId("review-files")).not.toBeNull());
  });
});
