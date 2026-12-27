/**
 * Registering an agent and choosing it, the way a person does.
 *
 * Both scenarios that drive an agent need the same three steps — type a command line
 * into Settings, pick the profile, send a prompt — and both need them done through the
 * interface rather than over IPC. `agents_add_acp` was one of the ten commands spec 01
 * found defined and never registered, so a scenario that called the backend directly
 * would go green on a build where the button does nothing.
 */
import fs from "node:fs";
import { Key } from "webdriverio";
import { DEFAULT_BINDINGS, parseChord } from "../../ui/src/lib/keymap";
import { appPid, appStderrLog } from "./app";
import { ipc } from "./ipc";

/**
 * The keys to press for an action, read out of the keymap rather than written here.
 *
 * A chord typed into a spec is a second copy of a list this repository keeps exactly
 * one of, and this copy went stale the way a copy does. `surface.agents` was `mod+3`
 * when these helpers were written; the surface chords have since moved and it is
 * `mod+2`, with `mod+3` now opening the Ledger — a real surface, which renders, which
 * has no composer on it. So the `before` hook of every permission-gate run since that
 * move has failed with *"⌘3 did not reach the Agents surface"*: a true sentence about
 * a chord nobody rebound, from a helper asserting against a keymap it had stopped
 * agreeing with. Derived, the two cannot come apart.
 *
 * The rest of the lane still writes its chords by hand, and this does not go and
 * change them: this is the one that was observed to break, and the helper is exported
 * so the next one to break can stop being a copy rather than be rewritten from it.
 *
 * macOS only, which is what the lane is: `mod` is Command here and Control elsewhere,
 * and there is no second platform to be wrong about.
 *
 * `PRESSED_BY_AGENT_HELPERS` is every action this file presses, and it exists so
 * `agents.test.ts` can resolve all three in the fast suite. Derivation stops a binding
 * that moved; only that test stops one that was renamed, which `chordFor` would
 * otherwise report from inside a desktop run that had already built everything.
 */
export const PRESSED_BY_AGENT_HELPERS = [
  "settings.open",
  "surface.agents",
  "palette.open",
] as const;

export function chordFor(actionId: string): string[] {
  const binding = DEFAULT_BINDINGS.find((b) => b.id === actionId);
  if (!binding) {
    throw new Error(
      `\`${actionId}\` is not in DEFAULT_BINDINGS, so this helper is pressing keys for ` +
        "an action that no longer exists. Look for the rename in ui/src/lib/keymap.ts.",
    );
  }
  // `parseChord` refuses a two-chord sequence — a prefix like `mod+k mod+b` — rather
  // than silently reading half of it. Nothing here binds one, and if something does,
  // this says so instead of pressing the wrong keys.
  const chord = parseChord(binding.keys);
  if (!chord) {
    throw new Error(
      `\`${actionId}\` is bound to \`${binding.keys}\`, which is not a single chord. ` +
        "browser.keys() presses one; teach this helper sequences before binding one here.",
    );
  }
  const keys: string[] = [];
  if (chord.mod) keys.push(Key.Command);
  if (chord.ctrl) keys.push(Key.Control);
  if (chord.alt) keys.push(Key.Alt);
  if (chord.shift) keys.push(Key.Shift);
  keys.push(chord.key);
  return keys;
}

/**
 * How to name that chord in a failure message.
 *
 * The keymap's own spelling — `mod+2` — rather than `formatChord`'s ⌘2, because
 * `formatChord` decides between ⌘ and Ctrl by reading `navigator.platform`, and in the
 * Node process a spec runs in there is a `navigator` with no `platform` on it. It would
 * quietly print "Ctrl+2" for a run on a Mac pressing Command. A message that names the
 * binding is also the thing to grep for.
 */
export function chordLabel(actionId: string): string {
  const binding = DEFAULT_BINDINGS.find((b) => b.id === actionId);
  return binding ? `\`${actionId}\` (${binding.keys})` : `\`${actionId}\` (unbound)`;
}

/** The `settings.open` binding in ui/src/lib/keymap.ts. */
async function openSettings(): Promise<void> {
  await browser.keys(chordFor("settings.open"));
  await $('[data-testid="settings-surface"]').waitForDisplayed({
    timeoutMsg: `${chordLabel("settings.open")} did not open the Settings surface`,
  });
}

/**
 * Leave Settings for the Terminal surface.
 *
 * Settings has no Close button since phase 2b: it is a surface rather than a dialog, so
 * the way out is the surface you go to next, and `surface.terminal` is the one every
 * caller here wants back.
 */
async function leaveSettings(): Promise<void> {
  await browser.keys(chordFor("surface.terminal"));
  await $('[data-testid="settings-surface"]').waitForDisplayed({
    reverse: true,
    timeoutMsg: `${chordLabel("surface.terminal")} did not leave the Settings surface`,
  });
}

/**
 * `agents_add_acp` derives the profile id from the display name: `slug(name) + "-acp"`.
 * See crates/tervin-app/src/commands.rs.
 */
export function profileIdFor(displayName: string): string {
  return `${displayName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-acp`;
}

/**
 * Register an ACP agent by typing its command line into Settings, and answer with
 * what the panel said about it.
 *
 * The text is returned rather than asserted here, because the two callers want
 * opposite things from it: one needs the agent to have been found, the other needs
 * Tervin to say plainly that it was not.
 */
export async function registerAcpAgent(name: string, commandLine: string): Promise<string> {
  await openSettings();
  // One press since spec 048: Settings is one scrolling page with no sub-nav, and the
  // agents' profiles are the Agents group under Agent tools, which opens in place. The
  // page is rebuilt each time it is opened, so the group starts closed and the press opens it.
  await $('[data-testid="settings-nav-agents"]').click();

  await $('[data-testid="add-acp-name"]').setValue(name);
  await $('[data-testid="add-acp-command"]').setValue(commandLine);
  await $('[data-testid="add-acp-submit"]').click();

  // The panel reports what it found. Waiting on it rather than on a fixed pause is
  // what makes the profile guaranteed to exist before the composer is asked for it.
  const result = await $('[data-testid="add-acp-result"]');
  await result.waitForDisplayed({ timeoutMsg: "adding the ACP agent never reported back" });
  const text = await result.getText();

  await leaveSettings();
  return text;
}

/** `surface.agents`, where the Thread and its timeline live. */
export async function openAgentsSurface(): Promise<void> {
  await browser.keys(chordFor("surface.agents"));
  await $('[data-testid="thread-composer"]').waitForDisplayed({
    timeout: 20_000,
    timeoutMsg: `${chordLabel("surface.agents")} did not reach the Agents surface`,
  });
}

/**
 * Every palette row's text, read in one pass.
 *
 * One `browser.execute` rather than `$$(…).map(el => el.getText())`, and this is a fix
 * for a flake that was reproduced rather than a tidy-up. WebdriverIO's element array is
 * lazy: `map` re-queries and then indexes, so a list that changes between the query and
 * the index throws *"Index out of bounds! $$([data-testid=\"palette-result\"]) returned
 * only 1 elements"* — and `waitUntil` treats a condition that throws as a failed wait
 * rather than as "not settled yet", so the whole `before` hook dies. The palette re-runs
 * its filter as React sees the typed query, which is exactly a list changing under a
 * read. It happened once in ten runs of this spec with twelve spinners on a ten-core
 * machine, and not once in ten runs without them.
 *
 * Reading the DOM inside the page removes the window instead of widening it: one round
 * trip, one snapshot, no handles that can go stale. `textContent` rather than rendered
 * text, which is what makes it one call — it concatenates the row's three spans with no
 * separator, so the assertion looks for the label as a substring, which is what it did
 * before. `eventKinds` in `permission-gate.e2e.ts` reads the timeline the same way for
 * the same reason.
 */
async function paletteRows(): Promise<string[]> {
  return await browser.execute(() =>
    Array.from(document.querySelectorAll('[data-testid="palette-result"]')).map(
      (el) => el.textContent ?? "",
    ),
  );
}

/**
 * Choose which agent the next Thread runs as, through the command palette.
 *
 * Not through the composer's profile `<select>` beside it, and this is a limitation of
 * the driver rather than a preference. WebdriverIO implements `selectByAttribute` as a
 * click on the `<option>`; WKWebView accepts that click, answers success, and changes
 * nothing — no selection moves and no `change` event fires, so React never hears about
 * it. The first run of the permission-gate scenario passed that call and then launched
 * the *default* profile, which is the real `claude` CLI, which failed on "Not logged
 * in". A green-looking selector that silently selects nothing is worse than one that
 * throws, so the palette — which is keyboard-only and a documented way to switch
 * profile (`CommandPalette.tsx`, "this is the fast path for switching account") — is
 * the route used here.
 *
 * The query is asserted to match exactly one entry before Return is pressed, because
 * the palette runs whichever row is highlighted. `id` is for a profile Settings did not add.
 */
export async function selectAgentProfile(name: string, id = profileIdFor(name)): Promise<void> {
  const entry = `Agent: ${name}`;
  await browser.keys(chordFor("palette.open"));
  const input = await $('[data-testid="palette-input"]');
  await input.waitForDisplayed({
    timeoutMsg: `${chordLabel("palette.open")} did not open the command palette`,
  });
  await input.setValue(name);

  let rows: string[] = [];
  try {
    await browser.waitUntil(
      async () => {
        rows = await paletteRows();
        return rows.length === 1 && rows[0]!.includes(entry);
      },
      { timeout: 10_000, timeoutMsg: `the palette did not narrow to \`${entry}\` alone` },
    );
  } catch (e) {
    // What was on screen instead, which is the whole of what makes this readable: the
    // list is either still wide, or narrowed to something else, and those want opposite
    // fixes.
    throw new Error(
      `${(e as Error).message}\nThe palette was showing ${rows.length} row(s):` +
        `${rows.map((r) => `\n  ${r}`).join("") || " none"}`,
    );
  }
  await browser.keys([Key.Enter]);
  await input.waitForDisplayed({ reverse: true, timeoutMsg: "the palette stayed open" });

  // The composer names the profile it will launch, which is the only place the app says
  // out loud which agent a Thread will be. Asserted rather than assumed: this is
  // exactly the step that failed silently before.
  await expect($('[data-testid="thread-profile-line"]')).toHaveText(
    expect.stringContaining(id),
  );
}

/**
 * Type a prompt into the composer and send it, the way a person would.
 *
 * The wait between the two is not padding. Send is disabled while the box is empty,
 * a click on a disabled button is accepted by the driver and ignored by the browser,
 * and `send()` returns early on an empty prompt as well — so a click that arrives
 * before React has seen the typing is a silent no-op that leaves the run waiting sixty
 * seconds for an agent nobody asked for. Waiting for the button to become enabled is
 * waiting for the state the click depends on, which is the thing a `pause` would only
 * have guessed at.
 */
export async function ask(text: string): Promise<void> {
  const composer = await $('[data-testid="thread-composer"]');
  await composer.waitForDisplayed();
  await composer.setValue(text);
  const send = await $('[data-testid="thread-send"]');
  await send.waitForEnabled({
    timeoutMsg:
      "the Send button never became live after the prompt was typed, so nothing would " +
      "have been sent. The composer holds: " +
      `\`${await composer.getValue()}\``,
  });
  await send.click();
}

// The three host answers below are declared narrowed to the fields a failure reads,
// rather than imported from `ui/src/lib/api.ts`. Deliberate: this is a diagnostic, and
// it must not stop compiling because a field it never looks at moved.

/**
 * What `threads_recent` answers with.
 *
 * Flat, because `RecentThread` carries the Thread under `#[serde(flatten)]`; reading it
 * as `{ thread: … }` is what the first version did and it threw "Cannot read properties
 * of undefined" from inside the diagnostic — caught by `describeAgentState`'s own guard
 * and printed instead of the state it was there to report. Found by forcing a wait to
 * time out rather than by reading the type, which is the only way a failure path ever
 * gets tested.
 */
interface RecentThreadRow {
  id: string;
  state: string;
  task_title: string;
}

/** What `thread_info` answers with. */
interface ThreadInfoRow {
  running: boolean;
  turn_active: boolean;
  diagnostics: { severity: string; message: string }[];
}

/** One recorded event. */
interface StoredEvent {
  payload: { type: string };
}

/**
 * Event kinds the timeline never draws, whatever the store holds.
 *
 * The `visible` filter in `ui/src/components/ThreadPanel.tsx`, minus the one case that
 * depends on a setting: an `agent.message` marked as reasoning is also hidden while
 * reasoning is off, and that is said in the sentence rather than listed here, because
 * excluding the whole kind would hide a missing `RESULT=`.
 */
const HIDDEN_FROM_THE_TIMELINE = ["thread.state", "subagent.progress", "reasoning.progress"];

/** The last `lines` lines of a file, or a sentence saying why there are none. */
function tail(file: string, lines: number): string {
  try {
    const text = fs.readFileSync(file, "utf8").trimEnd();
    if (!text) return "(empty)";
    return text.split("\n").slice(-lines).join("\n");
  } catch (e) {
    return `(unreadable: ${(e as Error).message})`;
  }
}

/**
 * Everything the harness can find out about the agent that was supposed to answer.
 *
 * **Why this exists.** The permission-gate scenario used to fail with "the agent never
 * reported `RESULT=`" and the timeline appended — and on the one CI run that failed, the
 * timeline was blank, so the message said nothing at all about the cause. A blank
 * timeline is consistent with four different things: the prompt was never sent, the
 * agent process never spawned, it spawned and died, or it ran perfectly and the *window*
 * lost the events. Those need four different fixes and the message distinguished none of
 * them.
 *
 * Each block below is chosen to separate one of those from the others:
 *
 *   - **The store's event count against the timeline's.** The decisive one. Events are
 *     written to SQLite by the host and pushed to the window separately, so a store that
 *     holds events the timeline does not is the window dropping them — not the agent
 *     being silent. Nothing else tells those two apart, and they look identical on
 *     screen.
 *   - **`thread_info().diagnostics`.** Where the ACP adapter puts every line the agent
 *     wrote to stderr, which is where a python traceback goes. An agent that died
 *     explains itself here and nowhere the harness could otherwise see.
 *   - **`running` and `turn_active`.** A live session with a turn in flight is an agent
 *     that is *blocked*, which under the permission gate is the correct state and not a
 *     hang. Without this, being held and being dead read the same.
 *   - **Whether any Thread exists at all.** No row means nothing was ever started, which
 *     moves the question to the composer and the notice rail rather than to the agent.
 *   - **The notice rail.** Where a `thread_start` that threw puts its reason. That error
 *     never reaches the timeline, so a launch failure is invisible to a timeline dump.
 *   - **The app's pid and stderr.** The case where the process under test is the thing
 *     that went.
 *
 * Never throws. It is only ever called while something else has already failed, and a
 * diagnostic that replaces the real error with its own is worse than no diagnostic.
 */
export async function describeAgentState(): Promise<string> {
  const out: string[] = [];
  const say = (line: string) => out.push(line);

  let shownKinds: string[] = [];
  // Whether the timeline was on screen and answered at all, which is not the same
  // question as whether it had rows. It is separated because the comparison below reads
  // an unanswered timeline as an empty one, and then accuses the window of dropping
  // every event the store holds — which is what it did, on a run where the surface had
  // simply been navigated away from. This is the direction the honesty rule cares about:
  // saying nothing is recoverable, blaming the wrong thing is not.
  let timelineAnswered = false;
  try {
    shownKinds = await browser.execute(() =>
      Array.from(document.querySelectorAll('[data-testid="thread-event"]')).map(
        (el) => el.getAttribute("data-event-kind") ?? "",
      ),
    );
    const text = await $('[data-testid="thread-timeline"]').getText();
    timelineAnswered = true;
    say(`The timeline is showing ${shownKinds.length} row(s): ${shownKinds.join(", ") || "none"}`);
    say(`  ${text.trim() || "(no text)"}`);
  } catch (e) {
    say(
      `The timeline could not be read, so nothing below is a claim about what it drew: ${
        (e as Error).message
      }`,
    );
  }

  try {
    const notices = await $$('[data-testid="notice"]').map((el) => el.getText());
    say(
      notices.length === 0
        ? "The notice rail is empty, so nothing refused out loud."
        : `The notice rail holds ${notices.length}: ${notices.map((n) => `\n  ${n}`).join("")}`,
    );
  } catch (e) {
    say(`The notice rail could not be read: ${(e as Error).message}`);
  }

  try {
    const recent = await ipc<RecentThreadRow[]>("threads_recent", { limit: 3 });
    if (recent.length === 0) {
      say(
        "No Thread exists in this profile's database, so none was ever started. The " +
          "question is the composer and the notice rail above, not the agent.",
      );
    } else {
      const newest = recent[0]!;
      say(`The newest Thread is ${newest.id} — state ${newest.state}, "${newest.task_title}".`);

      const { events: stored } = await ipc<{ events: StoredEvent[] }>("thread_events", {
        threadId: newest.id,
        limit: 200,
        mayOmit: [],
      });
      say(
        `The store recorded ${stored.length} event(s) for it: ` +
          `${stored.map((e) => e.payload.type).join(", ") || "none"}`,
      );
      // Kinds rather than a count, and the difference is the whole reliability of this
      // line. Counting accuses the window on every healthy run: the timeline drops
      // `thread.state` by design and collapses runs of identical consecutive events into
      // one row, so a store of sixteen against a timeline of twelve is what *correct*
      // looks like — which the first version of this said out loud, wrongly, the first
      // time it ran. A kind the store recorded and the timeline draws none of survives
      // both, because a collapsed run still leaves one row of its kind.
      const drawn = new Set(shownKinds);
      const missing = !timelineAnswered
        ? []
        : [...new Set(stored.map((e) => e.payload.type))]
            .filter((kind) => !HIDDEN_FROM_THE_TIMELINE.includes(kind))
            .filter((kind) => !drawn.has(kind));
      if (!timelineAnswered) {
        say("The timeline never answered, so the store cannot be held against it here.");
      } else if (missing.length === 0) {
        say("Every kind the store recorded is drawn on the timeline.");
      } else {
        // The one line worth reading first when it appears.
        say(
          `>> The store holds kinds the timeline draws none of: ${missing.join(", ")}. ` +
            "One innocent reading is left, and only one: an `agent.message` that is " +
            "reasoning is hidden while reasoning is off. Anything else here means the " +
            "agent was not silent and the window lost it. `appendThreadEvent` in " +
            "ui/src/lib/store.ts discards an event for a Thread it has not been told " +
            "about yet, and `upsertThread` then writes `events: []` over anything that " +
            "did land, so everything emitted between the host starting the session and " +
            "`thread_start` answering the webview can go missing.",
        );
      }

      const info = await ipc<ThreadInfoRow | null>("thread_info", { threadId: newest.id });
      if (!info) {
        say("The registry holds no live session for it, so the agent process is gone.");
      } else {
        say(
          `The session is ${info.running ? "running" : "not running"} and its turn is ` +
            `${info.turn_active ? "active — a blocked agent looks exactly like this" : "not active"}.`,
        );
        say(
          info.diagnostics.length === 0
            ? "The agent wrote nothing to stderr."
            : `The agent's own stderr, as diagnostics:${info.diagnostics
                .map((d) => `\n  [${d.severity}] ${d.message}`)
                .join("")}`,
        );
      }
    }
  } catch (e) {
    say(`The host could not be asked about the Thread: ${(e as Error).message}`);
  }

  const pid = appPid();
  say(pid === null ? "The application is not running." : `The application is running (pid ${pid}).`);
  say(`The last of ${appStderrLog}:\n${tail(appStderrLog, 20)}`);

  return out.join("\n");
}
