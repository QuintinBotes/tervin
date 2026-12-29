/**
 * The composer's one hook: where the next send goes, and what the button then says.
 *
 * Everything `ThreadPanel`'s composer decided is decided here, so `Composer.tsx` is JSX
 * and nothing else. Three of those decisions are load-bearing rather than cosmetic.
 *
 * **The route never moves by itself.** Two values and no third, and nothing reads the text
 * to choose between them: `docs/UNIVERSAL-INPUT.md` is the decision this implements, and an
 * `auto` arm would be the merged box it argues against, where a guess about intent either
 * executes prose or ships a command line to an agent.
 *
 * **The terminal route types and sends no Return.** `writeToPane` is the one door every picker
 * submits through and nothing here appends a carriage return: the Return is the user's,
 * pressed at a prompt where the line can be read. `lib/steprunner.ts` is the single
 * exception in `ui/src`, and its consent is given over a sequence listed in full first.
 *
 * **A label is a claim about what the press does.** "Type" on the terminal route, because
 * "Send" would name a wire this route deliberately stays off; "Hold" where Tervin is
 * keeping the prompt back rather than the runtime taking it; "Stop" only where the runtime
 * declared it can be interrupted, and a disabled Send with the runtime's own reason where
 * it did not.
 *
 * **`@` means two things on the agent route and both of them happen.** It attaches a file,
 * which is what `attachmentsFor` has always harvested out of the text, and it addresses a
 * live Thread, which is ruling R2's overturned half. The one picker offers both — the
 * Threads that match the typed token first, under the design's own heading, and the file
 * index below them — because a sigil that opens a list of Threads while quietly still
 * meaning a path in the text that is sent is two behaviours and one of them unseen.
 * What makes the Thread half honest is `addressed` below: the prompt is handed to that
 * Thread's session, so the mention is an address rather than a word.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../../lib/api";
import {
  describeError,
  NEW_THREAD_DRAFT,
  useWorkspace,
  type ThreadView,
} from "../../lib/store";
import { registerFileDropTarget, shellLineForPaths } from "../../lib/filedrop";
import { isSubmit } from "../../lib/editing";
import { deckGroup, inFlight, threadStatus } from "../../lib/threadstate";
import { t } from "../../lib/strings";
import { describeAttachment } from "../../lib/attach";
import { dropImages, imageLevel, imageRefusal, pasteImage } from "../../lib/images";
import { paneWriteRefusal, writeToPane } from "../../components/TerminalPane";
import { profileRows, shadowedProfileNote } from "../../lib/profiles";
import { usePromptMenus } from "../../components/PromptMenus";
import { beginSend, draftSent, useIsSending } from "../../lib/threadsend";

/**
 * Where the composer's next send goes.
 *
 * Re-declared here rather than imported from `ThreadPanel`, because this is the surface
 * that owns the route now and the old panel is on its way out. The union is the same two
 * members and the reason for having no third is on the docblock above.
 */
/** One offer in a picker. A row with `unavailable` is listed and cannot be chosen. */
export interface PickerRow {
  id: string;
  label: string;
  /** The runtime, drawn muted at the right of the row. */
  note?: string;
  /** Why this row cannot be chosen. Present means unavailable; the text is the reason. */
  unavailable?: string;
}

export interface PickerGroup {
  label: string;
  rows: PickerRow[];
}

export type ComposerRoute = "agent" | "terminal";

/**
 * How each gate is named where a refusal is drawn.
 *
 * The same words `handoff.rs` writes into the briefing itself, which is the point of the
 * table: a strip saying "denied by the runtime" over a briefing saying "refused by the
 * runtime that was working on it" would be two vocabularies for one fact.
 * `RefusedBy::phrase` is the original and a test reads it out of the Rust.
 *
 * `unattributed` has no phrase over there, because it exists for a line that matched
 * none, so this one is written here alone and says the absence rather than picking a
 * gate. Guessing would put Tervin's name on another runtime's decision, or the reverse.
 */
export const REFUSED_BY: Record<api.RefusedBy, string> = {
  get tervin_rules() { return t("thread.refusedBy.rules"); },
  get role() { return t("thread.refusedBy.role"); },
  get runtime() { return t("thread.refusedBy.runtime"); },
  get unattributed() { return t("thread.refusedBy.unattributed"); },
};

/**
 * Shorten a path for a line that has no room for it, without losing what identifies it.
 *
 * The home directory becomes a tilde, and a long path keeps its last few segments rather
 * than its first: cut from the left, every path on the machine shares the same opening.
 * The tail is what tells you which directory this is, and the element carries the whole
 * path in its tooltip so nothing is actually hidden.
 */
export function abbreviatePath(path: string): string {
  const home = /^\/Users\/[^/]+/.exec(path) ?? /^\/home\/[^/]+/.exec(path);
  const short = home ? `~${path.slice(home[0].length)}` : path;
  if (short.length <= 44) return short;

  const parts = short.split("/").filter(Boolean);
  const tail = parts.slice(-3).join("/");
  return `…/${tail}`;
}

/** What became of the worktree when a Thread ended, in one sentence a reader can act on. */
export function describeOutcome(outcome: api.WorktreeOutcome): string {
  switch (outcome.kind) {
    case "none":
      return t("thread.worktree.none");
    case "removed":
      return t("thread.worktree.removed", { path: outcome.path, branch: outcome.branch });
    case "branch_kept":
      // The commits are the point: `git branch -d` refuses a branch whose work is on no
      // other branch, and naming the branch is what makes that work reachable again.
      return t("thread.worktree.branchKept", {
        path: outcome.path,
        branch: outcome.branch,
        reason: outcome.reason,
      });
    case "kept":
      // Two whole sentences rather than one with a clause spliced in, because the count
      // of uncommitted files is a plural and a spliced clause cannot carry one.
      return outcome.uncommitted === null
        ? t("thread.worktree.kept", {
            path: outcome.path,
            branch: outcome.branch,
            reason: outcome.reason,
          })
        : t("thread.worktree.keptDirty", {
            path: outcome.path,
            branch: outcome.branch,
            n: outcome.uncommitted,
            reason: outcome.reason,
          });
  }
}

/**
 * A launch picker's tooltip: the chosen option's own note, plus who it applies to.
 *
 * Both halves are the adapter's or the product's rather than this file's, and either can
 * be absent: an option with no note beside a Thread that is not running has nothing to
 * say, and the picker then carries the question it answers instead of an empty string.
 */
export function describe(
  choices: readonly api.LaunchChoice[],
  value: string,
  scope: string,
): string | undefined {
  const note = choices.find((choice) => choice.value === value)?.note;
  return `${note ?? ""}${note ? " " : ""}${scope}`.trim() || undefined;
}

/**
 * The sentence above Send: which directory the prompt about to be sent is aimed at.
 *
 * Deliberately not `abbreviatePath`, and that is the whole point of it being its own
 * function rather than the header being trusted. The abbreviation is right for a header
 * and wrong for a check: a tilde hides which machine account this is, and eliding to the
 * last segments draws two sibling checkouts as lines that differ in the middle of a path
 * nobody is reading closely. A directory offered as evidence is offered in full.
 *
 * Four sentences because there are four different things to say, and the two absences are
 * said rather than skipped. A runtime that has reported no directory is not the same as a
 * project root Tervin has not read yet, and a guard that goes blank in exactly the states
 * where something is unknown is not a guard.
 *
 * What it does not claim is whether the edits will be isolated. Saying "in its own
 * worktree" before the Thread starts would be a capability upgraded on a tick box.
 */
export function sendDestination(
  continuesThread: boolean,
  reportedCwd: string | null,
  nextCwd: string | null,
  shareWorktree: boolean,
): string {
  if (continuesThread) {
    return reportedCwd
      ? t("thread.destination.running", { cwd: reportedCwd })
      : t("thread.destination.runningUnknown");
  }
  // `thread_start` with no directory is not a Thread with no directory: the host falls
  // back to its own project root, so the honest line names that fallback rather than going
  // quiet in the one moment before a Thread is started from nothing.
  if (!nextCwd) return t("thread.destination.projectRoot");
  return shareWorktree
    ? t("thread.destination.shared", { cwd: nextCwd })
    : t("thread.destination.own", { cwd: nextCwd });
}

/**
 * How tall the composer starts, in lines.
 *
 * Three is the floor and twenty-four is the ceiling, because the well above it is the
 * thing a reader is trying to see. Counted rather than measured with a `scrollHeight`
 * dance, which needs a layout pass per keystroke: a wrapped line is undercounted, which
 * errs toward a box slightly too short.
 *
 * **The floor was six and the argument for it was that a task worth giving an agent is
 * rarely one line.** That is still true and is why this is three rather than one: the
 * design's own composer, `Tervin.dc.html` line 258, is a single-line `<input>` in a 44px
 * row, and the whole of what the mockup puts under the well is 64px against the 180-odd
 * this opened at. What the six bought was room for a paragraph *before* it was typed; the
 * box grows on every newline, it is `resize: vertical`, and a reader who is about to write
 * a paragraph is looking at the box rather than at the well. What it cost was the second
 * largest thing on the Terminal surface being empty.
 */
export function composerRows(prompt: string): number {
  return Math.min(24, Math.max(3, prompt.split("\n").length + 1));
}

/**
 * How long a handle may be, and why there is a limit at all.
 *
 * The design's Threads are named `Claude Code` and `Gemini CLI`, so its handle is the name
 * with its spaces hyphenated and nothing else. Ours are named by whatever started them:
 * `threadStart` writes `task_title: text.slice(0, 80)`, so the ordinary Thread in this
 * product is called the first eighty characters of the prompt that began it, and its
 * unabridged handle would be a paragraph with hyphens in it — unreadable in a 320px row and
 * unwritable by hand at a keyboard.
 *
 * Thirty-two is about four words of a sentence-shaped title, which is what a reader
 * recognises a Thread by, and it is cut at a hyphen so the last word is whole rather than
 * sliced. **The cut is not an abbreviation of something longer**: the capped string *is* the
 * handle — it is what the row draws, what picking the row inserts, and what
 * {@link addressedThread} matches when the prompt is sent — so there is no second, truer
 * address that the drawn one stands in for. The Thread's full name is on the row beside it
 * and in its tooltip.
 */
const HANDLE_MAX = 32;

/** Lowercase, and every run of anything else a single hyphen. */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * One Thread's handle, before collisions are settled.
 *
 * The design's rule is `name.toLowerCase().replace(/\s+/g, "-")`, which is right for names
 * made of words and wrong for ours: a title carrying a slash, a quote or a colon would
 * produce a handle that {@link addressedThread}'s `[\w-]+` cannot read back out of the
 * prompt, so the row would insert an address that matches nothing. Everything outside
 * `a-z0-9` becomes the same hyphen the design's spaces do.
 *
 * The id is the fallback for a title that slugifies to nothing — `???` does — and it is a
 * real identifier for that Thread rather than an invented name. A row drawing no handle
 * would be a row that cannot be picked, which is the silent disabled control the design
 * system rejects.
 */
export function threadHandle(name: string, id: string): string {
  const slug = slugify(name) || slugify(id) || id;
  if (slug.length <= HANDLE_MAX) return slug;
  const cut = slug.slice(0, HANDLE_MAX);
  const boundary = cut.lastIndexOf("-");
  return (boundary > 0 ? cut.slice(0, boundary) : cut).replace(/-+$/, "");
}

/**
 * Every addressable Thread with the handle that reaches it, and no two the same.
 *
 * **Two Threads can slugify to one handle, and the design does it in its own sample data**:
 * `Tervin.dc.html`'s mention list draws `@claude-code` twice, once for a Coder that is
 * running and once for a Planner waiting on you. Two identical rows addressing two different
 * sessions is the worst of the three available answers — picking either one inserts the same
 * text, that text can only reach one of them, and the row that does not get it gave no sign.
 * Dropping the later one is the second worst: a live Thread missing from a list headed
 * *address a live Thread* is an absence nothing states.
 *
 * So a taken handle takes a number: `claude-code`, then `claude-code-2`, then
 * `claude-code-3`. The suffix is not a claim about the Thread's name — the row draws the
 * name in full beside it — it is what makes the address unique, and the loop runs until the
 * candidate is free so that a Thread genuinely named `Claude Code 2` cannot collide with the
 * disambiguation of the one before it.
 *
 * Order is the store's insertion order, which is the order the Threads column reads too, so
 * the number a Thread carries does not move under the reader between two keystrokes.
 */
export function mentionHandles<T extends { id: string; title: string }>(
  threads: readonly T[],
): { thread: T; handle: string }[] {
  const taken = new Set<string>();
  return threads.map((thread) => {
    const base = threadHandle(thread.title, thread.id);
    let handle = base;
    for (let n = 2; taken.has(handle); n += 1) handle = `${base}-${n}`;
    taken.add(handle);
    return { thread, handle };
  });
}

/**
 * The Thread this prompt is addressed to, or null where it addresses none.
 *
 * **The first mention wins, and it wins wherever it is in the text.** The alternative
 * considered was to address only on a leading mention, which is unambiguous and is what
 * every mail client does; it was refused because the list opens on any `@` the design opens
 * it on, and a row picked mid-sentence that inserted text and routed nothing would be
 * exactly the fake parity the first implementer declined to build. What stands against the
 * surprise is that the sentence under the band names the Thread before the press, so a
 * mention typed by hand in the middle of prose is a redirection the reader is told about
 * rather than one they discover afterwards.
 *
 * `[\w-]+` and not `[^\s]+`: it is the token the handle is made of, so `@claude-code,` at
 * the end of a clause addresses `claude-code` and the comma stays in the prompt.
 */
export function addressedThread<T>(
  prompt: string,
  handles: ReadonlyMap<string, T>,
): { thread: T; handle: string } | null {
  for (const found of prompt.matchAll(/(?:^|\s)@([\w-]+)/g)) {
    const handle = found[1]!.toLowerCase();
    const thread = handles.get(handle);
    if (thread !== undefined) return { thread, handle };
  }
  return null;
}

/**
 * The Threads a mention can actually reach, which is narrower than the Threads on screen.
 *
 * `inFlight` is the design's `running || waiting` filter under the product's own name for
 * it, and the heading says *live*. The other two conditions are the honesty rule rather
 * than the design: a `storedOnly` row the registry gave no `info` for is the memory of a
 * Thread read back from the database with no session behind it, and a row carrying `paneId` is a session Tervin is
 * observing in a pane rather than one it started, so it has no channel to send a prompt
 * down. Listing either would offer an address that nothing can be delivered to.
 */
export const liveHandles = (threads: Record<string, ThreadView>) =>
  mentionHandles(
    Object.values(threads).filter(
      (candidate) =>
        inFlight(candidate.state) && !(candidate.storedOnly && !candidate.info) && !candidate.paneId,
    ),
  );

export function useComposer() {
  const s = useWorkspace();
  const thread = s.activeThreadId ? s.threads[s.activeThreadId] : null;
  const threadId = thread?.id ?? null;
  /**
   * The composer's text, kept in the store rather than in this hook.
   *
   * **Because it is keyed per Thread**, and not because the box unmounts. It does not: the
   * composer sits in the Terminal surface's centre column, which is unconditional, and the
   * surface itself is never unmounted. What the store buys is that selecting another agent
   * shows that agent's draft and leaves this one where it was, and that a briefing prepared
   * on another surface has somewhere to land. The unmount argument was the panel's, where
   * the whole composer went with the Agents surface, and it stopped being true when the box
   * moved under the well.
   */
  const prompt = s.composerDrafts[threadId ?? NEW_THREAD_DRAFT] ?? "";
  // Read out of `s` here rather than called as `s.setComposerDraft(...)` inside the
  // callback below: a call through the member expression reads as using the whole
  // store object for its receiver, which would rebuild this callback on every store
  // write instead of only on the action and the Thread's identity.
  const { setComposerDraft } = s;
  const setPrompt = useCallback(
    (text: string) => setComposerDraft(threadId, text),
    [setComposerDraft, threadId],
  );

  /**
   * Where the next send goes: the user's own setting, and nothing else's.
   *
   * Hook state and never persisted, because a route remembered across restarts is a claim
   * about intent the user stated some other day.
   *
   * **What that guarantees, exactly: the route is Agent at launch, and not again while the
   * window is open.** The composer is in the surface's unconditional centre column, so
   * collapsing the Threads column does not rebuild it, and the Terminal surface is never
   * unmounted, so nothing else does either. The panel this moved from was rebuilt every
   * time the reader came back to the Agents surface, and that reset is gone. The cost is
   * real and is worth naming rather than discovering: a route switched to Terminal an hour
   * ago still holds, so a submit chord fired from muscle memory sends where the reader last
   * chose rather than where they usually go. What stands against that is that the pair is
   * on screen with the box at all times and the button's own label says the destination,
   * which is the safeguard `docs/UNIVERSAL-INPUT.md` argues for and the one this composition
   * strengthens: the box and the pane it fills are now on the same screen.
   */
  const [route, setRoute] = useState<ComposerRoute>("agent");
  /**
   * Whether the next Thread edits the project's tree instead of a worktree of its own.
   *
   * It resets, which is the intent: sharing costs the isolation that lets two agents work
   * at once, so it is answered per Thread rather than inherited by every Thread after it.
   */
  const [shareWorktree, setShareWorktree] = useState(false);

  const [pathQuery, setPathQuery] = useState<{ at: number; query: string } | null>(null);
  /**
   * The highlighted row, counted across both lists rather than within either.
   *
   * The `@` picker is one control drawn as two stacked surfaces: the Threads that match the
   * typed token, then the files. One index is what makes ↓ walk out of the Threads and into
   * the file list without the reader doing anything, and it is also what lets Return keep
   * working the way it already did — `Composer.tsx` presses the nth `role="option"` on the
   * page, and the Thread rows are options that come first in the DOM.
   */
  const [pickerSelected, setPickerSelected] = useState(0);
  /** How many file rows the completer found, which only the completer knows. */
  const [pathCount, setPathCount] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  /** Why the agent this prompt goes to is sent no picture, for a drop, which outlives a render. */
  const noImagesNow = useRef<string | null>(null);
  /** The slash menu's reading of the draft, from the hook below, which needs the addressee. */
  const syncSlash = useRef<(value: string, cursor: number, on: boolean) => void>(() => {});

  const focusedCwd = useWorkspace((st) => {
    const tab = st.tabs.find((candidate) => candidate.id === st.activeTabId);
    const paneId = tab?.activePaneId;
    const pane = paneId ? st.panes[paneId] : undefined;
    // A Thread starts on this machine, and a remote pane's directory is on the other one.
    return pane && !pane.remote ? pane.cwd : null;
  });

  /**
   * Re-evaluate whether the caret sits inside an `@` reference.
   *
   * Only on the agent route, and that is ruling R2's standing half read against the tree
   * rather than against R2's own account of it. R2 recorded that Tervin completes `@` as a
   * path on both routes; it does not and never has — `route === "agent"` below predates the
   * ruling. The at sign is the composer's attachment vocabulary and a fill sends every byte
   * as written, so a picker offering to complete a path into a shell line would be offering
   * to write a literal at sign in front of a path the shell then cannot find. The Thread
   * list is agent-only for the reason R2 gives, and the file list stays where it already
   * was, which is what "nothing is removed" amounts to here.
   *
   * One query for both lists, which is what keeps them from fighting: the Thread rows filter
   * on the same token the completer is searching for, so `@cl` offers Threads and files and
   * `@src/` offers files alone.
   */
  const syncPathQuery = useCallback(
    (value: string, cursor: number) => {
      setPathQuery(route === "agent" ? api.atPathQuery(value, cursor) : null);
      syncSlash.current(value, cursor, route === "agent");
      setPickerSelected(0);
    },
    [route],
  );

  /**
   * The one thing that moves the route: the user's own press, or their chord.
   *
   * The picker closes with the switch because its offer is agent vocabulary, and an open
   * one would complete into the wrong world.
   */
  const chooseRoute = useCallback((next: ComposerRoute) => {
    setRoute(next);
    setPathQuery(null);
    syncSlash.current("", 0, false);
  }, []);

  /**
   * A file dropped on the composer writes its path into the draft and sends nothing.
   *
   * Registered against the element rather than written as React drag props, because with
   * `dragDropEnabled` the page receives no drag events at all: the paths come from the
   * operating system, and `main.tsx` asks the registry which element the pointer was over.
   */
  useEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    const insertPaths = (paths: string[]) => {
      // Quoted on the terminal route, because that draft becomes a shell line and a path
      // holding a space written bare there is two arguments. Bare on the agent route,
      // because that draft is prose a runtime reads.
      const insert = route === "terminal" ? shellLineForPaths(paths) : paths.join(" ");
      const current = field.value;
      const at = field.selectionStart ?? current.length;
      const through = field.selectionEnd ?? at;
      const before = current.slice(0, at);
      const after = current.slice(through);
      const lead = before.length > 0 && !/\s$/.test(before) ? " " : "";
      const next = `${before}${lead}${insert} ${after}`;
      const cursor = before.length + lead.length + insert.length + 1;
      setPrompt(next);
      syncPathQuery(next, cursor);
      requestAnimationFrame(() => {
        field.focus();
        field.setSelectionRange(cursor, cursor);
      });
    };
    return registerFileDropTarget(field, (paths) => {
      if (route === "agent") void dropImages(paths, noImagesNow.current, insertPaths);
      else insertPaths(paths);
    });
  }, [route, setPrompt, syncPathQuery]);

  /**
   * Replace the at-sign span with the chosen path or handle, and leave a space after it.
   *
   * One function for both lists because the edit is the same edit — the partial `@…` before
   * the caret becomes `@` plus the row's own text plus a space, which is what the design's
   * `pick` does too. What differs between a path and a handle is what the text then means
   * when the prompt is sent, and that is decided by whether it is a known handle rather than
   * by which list it came from.
   */
  const acceptAt = useCallback(
    (text: string) => {
      if (!pathQuery) return;
      const input = inputRef.current;
      const cursor = input?.selectionStart ?? prompt.length;
      const next = `${prompt.slice(0, pathQuery.at)}@${text} ${prompt.slice(cursor)}`;
      setPrompt(next);
      setPathQuery(null);
      const caret = pathQuery.at + text.length + 2;
      requestAnimationFrame(() => {
        input?.focus();
        input?.setSelectionRange(caret, caret);
      });
    },
    [pathQuery, prompt, setPrompt],
  );

  const addressable = useMemo(() => liveHandles(s.threads), [s.threads]);
  const handles = useMemo(
    () => new Map(addressable.map(({ thread: found, handle }) => [handle, found])),
    [addressable],
  );

  /**
   * The rows the mention list draws: the live Threads whose handle the typed token starts.
   *
   * Empty where the token holds anything a handle cannot — a slash, a dot — which is how
   * typing a path closes the Thread half of the picker without closing the picker.
   */
  const mentionRows = useMemo(() => {
    if (!pathQuery || !/^[\w-]*$/.test(pathQuery.query)) return [];
    const typed = pathQuery.query.toLowerCase();
    return addressable.filter(({ handle }) => handle.startsWith(typed));
  }, [pathQuery, addressable]);

  const profiles = useMemo(() => s.agents?.profiles ?? [], [s.agents]);
  const profile = profiles.find((p) => p.id === s.activeProfileId) ?? profiles[0];
  const caps = thread?.capabilities;
  const turnActive = thread?.info?.turn_active === true;
  const continuesThread = thread?.info?.accepts_input === true;
  const held = thread ? (s.queuedPrompts[thread.id] ?? []) : [];

  // Poll live session facts while a Thread is working. Metadata such as cost and MCP
  // state is push-free on the runtime side, so it is pulled at a low rate.
  //
  // The second half of the condition keeps asking while the runtime still says a turn is
  // in flight. Every adapter clears `turn_active` within microseconds of the event that
  // takes the Thread out of the working set, on either side of it, so a guard on
  // `thread.state` alone tears the interval down while the last answer read is still true
  // and nothing ever corrects it.
  useEffect(() => {
    if (!thread) return;
    // `deckGroup` rather than a list written here: the partition was four hand-written
    // copies once, and a fifth left `waiting_for_external_tool` out, which is the one
    // working state whose whole character is that it lasts.
    const working = deckGroup(thread.state) === "working";
    if (!working && !turnActive && held.length === 0) return;
    void s.refreshThreadInfo(thread.id);
    const id = setInterval(() => void s.refreshThreadInfo(thread.id), 1500);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread?.id, thread?.state, turnActive, held.length]);

  /**
   * Why the composer is refusing, in the runtime's own words.
   *
   * Taken from `concurrent_turns` rather than written here: every adapter refuses for a
   * different cause and names a different way out, so a sentence written in this file
   * would be wrong for most of them and a disabled button with no sentence is worse.
   */
  const turnLimit = !turnActive
    ? null
    : caps?.concurrent_turns && "reason" in caps.concurrent_turns
      ? caps.concurrent_turns.reason
      : t("thread.turnLimit.unstated");
  /**
   * Would a prompt typed right now be held by Tervin rather than handed to the runtime?
   *
   * Read off what the runtime says and off both things it says, because the capability
   * alone does not separate the two cases: Claude reports `concurrent_turns: unsupported`
   * as well, and its reason is not a refusal. What separates them is `turn_active`, which
   * Claude leaves false for exactly that reason.
   *
   * `continuesThread` is in the condition because a held prompt is released with
   * `thread_send`, and a session that does not accept input has nowhere for one to go.
   */
  const holdsPrompt =
    turnActive && continuesThread && caps?.concurrent_turns?.level === "unsupported";
  /**
   * What the send chord does while a turn runs, read off `steer` here and nowhere else
   * (spec 030 FR-003). `steers`: the host declared it can take a prompt into the running
   * turn, and `thread_send` routes it there. `joins`: a runtime that reports no turn while
   * it works and takes a prompt anyway, so it goes into the conversation. Claude Code: one was
   * seen read in the running turn, and nothing says when the next is, so its sentence says
   * neither "steer" nor "queued".
   */
  const steerLevel = caps?.steer?.level;
  const steers =
    turnActive && continuesThread && (steerLevel === "supported" || steerLevel === "partial");
  const joins =
    !turnActive &&
    continuesThread &&
    // `partial` beside one conversation is Claude Code; Codex's partial comes with a turn it names.
    (steerLevel === "unsupported" ||
      (steerLevel === "partial" && caps?.concurrent_turns?.level === "unsupported")) &&
    !!thread &&
    deckGroup(thread.state) === "working";
  /**
   * That sentence, plus what Tervin does about it.
   *
   * The runtime's reason is left as the runtime wrote it and the second clause is plainly
   * Tervin's, because they are two claims: the runtime refuses a second turn, and Tervin
   * keeps the prompt until the first one ends. Writing "queued" here would attribute
   * Tervin's queue to the agent.
   */
  // Nothing is refused where the prompt is steered, so no refusal is said there.
  const composerNote = steers
    ? null
    : turnLimit && holdsPrompt
      ? t("thread.turnLimit.held", { reason: turnLimit })
      : turnLimit;

  /**
   * Whether Stop is offered instead of a disabled Send while a turn is in flight.
   *
   * **`supported` or `partial`, and never on silence, which is the honesty rule pointed at
   * a button.** A capability is upgraded by evidence and never by an absence: a runtime
   * that has said nothing about interruption has not said it can be interrupted, and a Stop
   * offered on that silence is a control that may do nothing while standing where the
   * refusal sentence used to be. `partial` is the type's "works, with a caveat the
   * interface must show verbatim", so Stop is drawn and `stopNote` is drawn beside it.
   * Where the answer is `unsupported` or `unknown` the button stays a disabled Send
   * carrying `composerNote`, which is the runtime's own account of why.
   */
  const interruptLevel = caps?.interrupt?.level;
  const stoppable =
    turnActive && !holdsPrompt && (interruptLevel === "supported" || interruptLevel === "partial");
  /**
   * Why Stop is not offered, in the runtime's own words about interruption.
   *
   * `concurrent_turns` answers a different question: it says whether a *second prompt*
   * would be refused, which is what the amber line above the box is about. A runtime that
   * declares `interrupt` at `partial` has said something specific about stopping a turn
   * and carries a note saying what the partial support amounts to, and handing the reader
   * the concurrency reason instead would answer a question they did not ask while dropping
   * the one sentence about the control that is missing.
   *
   * Null on `supported`, because Stop is drawn, and on `unknown`, because a runtime that
   * has said nothing has no words of its own to quote.
   */
  const interruptNote =
    caps?.interrupt?.level === "unsupported"
      ? caps.interrupt.reason
      : caps?.interrupt?.level === "partial"
        ? caps.interrupt.note
        : null;

  const nextCwd = s.activeCwd ?? focusedCwd ?? s.environment?.project_root ?? null;

  /**
   * The Thread this prompt addresses, and where it is addressed away from the selected one.
   *
   * `elsewhere` is the fact the rest of the composer branches on: addressing the Thread you
   * already have selected changes nothing about the press, so it goes down the ordinary path
   * with the hold and the turn-in-flight machinery that path owns.
   */
  const addressed = useMemo(
    () => (route === "agent" ? addressedThread(prompt, handles) : null),
    [route, prompt, handles],
  );
  const elsewhere: ThreadView | null =
    addressed && addressed.thread.id !== threadId ? addressed.thread : null;
  // From any box in the window: two of them show one draft.
  const busy = useIsSending(threadId, elsewhere?.id ?? threadId);
  /** What the agent this prompt goes to says of pictures (#979): the Thread's own answer, or the launch's. */
  const takesImages = imageLevel(elsewhere ?? (continuesThread ? thread : null), profile?.runtime_id);
  const noImages = imageRefusal(takesImages);
  noImagesNow.current = noImages;

  // The agent's own commands belong to the Thread this prompt goes to, and to no launch: what
  // the next agent will offer is not known before it says.
  const menus = usePromptMenus({
    prompt,
    setPrompt,
    inputRef,
    commands: route === "agent" && continuesThread && !elsewhere ? (thread?.info?.metadata?.slash_commands ?? null) : null,
    agent: profiles.find((p) => p.id === thread?.info?.profile_id)?.name ?? thread?.info?.runtime_id ?? "",
    current: continuesThread ? threadId : null,
    at: pathQuery,
    closeAt: () => setPathQuery(null),
    before: mentionRows.length,
    files: pathCount,
    selected: pickerSelected,
    setSelected: setPickerSelected,
  });
  syncSlash.current = menus.sync;
  /**
   * Whether Escape interrupts the selected Thread's turn (spec 048 T052): only in the native
   * mode, where Escape means nothing to a text box, and on the evidence `stoppable` reads. In
   * `vim` mode Escape leaves insert mode and in `emacs` it is the meta prefix, so there it
   * stays the editor's and the hint names ⌘. instead.
   */
  const interruptible =
    route === "agent" &&
    !elsewhere &&
    turnActive &&
    (interruptLevel === "supported" || interruptLevel === "partial");
  const escInterrupts = interruptible && s.appearance.composerMode === "native";

  /**
   * What goes with the prompt, and what is a name rather than a path.
   *
   * A handle is excluded because it is an address: `@claude-code` in a prompt is the reason
   * that prompt is going where it is going, and harvesting it as a file would attach a path
   * called `claude-code` that does not exist, which the host would then have to report as a
   * notice on every addressed send.
   */
  function attachmentsFor(text: string): Record<string, unknown>[] {
    const referenced = [...text.matchAll(/(?:^|\s)@([^\s]+)/g)]
      .map((m) => m[1]!)
      .filter((reference) => !handles.has(reference.toLowerCase()));
    return [...s.stagedAttachments, ...referenced.map((path) => ({ kind: "file", path }))];
  }

  /**
   * The terminal route's whole send: send the validated text alone, with no Return.
   *
   * Several lines are refused whole and never trimmed to fit, because a newline is a
   * Return, and this route sends none: a multi-line fill would send one. `tervin ctl send-text` refuses the same bytes.
   */
  function fillPane(text: string) {
    const tab = s.tabs.find((candidate) => candidate.id === s.activeTabId);
    const paneId = tab?.activePaneId ?? null;
    // A pane the window cannot reach is a stated refusal, not a fill that silently went
    // nowhere; several lines are `writeToPane`'s refusal, said with this route's way out.
    const wrote = paneId ? writeToPane(paneId, text) : null;
    if (wrote !== "written") {
      s.pushNotice(
        wrote === null
          ? t("thread.fill.noPane")
          : paneWriteRefusal(wrote, t("thread.fill.noShell"), t("thread.fill.multiline")),
      );
      return;
    }
    setPrompt("");
  }

  async function send() {
    const text = prompt.trim();
    if (!text) return;

    // The terminal route sends nothing to any agent and asks no runtime's permission to
    // fill a prompt, so it branches before the turn-in-flight logic below, all of which
    // is about the agent's stdin. Before `busy` as well: that flag is for a host call in
    // flight, the button on this route stays enabled throughout, and gating the fill on
    // it produced a live control that pressed did nothing and said nothing.
    if (route === "terminal") {
      fillPane(text);
      return;
    }

    if (busy) return;

    // The host refuses it as well, but after a new Thread's agent has been started for it.
    if (noImages !== null && s.stagedAttachments.some((one) => one.kind === "image")) {
      s.pushNotice(noImages);
      return;
    }

    /**
     * The mention is an address, so this is where it becomes one.
     *
     * `api.threadSend` against that Thread's id and nothing else — the same one call the
     * selected Thread's reply makes, so a mention reaches a session by exactly the route a
     * reply does rather than by a second mechanism that would have to be kept true.
     *
     * The text goes as written, mention and all. Stripping the handle would mean the prompt
     * the agent received was not the prompt on screen, and a mention sitting in the middle of
     * a sentence cannot be cut out of one without mangling it.
     *
     * **The selection follows the prompt.** A send whose answer arrives in a timeline nobody
     * is looking at reads as a press that did nothing; `threadStart` moves the selection for
     * the same reason, and this is that rule applied to a Thread that already exists.
     *
     * Nothing is held for this Thread the way `holdsPrompt` holds one for the selected
     * Thread, and that is deliberate rather than missing. The hold is decided off
     * `turn_active`, which `refreshThreadInfo` polls for the selected Thread alone, so any
     * answer this file could give about another Thread's turn would be read off whatever
     * happened to be in the store. The runtime is asked instead: a refusal arrives as its own
     * sentence, and the text stays in the box because `setPrompt("")` is inside the `try`.
     */
    if (elsewhere) {
      const sent = beginSend(threadId, elsewhere.id);
      if (!sent) return;
      try {
        const attachments = attachmentsFor(text);
        const notices = await api.threadSend(elsewhere.id, text, attachments);
        for (const notice of notices) s.pushNotice(notice);
        s.unstage(attachments);
        draftSent(threadId, prompt);
        s.setActiveThread(elsewhere.id);
        void s.refreshThreadInfo(elsewhere.id);
      } catch (e) {
        s.pushNotice(describeError(e));
      } finally {
        sent();
      }
      return;
    }

    // A turn in flight on a runtime that says it would refuse a second one. The prompt is
    // held by Tervin, where both the holding and the release can be seen.
    if (holdsPrompt && thread) {
      const attachments = attachmentsFor(text);
      s.queuePrompt(thread.id, text, attachments);
      s.unstage(attachments);
      setPrompt("");
      return;
    }
    // Still refused, for the runtimes that report a turn in flight without saying they
    // refuse a second one or can steer into it. The submit chord reaches here without the
    // button's disabled state.
    if (turnActive && !steers) return;

    const sent = beginSend(threadId);
    if (!sent) return;
    try {
      const attachments = attachmentsFor(text);
      if (thread && continuesThread) {
        const notices = await api.threadSend(thread.id, text, attachments);
        for (const notice of notices) s.pushNotice(notice);
        s.unstage(attachments);
      } else {
        const started = await api.threadStart({
          profile_id: profile?.id ?? null,
          prompt: text,
          attachments,
          // An explicitly chosen directory wins; otherwise the focused pane's. The at-sign
          // completion in this very composer already resolves against the pane's
          // directory, so a Thread started in the project root could be handed a path
          // that completed to one file and means another.
          cwd: s.activeCwd ?? focusedCwd,
          model: s.activeModel || null,
          effort: s.activeEffort || null,
          permission_mode: s.activeMode || null,
          task_title: text.slice(0, 80),
          share_worktree: shareWorktree,
        });
        s.unstage(attachments);
        s.upsertThread({
          id: started.thread_id,
          profileId: started.profile_id,
          runtimeId: started.runtime_id,
          title: text.slice(0, 80),
          state: "starting",
          events: [],
          capabilities: started.capabilities,
          permissions: started.permissions,
          info: null,
          placement: started.placement,
        });
        // An attachment that is not in the Thread's worktree was left pointing where it
        // was rather than rewritten to somewhere it is not. Tervin knows that at start and
        // the agent will not mention it, so it is said here or nowhere.
        for (const notice of started.attachment_notices) s.pushNotice(notice);
        s.setActiveThread(started.thread_id);
        void s.refreshThreadInfo(started.thread_id);
      }
      draftSent(threadId, prompt);
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      sent();
    }
  }

  function stop() {
    if (!thread) return;
    void api
      .threadInterrupt(thread.id)
      // A refused interrupt produces no event, so silence here would be silence
      // everywhere: the turn goes on running and the one person who asked it to stop has
      // been told nothing.
      .catch((e) => s.pushNotice(t("thread.interrupt.failed", { reason: describeError(e) })));
  }

  const options = profile ? s.agents?.launch_options?.[profile.runtime_id] : undefined;
  const models = options?.models ?? [];
  const scope = thread?.info?.running ? t("thread.appliesToNext") : "";
  /**
   * What stands where the model picker would be, of three things.
   *
   * A list is a picker. A refusal is the adapter's reason in the control's place, read from
   * a started Thread's own capabilities and, before any Thread has started, from the
   * overview's copy of the adapter's declaration, so a runtime that cannot be told a model
   * is never offered one. An empty list is the adapter's own sentence for why it is empty,
   * never nothing. A runtime the overview does not name has declared and offered nothing,
   * and nothing is drawn for it.
   */
  const selection = caps
    ? caps.model_selection
    : profile
      ? s.agents?.model_selection?.[profile.runtime_id]
      : undefined;
  const modelUnsupported = selection?.level === "unsupported" ? selection.reason : null;
  const modelAbsent =
    models.length === 0 && modelUnsupported === null ? (options?.models_absent ?? null) : null;
  const modelGroups: PickerGroup[] = [
    {
      label: t("thread.model.label"),
      rows: models.map((model) => ({
        id: model.value,
        label: model.label,
        note: model.note ?? undefined,
      })),
    },
  ];

  const routeOptions = [
    { id: "agent", label: t("thread.route.agent") },
    { id: "terminal", label: t("thread.route.terminal") },
  ];

  /**
   * What the primary button says, and what pressing it does.
   *
   * One machine rather than a ternary at the call site, because the label and the action
   * have to move together: a button reading Stop that sent a prompt, or reading Send while
   * holding one, is the interface making a claim the press does not honour.
   */
  const primary = (() => {
    if (route === "terminal") {
      return {
        label: t("thread.send.type"),
        onPress: () => void send(),
        disabled: !prompt.trim(),
        // The rule's own sentence, where every picker prints it.
        reason: null as string | null,
        stops: false,
      };
    }
    if (busy) {
      return {
        label: t("thread.send.working"),
        onPress: () => {},
        disabled: true,
        reason: null,
        stops: false,
      };
    }
    // Before every clause below it, because every one of them is about the *selected*
    // Thread: its turn in flight, its runtime's refusal of a second one, whether it can be
    // interrupted. A prompt addressed elsewhere is not that Thread's prompt, so a Stop or a
    // refusal borrowed from it would be a claim about a session this press does not touch.
    if (elsewhere) {
      return {
        label: t("thread.send.send"),
        onPress: () => void send(),
        disabled: !prompt.trim(),
        reason: null,
        stops: false,
      };
    }
    if (holdsPrompt) {
      return {
        label: t("thread.send.hold"),
        onPress: () => void send(),
        disabled: !prompt.trim(),
        reason: null,
        stops: false,
      };
    }
    if (stoppable) {
      // No prompt needed: this press ends a turn rather than starting one.
      //
      // `stops` is the fact and the label is a translation of it. The composer drew its
      // red fill and its "turn in flight" pill off `label === "Stop"`, which is a string
      // comparison against a localised string: under any locale but this one the button
      // would have stayed primary-coloured while stopping a turn.
      return {
        label: t("thread.send.stop"),
        onPress: stop,
        disabled: false,
        reason: null,
        stops: true,
      };
    }
    if (steers) {
      return {
        label: t("thread.send.send"),
        onPress: () => void send(),
        disabled: !prompt.trim(),
        reason: null,
        stops: false,
      };
    }
    if (turnActive) {
      return {
        label: continuesThread ? t("thread.send.send") : t("thread.send.start"),
        onPress: () => {},
        disabled: true,
        stops: false,
        // Two sentences where the runtime gave two, because they answer two questions: why
        // a second prompt is refused, and why there is no Stop beside it. Joined rather
        // than chosen between, since dropping either leaves a control unexplained.
        reason:
          [composerNote ?? t("thread.turnLimit.unstated"), interruptNote]
            .filter(Boolean)
            .join(" ") || t("thread.turnLimit.unstated"),
      };
    }
    return {
      label: continuesThread ? t("thread.send.send") : t("thread.send.start"),
      onPress: () => void send(),
      disabled: !prompt.trim(),
      reason: null,
      stops: false,
    };
  })();

  return {
    inputRef,
    prompt,
    rows: composerRows(prompt),
    onPrompt: (value: string, cursor: number) => {
      setPrompt(value);
      syncPathQuery(value, cursor);
    },
    onCaret: (value: string, cursor: number) => syncPathQuery(value, cursor),
    /** Whether the paste was a picture, which is staged or refused here and never the text box's. */
    onPaste: (data: DataTransfer | null) =>
      pasteImage(data, route === "agent" ? noImages : t("picture.terminal")),
    /** What the agent this prompt goes to says of pictures, for the staged list; null off the agent route. */
    stagedFor: route === "agent" ? { image: takesImages } : null,
    onBlur: () => {
      setPathQuery(null);
      menus.closeSlash();
    },
    label: t("thread.composer.label"),
    /**
     * What the one-line composer says at rest (`design/screens/Main.html`'s `Message
     * claude-1`): who a press reaches, which is the route stated in words while the pair
     * itself is folded away.
     */
    restingPlaceholder:
      route === "terminal"
        ? t("thread.composer.restTerminal")
        : continuesThread && thread
          ? t("thread.composer.restReply", { handle: threadHandle(thread.title, thread.id) })
          : t("thread.composer.restStart"),
    placeholder:
      route === "terminal"
        ? t("thread.composer.terminal")
        : steers
          ? t("thread.composer.steer")
          : joins
            ? t("thread.composer.joins")
            : continuesThread
              ? t("thread.composer.reply")
              : t("thread.composer.start"),

    // The route, always on screen with the composer and moved only by the user.
    route,
    routeLabel: t("thread.route.label"),
    routeOptions,
    onRoute: (id: string) => chooseRoute(id === "terminal" ? "terminal" : "agent"),

    // The at-sign picker, and the keys it owns while it is open.
    pathQuery,
    /** The highlighted row across both lists; what Return presses. */
    pickerSelected,
    /**
     * The same index expressed in the file list's own numbering, which is what the completer
     * takes. Negative while a Thread row is highlighted, which draws no file row selected —
     * exactly one row on the whole picker is current at a time.
     */
    pathSelected: pickerSelected - mentionRows.length - menus.sources,
    /** The agent's own commands, and what `@` offers beside Threads and files (#987). */
    slashMenu: menus.slashMenu,
    atSources: menus.atSources,
    relativeTo: focusedCwd,
    onPathCount: setPathCount,
    onPathAccept: acceptAt,

    /**
     * The live Threads a mention can address, under the design's own heading.
     *
     * **A row draws no role element and no role word where no role is known**, which is
     * ruling R5: `ThreadView.role` is the host's record of the Role a board launch used
     * (spec 005), and a Thread the composer started has none. Such a row draws the handle
     * and the state and nothing between them: a grey tile with no role behind it is a mark
     * with nothing to mark, and a word like `agent` in the role's place is a claim nobody
     * made. Where there is one, the row draws its glyph's tile and "<Role>, <state>".
     */
    mentionLead: t("thread.mention.lead"),
    mentions: mentionRows.map(({ thread: found, handle }, index) => {
      const state = threadStatus(found, s.pendingApprovals).label;
      const roleName = found.role?.name ?? null;
      const detail = roleName ? `${roleName}, ${state}` : state;
      return {
        id: found.id,
        handle: `@${handle}`,
        name: found.title,
        // The host's record of the Role (spec 005), and its own glyph: null draws no tile.
        role: found.role?.glyph ? { glyph: found.role.glyph, colour: found.role.colour } : null,
        // Sentence case on the phrase rather than on each half: with a role this reads
        // "Coder, running" and without one "Running", and the state word is spelled the way
        // every other surface in the product spells it.
        detail: detail.charAt(0).toUpperCase() + detail.slice(1),
        selected: index === pickerSelected,
        onAccept: () => acceptAt(handle),
      };
    }),
    /**
     * The keys the picker claims, answered before anything else reads the stroke.
     *
     * Enter only, and only unshifted, so a newline is still a newline. Returns true when
     * the stroke was consumed, which is what the caller turns into `preventDefault`: an
     * unhandled key reaches the platform untouched, because swallowing one is how an
     * emulation breaks IME, dead keys and accessibility.
     *
     * **This is where the Thread list's keyboard is answered, and it is the same place the
     * file list's already was.** The picker is not in `overlayOpen` and must not be: that
     * guard exists to make a *pane* give up the keyboard, and the composer is a `<textarea>`,
     * so `keyContextFor` already resolves a keystroke aimed at it in the `composer` context
     * rather than `terminal` and no pane ever sees these strokes. Adding the list to
     * `overlayOpen` would instead put the whole window in the `overlay` context, where
     * `escape` is bound to `overlay.close` — handled on `window` in capture, before this
     * function runs — so Escape would shut something else and never reach the list it was
     * pressed to close.
     *
     * The count is both lists, so ↓ walks off the last Thread onto the first file.
     */
    onKey: (stroke: {
      key: string;
      shift: boolean;
      ctrl: boolean;
      alt: boolean;
      meta: boolean;
    }): "picker-down" | "picker-up" | "picker-close" | "picker-accept" | "send" | "route" | "interrupt" | null => {
      const rows = pathQuery ? mentionRows.length + menus.sources + pathCount : menus.slashRows;
      if (rows > 0) {
        if (stroke.key === "ArrowDown") {
          setPickerSelected((i) => Math.min(i + 1, rows - 1));
          return "picker-down";
        }
        if (stroke.key === "ArrowUp") {
          setPickerSelected((i) => Math.max(i - 1, 0));
          return "picker-up";
        }
        if (stroke.key === "Escape") {
          setPathQuery(null);
          menus.closeSlash();
          return "picker-close";
        }
        // A slash command typed whole is sent by the send chord, as any prompt is.
        if (stroke.key === "Enter" && !stroke.shift && (pathQuery || !isSubmit(stroke))) return "picker-accept";
      }
      if (escInterrupts && stroke.key === "Escape" && !stroke.shift && !stroke.ctrl && !stroke.alt && !stroke.meta) {
        stop();
        return "interrupt";
      }
      if (isSubmit(stroke)) {
        void send();
        return "send";
      }
      // The route chord, read here the way the submit chord is: it works exactly where the
      // pair is on screen, and nowhere a text field merely resolves in the composer context.
      if (
        (stroke.key === "i" || stroke.key === "I") &&
        (stroke.meta || stroke.ctrl) &&
        !stroke.alt &&
        !stroke.shift
      ) {
        chooseRoute(route === "agent" ? "terminal" : "agent");
        return "route";
      }
      return null;
    },

    // The pickers beside the box, each drawn only where it can do something.
    profileLabel: t("thread.profile.label"),
    profileWhy: t("thread.profile.why"),
    profileValue: profile?.id ?? null,
    /**
     * Whether the profile picker has anything to offer.
     *
     * `profile` is the first row when nothing is chosen, so an absent one means the file
     * declared none at all — a picker with an empty list, which is the silent disabled
     * control the design system rejects. The band draws the absence sentence below in its
     * place rather than a chooser with nothing in it.
     */
    hasProfiles: profiles.length > 0,
    profileGroups: [
      {
        label: t("thread.profile.label"),
        rows: profileRows(profiles).map(({ profile: p, key, shadowed }) => ({
          // The key rather than the id on a shadowed row, because two profiles can share
          // an id and a picker that keys by value cannot express which of them was chosen.
          // The row is listed because it is in the file and refused because no lookup in
          // the product can reach it.
          id: shadowed ? key : p.id,
          label: p.name,
          note: shadowed ? undefined : p.runtime_id,
          unavailable: shadowed ? shadowedProfileNote(p.id, s.agents?.profiles_path) : undefined,
        })),
      },
    ] satisfies PickerGroup[],
    onProfile: (id: string) => s.setActiveProfile(id),

    modelLabel: t("thread.model.label"),
    modelGroups,
    modelValue: models.some((m) => m.value === s.activeModel) ? s.activeModel : null,
    modelPlaceholder: t("thread.startMode.default"),
    modelWhy: describe(models, s.activeModel, scope) ?? t("thread.model.why", { scope }),
    onModel: (id: string) => s.setActiveModel(id),
    /** The picker's replacement where the runtime said the model cannot be changed. */
    modelUnsupported,
    /** The adapter's sentence where its list is empty, in the picker's place. */
    modelAbsent,
    hasModels: models.length > 0,

    shareWorktree,
    onShareWorktree: setShareWorktree,
    shareLabel: t("thread.share"),
    // Addressing a Thread that already exists starts none, so the switch is about the next
    // launch here exactly as it is while a Thread is being replied to, and says so.
    shareWhy:
      t("thread.share.why") + (continuesThread || elsewhere ? t("thread.appliesToNext") : ""),

    /**
     * The line under the band: where this send lands, or what a fill does.
     *
     * **The addressed sentence comes first, because it overrides the others.** A mention
     * sends the prompt somewhere other than the selected Thread, and the guard against a
     * redirection nobody noticed is this line: it names the handle and the Thread's full
     * name, in the one element a reader already reads to find out where a press goes.
     */
    destination:
      route === "agent"
        ? addressed && elsewhere
          ? t("thread.destination.addressed", {
              handle: `@${addressed.handle}`,
              name: elsewhere.title,
            })
          : sendDestination(
              continuesThread,
              thread?.info?.metadata?.cwd ?? null,
              nextCwd,
              shareWorktree,
            )
        : null,
    routeNote:
      route === "terminal"
        ? t("composer.typesThisAtTheFocused")
        : null,
    /**
     * The absence where a profile picker would be, and it is what is left of `profileLine`.
     *
     * That field said `"{name} · {runtime_id}"` or, with nothing configured, the absence.
     * The name half became a second copy of the picker's own face the moment the two sat in
     * one band. **The runtime half went the same way and took 85px of the band with it**:
     * `profileGroups` gives every row `note: p.runtime_id`, which `Select` draws muted at
     * the right of the row, so the runtime is stated beside the name it belongs to in the
     * one place a reader is choosing between profiles. Drawn a second time on the closed
     * face it was, in the configuration this ships with, the literal `claude-code` next to
     * a control reading `Claude Code`.
     *
     * The absence stays, because it is the honesty rule's own case rather than a repeat of
     * anything: a picker with an empty list is a silent disabled control, and this sentence
     * stands where the control would be. It is never a `title` — an absence nobody hovers
     * over is an absence nobody is told about.
     */
    profileAbsence: route === "agent" && !profile ? t("thread.profile.none") : null,
    // Agent route only: routed at the terminal, sending fills a pane and neither holds nor
    // waits, so a note about the agent's turn would describe a button that is not there.
    note: route === "agent" ? composerNote : null,
    /**
     * A partial interrupt's caveat, drawn as text beside the Stop it qualifies. Null where
     * Stop is not the primary, and on `supported`, which owes no sentence.
     */
    stopNote: primary.stops && caps?.interrupt?.level === "partial" ? caps.interrupt.note : null,
    /** Which chord interrupts the turn from here, or null where nothing would. */
    interruptChord: interruptible ? (escInterrupts ? "agent.interrupt" : "agent.stop") : null,

    /**
     * What this prompt will carry out of the machine, on screen before it goes.
     *
     * `attachmentsFor` sends every staged item with the next prompt, and until now nothing
     * in this composer said so: the honesty rule's last clause is about code paths that
     * send what the user did not attach, and a staging area the user cannot see is the
     * same failure one step back. Each is removable, and the whole list can be cleared,
     * because a list that can only be added to is one that accumulates by accident.
     */
    attachments: s.stagedAttachments.map((attachment, index) => ({
      key: index,
      attachment,
      label: describeAttachment(attachment),
      remove: t("thread.attachments.remove"),
      onRemove: () => s.removeAttachment(index),
    })),
    attachmentsLead:
      s.stagedAttachments.length > 0
        ? t("thread.attachments.lead", { n: s.stagedAttachments.length })
        : null,
    attachmentsClear: t("thread.attachments.clear"),
    onAttachmentsClear: s.clearAttachments,

    held: held.map((entry, at) => ({
      id: entry.id,
      text: entry.text,
      why: turnLimit,
      attachments: entry.attachments.length,
      attachmentsLabel: t("thread.held.attachments", { n: entry.attachments.length }),
      onCancel: () => thread && s.cancelQueuedPrompt(thread.id, entry.id),
      cancel: t("thread.held.cancel"),
      cancelWhy: t(entry.unsent ? "thread.held.drop.why" : "thread.held.cancel.why"),
      unsent: entry.unsent ? t("thread.held.unsent", { reason: entry.unsent }) : null,
      again: t("thread.held.again"),
      // On the first alone: they go in order, so a later one cannot be sent before it.
      onAgain: at === 0 && entry.unsent ? () => thread && void s.retryQueuedPrompts(thread.id) : null,
    })),
    heldLine:
      held.length === 0 ? null : held[0]!.unsent ? t("thread.held.stopped") : t("thread.held", { n: held.length }),

    primary,
  };
}
