/**
 * @vitest-environment jsdom
 *
 * Completing a command from the pane it is being typed in.
 *
 * The whole path, mounted: the real `App` with its real keymap and its real window key
 * handler, a real `Terminal` with a real prompt drawn on it by bytes arriving through the
 * callback `ptySpawn` is handed, `currentLine` reading that row off the buffer, and the
 * menu inserting through the same `pty_write` a keystroke uses. Only the Tauri boundary is
 * stood in for, and `shellComplete` is stood in with what a real zsh returned on this
 * machine — `cargo test -p shell-integration -- completion` is where the claim that a
 * shell answers this way is made, and it makes it against a real shell on a real pty.
 *
 * The second claim here is a negative one and it is the point of the slice: **Tab is not
 * this**. The reason is written beside three separate bindings in `keymap.ts` and once
 * more in `README.md` — zsh and fish completion is better than anything Tervin would
 * write for arbitrary commands — and a suite that only proved the menu works would be
 * blind to the way a completion feature does damage.
 *
 * What is not claimed here: that a shell answers these lines this way. That is
 * `crates/shell-integration/tests/shell_completion.rs`, against a real zsh on a real pty,
 * and the constant below is what it saw. Nor that any of this lays out — jsdom lays
 * nothing out, and nobody has answered that half in a real window.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor, type RenderResult } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import * as api from "./lib/api";
import { overlayOpen, useWorkspace } from "./lib/store";
import { currentLine, paneObservability } from "./components/TerminalPane";
import { fromItsShell } from "./signedmarks.harness";

/** The id the backend gives the pane, which is what `pane://` events name. */
const BACKEND_PANE = "backend_completion";

/** A two-cell prompt, so the recorded start column is not zero. */
const PROMPT = "$ ";

/**
 * OSC 133;B, exactly as `tervin.zsh` writes it into `PS1`.
 *
 * The pane finds the prompt column with an OSC handler inside xterm's parser, so this is
 * fed as bytes rather than announced: the marker's position in the stream is what decides
 * the column, and an announcement has no position.
 */
const PROMPT_END = "\x1b]133;B\x07";

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

/** Every listener anything in the app registered, by event name. */
let listeners: Map<string, (payload: unknown) => void>;

/**
 * What zsh 5.9 actually answered for `git commit -` on the machine this was written on,
 * trimmed to four rows.
 *
 * Real values with compsys's real descriptions, because the shape is what the menu is
 * being asserted about: `--amend` does not extend the typed `-` by a whole word, and two
 * spellings of the same flag arrive as separate candidates.
 */
const GIT_COMMIT_FLAGS: api.ShellCompletions = {
  candidates: [
    { value: "--all", description: "stage all modified and deleted paths" },
    { value: "--amend", description: "amend the tip of the current branch" },
    { value: "--no-verify", description: "bypass pre-commit and commit-msg hooks" },
    { value: "--untracked-files", description: "show untracked files" },
  ],
  support: { level: "supported" },
  // A shell answered, so no program was run to produce this. The menu's footer says so.
  help_program: null, options: [],
};

/**
 * What `command_inspect` returns for `git commit -`, copied from the running command.
 *
 * The strip's whole claim is that it draws the classifier's parse rather than one of
 * its own, so a stub with invented values would be a test of a fake. These are the
 * bytes the Rust actually sends: `the_inspection_crosses_ipc_under_the_names_the_menu_reads`
 * in `crates/tervin-app/src/commands.rs` asserts the shape from the other side, and
 * `a_commands_tier_is_the_tier_that_command_would_get_on_its_own` in `rules-engine`
 * asserts the tiers are the classifier's.
 *
 * `matched_rule` is written here as null; Rust omits the key entirely when no rule
 * matched, which JavaScript reads as `undefined`. Nothing in the strip reads it.
 */
const COMMIT_PARSE: api.CommandInspection = {
  commands: [
    {
      raw: "git commit -",
      program: "git",
      env: [],
      first_argument: "commit",
      arguments: [
        { text: "commit", role: "first" },
        { text: "-", role: "flag" },
      ],
      unparsed: false,
      risk: {
        level: "low",
        categories: [],
        reasons: [],
        side_effects: [],
        matched_rule: null,
        enforceable: false,
      },
    },
  ],
  line: {
    level: "low",
    categories: [],
    reasons: [],
    side_effects: [],
    matched_rule: null,
    enforceable: false,
  },
  cross_command_reasons: [],
  explanation: null,
  expansion: null,
  caveats: [],
};

/**
 * The same, for `sudo rm -rf /tmp/x && git push` — the line 03.8 exists for.
 *
 * Two commands from one line, one critical and one high (spec 054 asks before every
 * push), and every assessment unenforceable because nothing gates what a user types at
 * their own prompt.
 */
const SUDO_AND_PUSH_PARSE: api.CommandInspection = {
  commands: [
    {
      raw: "sudo rm -rf /tmp/x",
      program: "sudo",
      env: [],
      first_argument: "rm",
      arguments: [
        { text: "rm", role: "first" },
        { text: "-rf", role: "flag" },
        { text: "/tmp/x", role: "operand" },
      ],
      unparsed: false,
      risk: {
        level: "critical",
        categories: ["privilege"],
        reasons: ["Runs with elevated privileges via `sudo`."],
        side_effects: ["Can modify any file on the system, outside this project."],
        matched_rule: "privilege.escalation",
        enforceable: false,
      },
    },
    {
      raw: "git push",
      program: "git",
      env: [],
      first_argument: "push",
      arguments: [{ text: "push", role: "first" }],
      unparsed: false,
      risk: {
        level: "high",
        categories: [],
        reasons: ["Tervin did not read the refs this push changes on a remote it cannot read."],
        side_effects: ["Unknown: Tervin could not read what this runs."],
        matched_rule: "execution.unread",
        enforceable: false,
      },
    },
  ],
  line: {
    level: "critical",
    categories: ["privilege"],
    reasons: [
      "Runs with elevated privileges via `sudo`.",
      "Tervin did not read the refs this push changes on a remote it cannot read.",
    ],
    side_effects: [
      "Can modify any file on the system, outside this project.",
      "Unknown: Tervin could not read what this runs.",
    ],
    matched_rule: "privilege.escalation",
    enforceable: false,
  },
  // The `sudo` row carries the whole of it, so there is nothing the line has that a
  // command in it does not. `CURL_PIPED_INTO_SH_PARSE` is the case where there is.
  cross_command_reasons: [],
  explanation: null,
  expansion: null,
  caveats: [],
};

/**
 * `curl -sSL https://example.com/i.sh | sh`, copied from the running command.
 *
 * The line the strip used to be silent about: two commands that classify low on their
 * own, and a pipeline that is remote code execution. `cargo test -p rules-engine --
 * a_line_whose_danger_is_the_join_says_so_where_no_command_can` is where these values are
 * asserted to be the classifier's; here they are what the strip has to draw.
 */
const CURL_PIPED_INTO_SH_PARSE: api.CommandInspection = {
  commands: [
    {
      raw: "curl -sSL https://example.com/i.sh",
      program: "curl",
      env: [],
      first_argument: "https://example.com/i.sh",
      arguments: [
        { text: "-sSL", role: "flag" },
        { text: "https://example.com/i.sh", role: "first" },
      ],
      unparsed: false,
      risk: {
        level: "low",
        categories: [],
        reasons: [],
        side_effects: [],
        matched_rule: null,
        enforceable: false,
      },
    },
    {
      raw: "sh",
      program: "sh",
      env: [],
      first_argument: null,
      arguments: [],
      unparsed: false,
      risk: {
        level: "low",
        categories: [],
        reasons: [],
        side_effects: [],
        matched_rule: null,
        enforceable: false,
      },
    },
  ],
  line: {
    level: "critical",
    categories: ["network"],
    reasons: ["Downloads a script from the network and executes it immediately."],
    side_effects: ["Runs code nobody has read, with this account's privileges."],
    matched_rule: "network.remote_execution",
    enforceable: false,
  },
  cross_command_reasons: [
    "Downloads a script from the network and executes it immediately.",
  ],
  explanation: null,
  expansion: null,
  caveats: [],
};

/**
 * `deploy`, aliased to a production `kubectl`, copied from the running command.
 *
 * The order of `arguments` is the fixture's whole point: `-f` is followed by its value
 * and `--context` by the one that makes the line critical, which is how it was typed and
 * what the strip has to draw. Grouped into flags and operands it would read
 * `apply -f --context k8s/ prod-cluster`, a command line nobody wrote.
 */
const DEPLOY_ALIAS_PARSE: api.CommandInspection = {
  commands: [
    {
      raw: "kubectl apply -f k8s/ --context prod-cluster",
      program: "kubectl",
      env: [],
      first_argument: "apply",
      arguments: [
        { text: "apply", role: "first" },
        { text: "-f", role: "flag" },
        { text: "k8s/", role: "operand" },
        { text: "--context", role: "flag" },
        { text: "prod-cluster", role: "operand" },
      ],
      unparsed: false,
      risk: {
        level: "critical",
        categories: ["network", "production"],
        reasons: ["`kubectl` targets what looks like a production environment."],
        side_effects: ["Affects a shared, live environment."],
        matched_rule: "production.deploy",
        enforceable: false,
      },
    },
  ],
  line: {
    level: "critical",
    categories: ["network", "production"],
    reasons: ["`kubectl` targets what looks like a production environment."],
    side_effects: ["Affects a shared, live environment."],
    matched_rule: "production.deploy",
    enforceable: false,
  },
  cross_command_reasons: [],
  // What `rules_engine::explain` restates for this line: the rule that matched, with
  // its markup taken off. Only Guided draws it, and this file is not about Guided.
  explanation: "kubectl targets what looks like a production environment.",
  expansion: {
    original: "deploy",
    expanded: "kubectl apply -f k8s/ --context prod-cluster",
    applied: [{ name: "deploy", expansion: "kubectl apply -f k8s/ --context prod-cluster" }],
  },
  caveats: [],
};

beforeAll(() => {
  installBrowserGaps();
  // jsdom implements neither, and the menu scrolls its selected row into view.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  feed = null;
  listeners = new Map();

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    listeners.set(event, handler as (payload: unknown) => void);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = fromItsShell(onOutput);
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });
  vi.spyOn(api, "shellComplete").mockResolvedValue(GIT_COMMIT_FLAGS);
  vi.spyOn(api, "commandInspect").mockResolvedValue(COMMIT_PARSE);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Where a real keystroke in a Tervin pane lands: xterm's own hidden textarea. */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal context to test");
  return input;
}

/** PTY output, exactly as the backend delivers it: raw bytes, never JSON. */
async function output(text: string) {
  await act(async () => {
    feed!(new TextEncoder().encode(text));
  });
}

/** The workspace's only pane, by the id the UI made — which is what the store keys on. */
function activePaneId(): string {
  const paneId = Object.keys(useWorkspace.getState().panes)[0];
  if (!paneId) throw new Error("the workspace opened no pane");
  return paneId;
}

/**
 * This pane's shell finishing a prompt: the prompt text, then its own OSC 133;B.
 *
 * Settled on `currentLine` answering rather than on the write returning: xterm's writes
 * are queued, and pressing the chord before the bytes have been applied would assert the
 * null case rather than the one under test.
 */
async function drawPrompt() {
  await output(PROMPT + PROMPT_END);
  await waitFor(() => expect(currentLine(activePaneId())).not.toBeNull());
}

/** The rows the menu is offering, as `value` and `description` pairs. */
function candidates(container: HTMLElement): { value: string; description: string }[] {
  return [...container.querySelectorAll('[data-testid="completion-candidate"]')].map((row) => {
    const spans = [...row.querySelectorAll("span")];
    return {
      value: spans[0]?.textContent ?? "",
      description: spans[1]?.textContent ?? "",
    };
  });
}

/** The index of the highlighted row, read the way a screen reader reads it. */
function selectedIndex(container: HTMLElement): number {
  return [...container.querySelectorAll('[data-testid="completion-candidate"]')].findIndex(
    (row) => row.getAttribute("aria-selected") === "true",
  );
}

/** What `writeToPane` sent, decoded back from the bytes it wrote. */
function written(): string[] {
  const write = api.ptyWrite as unknown as ReturnType<typeof vi.fn>;
  return write.mock.calls.map((call) => new TextDecoder().decode(call[1] as Uint8Array));
}

/**
 * Mount the workspace and wait until its pane is attached to a session.
 *
 * The wait is on observability rather than on `feed` arriving: `ptySpawn` being *called*
 * is what sets `feed`, and `feed` is the only route PTY bytes have into the pane. Output
 * fed before it exists reaches no terminal at all, so the prompt marker in it is never
 * parsed and the position is never recorded.
 */
async function openWorkspace(): Promise<RenderResult> {
  const view = await mountApp();
  await waitFor(() => expect(feed).not.toBeNull());
  await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));
  return view;
}

/**
 * Mount the workspace with `git commit -` typed at a prompt the shell has reported.
 *
 * Fed rather than typed, because that is what puts characters on a terminal's screen:
 * the keystroke goes to the shell and the shell echoes it back.
 */
async function atACommitPrompt(): Promise<RenderResult> {
  return atAPromptTyping("git commit -");
}

/** The same, for a line other than the one most of these tests are about. */
async function atAPromptTyping(line: string): Promise<RenderResult> {
  const view = await openWorkspace();
  await drawPrompt();
  await output(line);
  await waitFor(() => expect(currentLine(activePaneId())).toBe(line));
  return view;
}

/** The strip's rows: the program, the tier, and the word for whether it is gated. */
function inspected(container: HTMLElement): { program: string; tier: string; gate: string }[] {
  return [...container.querySelectorAll('[data-testid="inspector-command"]')].map((row) => ({
    program: row.querySelector('[data-testid="inspector-program"]')?.textContent ?? "",
    tier: row.querySelector('[data-testid="inspector-tier"]')?.textContent ?? "",
    gate: row.querySelector('[data-testid="inspector-gate"]')?.textContent ?? "",
  }));
}

describe("the completion menu", () => {
  it("opens_on_its_chord_and_offers_what_the_shell_answered", async () => {
    const { container } = await atACommitPrompt();

    const { reachedTarget } = pressKey(paneInput(container), "e", { meta: true });

    expect(reachedTarget).toBe(false);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="completion-menu"]')).toBeTruthy(),
    );
    // The line the answer is about, read off the screen and shown back so the menu is
    // visibly answering the question that was asked.
    expect(container.querySelector('[data-testid="completion-line"]')?.textContent).toBe(
      "git commit -",
    );
    // Asked about the line and the pane's directory, which is half the question.
    expect(api.shellComplete).toHaveBeenCalledWith("git commit -", expect.anything());

    await waitFor(() => expect(candidates(container)).toHaveLength(4));
    // Values *and* descriptions: at `COLUMNS=1` compsys drops the second entirely, and
    // this is the assertion that a menu built on that would fail.
    expect(candidates(container)[1]).toEqual({
      value: "--amend",
      description: "amend the tip of the current branch",
    });
  });

  it("moves_the_selection_with_the_arrow_keys", async () => {
    const { container } = await atACommitPrompt();
    pressKey(paneInput(container), "e", { meta: true });
    await waitFor(() => expect(candidates(container)).toHaveLength(4));

    const panel = container.querySelector('[data-testid="completion-menu"]')!;
    expect(selectedIndex(container)).toBe(0);

    pressKey(panel, "ArrowDown");
    pressKey(panel, "ArrowDown");
    expect(selectedIndex(container)).toBe(2);

    pressKey(panel, "ArrowUp");
    expect(selectedIndex(container)).toBe(1);

    // It stops rather than wrapping: an off-by-one at the top of a list is invisible,
    // and wrapping to the last row would insert something entirely different.
    pressKey(panel, "ArrowUp");
    pressKey(panel, "ArrowUp");
    expect(selectedIndex(container)).toBe(0);
  });

  it("types_only_the_missing_characters_and_sends_no_newline", async () => {
    const { container } = await atACommitPrompt();
    pressKey(paneInput(container), "e", { meta: true });
    await waitFor(() => expect(candidates(container)).toHaveLength(4));
    const panel = container.querySelector('[data-testid="completion-menu"]')!;
    // Nothing has been typed into the pane yet — the echo above went the other way.
    expect(written()).toEqual([]);

    pressKey(panel, "ArrowDown");
    pressKey(panel, "Enter");

    // `--amend` against a typed `-`: the tail, not the whole flag. Sending the flag
    // whole would send `--amend` after the typed `-`.
    expect(written()).toEqual(["-amend"]);
    // The newline is the user's to send: the bytes carry no Return.
    expect(written().join("")).not.toMatch(/[\r\n]/);
    // And it closes, handing the keyboard back to the pane.
    await waitFor(() => expect(useWorkspace.getState().completionMenu).toBeNull());
  });

  it("takes_the_keyboard_from_the_pane_while_it_is_up", async () => {
    // Not a polish question. The menu answers Return, and a pane still holding focus
    // underneath would run the half-typed `git commit -` instead of completing it.
    const { container } = await atACommitPrompt();
    expect(overlayOpen(useWorkspace.getState())).toBe(false);

    pressKey(paneInput(container), "e", { meta: true });

    expect(overlayOpen(useWorkspace.getState())).toBe(true);
    await waitFor(() => expect(candidates(container)).toHaveLength(4));

    // Escape is the way out, and it resolves as Close overlay rather than reaching the
    // shell — which is only true because `completionMenu` is in `overlayOpen`.
    expect(pressKey(document.body, "Escape").reachedTarget).toBe(false);
    expect(useWorkspace.getState().completionMenu).toBeNull();
    expect(overlayOpen(useWorkspace.getState())).toBe(false);
  });

  it("says_why_it_has_nothing_when_the_pane_has_no_readable_command_line", async () => {
    // A shell that never sends OSC 133;B — a pane opened on `ssh`, or on a shell whose
    // hook was declined — leaves this pane in this state for its whole life. The chord is
    // still handled, and the menu names the cause: silence here would be a shortcut that
    // does nothing in exactly the panes where the reason is worth hearing.
    const { container } = await openWorkspace();
    await output(`${PROMPT}git commit -`);

    const { reachedTarget } = pressKey(paneInput(container), "e", { meta: true });

    expect(reachedTarget).toBe(false);
    const empty = container.querySelector('[data-testid="completion-empty"]');
    expect(empty?.textContent).toContain("cannot read this pane's command line");
    // And no shell was driven on the strength of a line Tervin does not have.
    expect(api.shellComplete).not.toHaveBeenCalled();
  });

  it("does_not_ask_the_shell_about_a_prompt_with_nothing_on_it", async () => {
    const { container } = await openWorkspace();
    await drawPrompt();

    pressKey(paneInput(container), "e", { meta: true });

    const empty = container.querySelector('[data-testid="completion-empty"]');
    expect(empty?.textContent).toContain("Nothing is typed at the prompt");
    // zsh answers an empty line with every command on `PATH`, which is thousands of rows
    // and half a second spent making them, for a question nobody asked.
    expect(api.shellComplete).not.toHaveBeenCalled();
  });
});

describe("the command inspector", () => {
  it("names_every_command_in_a_compound_line_and_the_tier_the_classifier_gave_it", async () => {
    // The line the slice exists for. Read as one command it is a `sudo`; read as two it
    // is a `sudo` and a push, and only the second reading is the one that gates an
    // agent — so it is the only reading a user is owed before Return.
    vi.mocked(api.commandInspect).mockResolvedValue(SUDO_AND_PUSH_PARSE);
    const { container } = await atAPromptTyping("sudo rm -rf /tmp/x && git push");

    pressKey(paneInput(container), "e", { meta: true });

    await waitFor(() => expect(inspected(container)).toHaveLength(2));
    expect(inspected(container)).toEqual([
      { program: "sudo", tier: "critical", gate: "observed" },
      { program: "git", tier: "high", gate: "observed" },
    ]);
    // Asked about the line as typed and about the pane's directory: `rm -rf .` in the
    // project root is a different sentence from `rm -rf .` anywhere else, and the
    // classifier needs the directory to tell them apart.
    expect(api.commandInspect).toHaveBeenCalledWith(
      "sudo rm -rf /tmp/x && git push",
      expect.anything(),
    );

    // The parse, not a re-description of the line: `-rf` is a flag and `rm` is `sudo`'s
    // first argument, which is what the classifier read them as.
    const first = container.querySelectorAll('[data-testid="inspector-command"]')[0]!;
    expect(first.querySelector('[data-testid="inspector-first-argument"]')?.textContent).toBe(
      "rm",
    );
    expect(first.querySelector('[data-testid="inspector-flag"]')?.textContent).toBe("-rf");
    // And the classifier's own sentence, verbatim rather than summarised here.
    expect(first.querySelector('[data-testid="inspector-reason"]')?.textContent).toBe(
      "Runs with elevated privileges via `sudo`.",
    );
  });

  it("says_observed_and_never_approved_because_nothing_gates_a_typed_line", async () => {
    // The honesty rule, in the place it is easiest to break: a tier drawn beside a
    // command line invites the reading that something checked it. Nothing did. The
    // bytes go to a pty and the shell runs them, and the strip has to say so rather
    // than let a colour imply a gate.
    vi.mocked(api.commandInspect).mockResolvedValue(SUDO_AND_PUSH_PARSE);
    const { container } = await atAPromptTyping("sudo rm -rf /tmp/x && git push");

    pressKey(paneInput(container), "e", { meta: true });

    await waitFor(() => expect(inspected(container)).toHaveLength(2));
    const strip = container.querySelector('[data-testid="command-inspector"]')!;
    expect(inspected(container).map((row) => row.gate)).toEqual(["observed", "observed"]);
    expect(strip.textContent).not.toMatch(/approv/i);
    expect(strip.textContent).not.toMatch(/\bblocked\b|\bprevented\b/i);
    // And the reason it says observed, said out loud rather than left to the word.
    expect(
      container.querySelector('[data-testid="inspector-disclosure"]')?.textContent,
    ).toContain("does not gate this");
  });

  it("says_what_a_low_git_command_does_not_protect_and_only_beside_one", async () => {
    // Spec 054 FR-027: a Low git line keeps D19's four outcomes and no more, and the
    // exclusions are said where that Low verdict is drawn (T017).
    const { container } = await atACommitPrompt();
    pressKey(paneInput(container), "e", { meta: true });
    await waitFor(() =>
      expect(inspected(container)).toEqual([{ program: "git", tier: "low", gate: "observed" }]),
    );
    const said = container.querySelector('[data-testid="inspector-git-low"]')?.textContent ?? "";
    expect(said).toContain("ignored or untracked files");
    expect(said).toContain("staged");
    expect(said).toContain("stash entry");
    expect(said).toContain("configuration");
  });

  it("says_nothing_about_git_s_low_promise_where_no_git_command_is_low", async () => {
    vi.mocked(api.commandInspect).mockResolvedValue(SUDO_AND_PUSH_PARSE);
    const { container } = await atAPromptTyping("sudo rm -rf /tmp/x && git push");
    pressKey(paneInput(container), "e", { meta: true });
    await waitFor(() => expect(inspected(container)).toHaveLength(2));
    expect(container.querySelector('[data-testid="inspector-git-low"]')).toBeNull();
  });

  it("takes_the_word_for_the_gate_from_the_assessment_rather_than_writing_it_in", async () => {
    // `enforceable` is the field that carries the distinction everywhere else in the
    // app, and the strip has to read it rather than assume it. A hard-coded "observed"
    // would be correct today and would keep reading correctly the day the backend
    // stopped meaning it — which is the failure mode the field exists to prevent.
    vi.mocked(api.commandInspect).mockResolvedValue({
      ...SUDO_AND_PUSH_PARSE,
      commands: SUDO_AND_PUSH_PARSE.commands.map((command) => ({
        ...command,
        risk: { ...command.risk, enforceable: true },
      })),
    });
    const { container } = await atAPromptTyping("sudo rm -rf /tmp/x && git push");

    pressKey(paneInput(container), "e", { meta: true });

    await waitFor(() => expect(inspected(container)).toHaveLength(2));
    expect(inspected(container).map((row) => row.gate)).toEqual(["gated", "gated"]);
  });

  it("shows_the_expansion_when_an_alias_changed_what_was_classified", async () => {
    // A parse of a line the user cannot see is worse than no parse. `deploy` on the
    // prompt and `kubectl` in the strip is exactly the moment someone concludes the
    // strip is broken, unless the substitution is named.
    vi.mocked(api.commandInspect).mockResolvedValue(DEPLOY_ALIAS_PARSE);
    const { container } = await atAPromptTyping("deploy");

    pressKey(paneInput(container), "e", { meta: true });

    await waitFor(() => expect(inspected(container)).toHaveLength(1));
    expect(container.querySelector('[data-testid="inspector-expansion"]')?.textContent).toBe(
      "kubectl apply -f k8s/ --context prod-cluster",
    );
    expect(inspected(container)[0]).toEqual({
      program: "kubectl",
      tier: "critical",
      gate: "observed",
    });
  });

  it("draws_the_arguments_in_the_order_they_were_typed", async () => {
    // A strip that regroups tokens draws a command line the user never wrote. For this
    // line the regrouped reading is `apply -f --context k8s/ prod-cluster`: `--context`
    // separated from the value that makes it critical, and `-f` holding someone else's.
    // The claim the strip makes is that it shows the classifier's reading, and inventing
    // an argument order is the smallest possible way to break it.
    vi.mocked(api.commandInspect).mockResolvedValue(DEPLOY_ALIAS_PARSE);
    const { container } = await atAPromptTyping("deploy");

    pressKey(paneInput(container), "e", { meta: true });

    await waitFor(() => expect(inspected(container)).toHaveLength(1));
    const row = container.querySelector('[data-testid="inspector-command"]')!;
    const tokens = [
      ...row.querySelectorAll(
        '[data-testid="inspector-first-argument"], [data-testid="inspector-flag"], [data-testid="inspector-operand"]',
      ),
    ].map((token) => token.textContent);
    expect(tokens).toEqual(["apply", "-f", "k8s/", "--context", "prod-cluster"]);
  });

  it("says_what_the_line_is_when_no_command_in_it_says_it", async () => {
    // `curl … | sh`, which is why the classifier reads pipelines rather than commands
    // alone. Both rows are low and honestly so — a download is a download and a shell is
    // a shell — so the strip has to carry the line's own verdict, or the surface built
    // to show risk shows two muted chips for the canonical download-and-execute
    // one-liner and has nothing at all to say about it.
    vi.mocked(api.commandInspect).mockResolvedValue(CURL_PIPED_INTO_SH_PARSE);
    const { container } = await atAPromptTyping("curl -sSL https://example.com/i.sh | sh");

    pressKey(paneInput(container), "e", { meta: true });

    await waitFor(() => expect(inspected(container)).toHaveLength(2));
    expect(inspected(container).map((row) => row.tier)).toEqual(["low", "low"]);
    // The verdict a gate would act on, drawn where neither row could carry it.
    expect(container.querySelector('[data-testid="inspector-line-tier"]')?.textContent).toBe(
      "critical",
    );
    // And the classifier's sentence, attributed to the line rather than to a row that
    // did not earn it.
    expect(container.querySelector('[data-testid="inspector-line-reason"]')?.textContent).toBe(
      "Downloads a script from the network and executes it immediately.",
    );
  });

  it("does_not_repeat_the_line_tier_when_there_is_only_one_command", async () => {
    // With one command the line and the row are the same assessment, and a second chip
    // saying the same word twice is the dashboard clutter the interface rules reject.
    vi.mocked(api.commandInspect).mockResolvedValue(DEPLOY_ALIAS_PARSE);
    const { container } = await atAPromptTyping("deploy");

    pressKey(paneInput(container), "e", { meta: true });

    await waitFor(() => expect(inspected(container)).toHaveLength(1));
    expect(container.querySelector('[data-testid="inspector-line-tier"]')).toBeNull();
  });

  it("shows_the_line_tier_where_the_only_command_is_not_the_whole_line", async () => {
    // `echo |` is one low command and a line that is not all there (#366).
    vi.mocked(api.commandInspect).mockResolvedValue({
      ...COMMIT_PARSE,
      line: { ...COMMIT_PARSE.line, level: "moderate" },
    });
    const { container } = await atACommitPrompt();

    pressKey(paneInput(container), "e", { meta: true });

    await waitFor(() => expect(inspected(container)).toHaveLength(1));
    expect(container.querySelector('[data-testid="inspector-line-tier"]')?.textContent).toBe("moderate");
  });

  it("shows_the_line_tier_where_there_is_no_command_row", async () => {
    // `X=1 &&` (#366).
    vi.mocked(api.commandInspect).mockResolvedValue({
      ...COMMIT_PARSE,
      commands: [],
      line: { ...COMMIT_PARSE.line, level: "moderate" },
    });
    const { container } = await atACommitPrompt();

    pressKey(paneInput(container), "e", { meta: true });

    await waitFor(() =>
      expect(container.querySelector('[data-testid="inspector-line-tier"]')?.textContent).toBe("moderate"),
    );
  });

  it("discloses_an_alias_table_it_could_not_read", async () => {
    // The strip classifies the expanded line, so an alias table that could not be read
    // means it classified the typed word instead — `deploy` is an unknown program and
    // reads low. That is the failure the expansion exists to prevent, reached silently,
    // and an empty alias map is what it looks like from the inside: identical to a
    // machine with no aliases at all.
    vi.mocked(api.commandInspect).mockResolvedValue({
      ...COMMIT_PARSE,
      caveats: [
        "Tervin could not read your shell aliases, so this line was classified exactly as typed. This is not the same as having none.",
        "Could not read aliases from zsh: timed out after 5s",
      ],
    });
    const { container } = await atACommitPrompt();

    pressKey(paneInput(container), "e", { meta: true });

    await waitFor(() => expect(inspected(container)).toHaveLength(1));
    const caveats = [
      ...container.querySelectorAll('[data-testid="inspector-caveat"]'),
    ].map((node) => node.textContent);
    expect(caveats[0]).toContain("not the same as having none");
    // The cause as well as the fact: a timeout and an unrecognised shell send a user to
    // fix different things.
    expect(caveats[1]).toContain("timed out");
  });

  it("is_not_drawn_for_a_pane_whose_command_line_cannot_be_read", async () => {
    // The strip describes a line. With no line there is nothing to describe, and a
    // classifier asked about a line Tervin does not have would be answering about the
    // empty string — which classifies as low, and would draw a reassuring row about a
    // command nobody can see.
    const { container } = await openWorkspace();
    await output(`${PROMPT}sudo rm -rf /tmp/x`);

    pressKey(paneInput(container), "e", { meta: true });

    expect(container.querySelector('[data-testid="command-inspector"]')).toBeNull();
    expect(api.commandInspect).not.toHaveBeenCalled();
  });
});

describe("the key this feature was deliberately not given", () => {
  it("tab_in_a_focused_pane_is_still_the_shells", async () => {
    // The decision `keymap.ts` records three times over. zsh and fish completion is
    // better than anything Tervin would write for arbitrary commands, so Tab has to keep
    // reaching the shell — including in the one state where a completion menu would
    // most plausibly have claimed it.
    const { container } = await atACommitPrompt();

    expect(pressKey(paneInput(container), "Tab")).toEqual({ reachedTarget: true });

    expect(useWorkspace.getState().completionMenu).toBeNull();
    expect(api.shellComplete).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="completion-menu"]')).toBeNull();
  });

  it("tab_is_still_the_shells_while_the_menu_is_open", async () => {
    // The other half: an overlay holding the keyboard must not turn Tab into a Tervin
    // key either. With the menu up the context is `overlay`, where nothing is bound to
    // Tab, so the keystroke reaches the panel and Tervin does nothing with it.
    const { container } = await atACommitPrompt();
    pressKey(paneInput(container), "e", { meta: true });
    await waitFor(() => expect(candidates(container)).toHaveLength(4));
    const panel = container.querySelector('[data-testid="completion-menu"]')!;

    expect(pressKey(panel, "Tab")).toEqual({ reachedTarget: true });
    expect(written()).toEqual([]);
  });
});
