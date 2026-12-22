/**
 * @vitest-environment jsdom
 *
 * The management surface: authoring a trigger, trying it against pasted output, and
 * reading what a committed one is allowed to do.
 *
 * The claim spec 07 asks for is that a trigger can be written and tested "without
 * attaching it to a live pane", so every test here renders Settings alone: no pane is
 * mounted, no tab exists, and `ptySpawn` is watched to prove none is opened.
 *
 * What is stood in for, and what is not. The three commands are stubbed in the shapes
 * `crates/tervin-app/src/commands.rs` defines — a jsdom process has no Tauri host, so the
 * boundary is the one thing that cannot be real here. The engine behind them is not
 * simulated anywhere: what `triggers_test` actually answers is asserted against the real
 * `regex` and the real `TriggerScanner` in `crates/tervin-app/tests/triggers_store.rs`,
 * including that a pattern which will not compile comes back with a reason rather than an
 * empty list. This file asserts what the *surface* does with those answers.
 *
 * The pattern the first test types is `(?i)error\[E\d+\]`, and that is the point of it:
 * an inline flag group is valid in Rust's `regex` and a `SyntaxError` in JavaScript. A
 * panel that previewed matches with `new RegExp` would throw on it rather than answer, so
 * a rendered match is evidence the answer came from the engine that will run.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

/** An empty answer, which every test starts from and edits. */
function emptySet(over: Partial<api.TriggerSet> = {}): api.TriggerSet {
  return {
    triggers: [],
    project: [],
    project_consent: { state: "unasked" },
    problems: [],
    in_force: 0,
    max_enabled: 50,
    max_stored: 200,
    unreadable: null,
    revision: "absent",
    ...over,
  };
}

/** No match, the shape `triggers_test` returns for a pattern that compiled. */
function noMatches(over: Partial<api.TriggerTest> = {}): api.TriggerTest {
  return { problem: null, matches: [], suppressed: 0, sample_truncated: false, ...over };
}

/** The sentence `TriggerProblem::sentence` writes for a pattern with an unclosed group. */
const UNCLOSED =
  "This trigger did not compile and matches nothing: regex parse error:\n    error:(\n" +
  "          ^\nerror: unclosed group";

beforeEach(() => {
  useWorkspace.setState({ panes: {}, tabs: [], notices: [], workspaceDirOpen: false });
  // Watched rather than assumed: the whole claim of the sample box is that nothing is
  // attached to anything, and a pane opened underneath it would be the way that stops
  // being true. Left calling through on purpose — a call would reach a Tauri bridge that
  // is not here and fail loudly rather than being absorbed by a stub.
  vi.spyOn(api, "ptySpawn");
  vi.spyOn(api, "triggersList").mockResolvedValue(emptySet());
  vi.spyOn(api, "triggersTest").mockResolvedValue(noMatches());
  vi.spyOn(api, "triggersSave").mockImplementation(async (triggers) =>
    emptySet({ triggers, in_force: triggers.filter((t) => t.enabled).length }),
  );
});

afterEach(cleanup);

/** Settings, open on the trigger section. */
async function triggerSection() {
  const view = render(<SettingsSurface />);
  // Two presses: Triggers is filed under Agents since the rail became five pages —
  // what starts without being typed, beside what is allowed to start.
  fireEvent.click(view.getByTestId("settings-nav-triggers"));
  await act(async () => {});
  return view;
}

describe("a saved set that could not be read", () => {
  // #473. Drawn as a set with nothing in it, it would be saved over by the next change.
  it("says_so_and_offers_nothing_to_save", async () => {
    vi.mocked(api.triggersList).mockRejectedValue(new Error("disk I/O error"));
    const view = await triggerSection();

    expect(view.getByTestId("trigger-unavailable").textContent).toContain("disk I/O error");
    expect(view.queryByTestId("trigger-add")).toBeNull();
    expect(view.queryByTestId("trigger-save")).toBeNull();
  });
});

describe("authoring a trigger and trying it out", () => {
  it("shows_what_a_pattern_matches_in_pasted_output_with_no_pane_anywhere", async () => {
    // Colour on the first line, because the engine strips it before matching and the
    // line numbers count the line it was on either way. The second line carries a
    // character above U+007F in front of the match, which is what makes the span a real
    // question: the engine measures it in bytes and JavaScript measures strings in
    // UTF-16 code units.
    const sample =
      "\x1b[1mCompiling\x1b[0m thing v0.1.0\n" +
      "café: error[E0308]: mismatched types\n" +
      "  --> src/lib.rs:9:5\n";
    const pattern = "(?i)error\\[E\\d+\\]";

    vi.mocked(api.triggersTest).mockImplementation(async (askedPattern, askedSample) => {
      if (askedPattern !== pattern || askedSample !== sample) return noMatches();
      return noMatches({
        matches: [
          {
            trigger_id: "under-test",
            trigger_name: "This trigger",
            trigger_index: 0,
            line: 2,
            text: "café: error[E0308]: mismatched types",
            // Bytes, not characters: `café: ` is seven bytes and six code units.
            start: 7,
            end: 19,
            truncated: false,
          },
        ],
      });
    });

    const view = await triggerSection();
    fireEvent.click(view.getByTestId("trigger-add"));

    fireEvent.change(view.getByTestId("trigger-name"), { target: { value: "Rust error" } });
    fireEvent.change(view.getByTestId("trigger-pattern"), { target: { value: pattern } });
    fireEvent.change(view.getByTestId("trigger-sample"), { target: { value: sample } });

    const rows = await view.findAllByTestId("trigger-match");
    expect(rows.length).toBe(1);
    // The line number the engine gave, which is the one a Block numbers — the coloured
    // first line is counted even though nothing was drawn for it.
    expect(rows[0]!.textContent).toContain("2");
    expect(rows[0]!.textContent).toContain("café: error[E0308]: mismatched types");
    // And the span lands where the engine put it rather than six code units in.
    expect(view.getByTestId("trigger-match-span").textContent).toBe("error[E0308]");

    // The engine was asked the question, with the pattern and the sample as typed.
    expect(api.triggersTest).toHaveBeenCalledWith(pattern, sample);
    // Nothing was attached to anything to get that answer.
    expect(api.ptySpawn).not.toHaveBeenCalled();
    expect(Object.keys(useWorkspace.getState().panes)).toEqual([]);
    expect(api.triggersSave).not.toHaveBeenCalled();
  });

  it("never_shows_an_answer_under_a_pattern_it_was_not_an_answer_about", async () => {
    vi.mocked(api.triggersTest).mockImplementation(async (pattern, sample) => {
      if (pattern === "^error:(") return noMatches({ problem: UNCLOSED });
      if (pattern === "^error:" && sample !== "") {
        return noMatches({
          matches: [
            {
              trigger_id: "under-test",
              trigger_name: "This trigger",
              trigger_index: 0,
              line: 1,
              text: "error: no such file",
              start: 0,
              end: 6,
              truncated: false,
            },
          ],
        });
      }
      return noMatches();
    });

    const view = await triggerSection();
    fireEvent.click(view.getByTestId("trigger-add"));
    fireEvent.change(view.getByTestId("trigger-pattern"), { target: { value: "^error:" } });
    fireEvent.change(view.getByTestId("trigger-sample"), {
      target: { value: "error: no such file\n" },
    });
    expect((await view.findAllByTestId("trigger-match")).length).toBe(1);

    fireEvent.change(view.getByTestId("trigger-pattern"), { target: { value: "^error:(" } });

    // Immediately, before the engine has been asked about the new text. A match list
    // left standing under an edited pattern is a claim about a pattern nobody is looking
    // at any more, and it reads as though the edit had been accepted.
    expect(view.queryAllByTestId("trigger-match").length).toBe(0);
    expect((await view.findByTestId("trigger-pattern-problem")).textContent).toBe(UNCLOSED);
  });

  it("tells_a_pattern_that_found_nothing_apart_from_one_that_could_not_be_compiled", async () => {
    const view = await triggerSection();
    fireEvent.click(view.getByTestId("trigger-add"));
    fireEvent.change(view.getByTestId("trigger-pattern"), { target: { value: "^never" } });
    fireEvent.change(view.getByTestId("trigger-sample"), { target: { value: "all fine\n" } });

    const result = await view.findByTestId("trigger-test-result");
    // The distinction the `problem` field exists for: no matches is an answer, not a
    // failure, and somebody editing a sample needs to know which one they have.
    expect(result.textContent).toContain("compiled and matched no line of this sample");
    expect(view.queryByTestId("trigger-pattern-problem")).toBeNull();
  });
});

describe("a pattern the engine will not compile", () => {
  it("shows_the_engine_s_own_message_and_refuses_the_save_by_name", async () => {
    vi.mocked(api.triggersTest).mockImplementation(async (pattern) =>
      pattern === "error:(" ? noMatches({ problem: UNCLOSED }) : noMatches(),
    );

    const view = await triggerSection();
    fireEvent.click(view.getByTestId("trigger-add"));
    fireEvent.change(view.getByTestId("trigger-name"), { target: { value: "Rust error" } });
    fireEvent.change(view.getByTestId("trigger-pattern"), { target: { value: "error:(" } });

    // The engine's words, at the point of typing, not a message of the panel's own —
    // "invalid regular expression" would send someone hunting for a fault the engine
    // has already located.
    const problem = await view.findByTestId("trigger-pattern-problem");
    expect(problem.textContent).toBe(UNCLOSED);

    fireEvent.click(view.getByTestId("trigger-save"));
    const status = await view.findByTestId("trigger-status");

    // Refused, and said out loud. The control was pressed rather than greyed out, and
    // the sentence names the trigger, because a set can hold fifty of them.
    expect(status.textContent).toContain("Nothing was saved.");
    expect(status.textContent).toContain("“Rust error” did not compile and matches nothing");
    expect(status.textContent).toContain("unclosed group");
    expect(api.triggersSave).not.toHaveBeenCalled();
  });

  it("stops_refusing_once_the_pattern_compiles_and_then_saves_the_whole_set", async () => {
    vi.mocked(api.triggersTest).mockImplementation(async (pattern) =>
      pattern === "error:(" ? noMatches({ problem: UNCLOSED }) : noMatches(),
    );

    const view = await triggerSection();
    fireEvent.click(view.getByTestId("trigger-add"));
    fireEvent.change(view.getByTestId("trigger-name"), { target: { value: "Rust error" } });
    fireEvent.change(view.getByTestId("trigger-pattern"), { target: { value: "error:(" } });
    fireEvent.click(view.getByTestId("trigger-save"));
    await view.findByTestId("trigger-status");
    expect(api.triggersSave).not.toHaveBeenCalled();

    fireEvent.change(view.getByTestId("trigger-pattern"), { target: { value: "^error:" } });
    await waitFor(() => expect(view.queryByTestId("trigger-pattern-problem")).toBeNull());

    fireEvent.click(view.getByTestId("trigger-save"));
    await waitFor(() => expect(api.triggersSave).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.triggersSave).mock.calls[0]![0]).toEqual([
      {
        id: expect.any(String),
        name: "Rust error",
        pattern: "^error:",
        enabled: true,
        // What Add starts a trigger with: saying so, and nothing else. A new trigger
        // that matched in total silence would be indistinguishable from a pattern that
        // does not work, which is the state this whole panel exists to make impossible.
        actions: [{ action: "notify" }],
        source: "global",
      },
    ]);

    // And the panel stops claiming an edit is running only when the host says it is.
    await waitFor(() =>
      expect(view.getByTestId("trigger-status").textContent).toContain(
        "1 trigger matching output now",
      ),
    );
    expect(view.queryByTestId("trigger-unsaved")).toBeNull();
  });

  it("says_an_unsaved_change_is_matching_nothing_until_it_is_saved", async () => {
    vi.mocked(api.triggersList).mockResolvedValue(
      emptySet({
        triggers: [
          {
            id: "t-one",
            name: "Rust error",
            pattern: "^error:",
            enabled: true,
            actions: [],
            source: "global",
          },
        ],
        in_force: 1,
      }),
    );

    const view = await triggerSection();
    expect(view.getByTestId("trigger-in-force").textContent).toContain("1 matching output now");
    expect(view.queryByTestId("trigger-unsaved")).toBeNull();

    fireEvent.click(view.getByTestId("trigger-enabled-t-one"));
    // The row is switched off here and still compiled in the host until Save, and the
    // panel must not draw the edit as though it had taken.
    expect(view.getByTestId("trigger-unsaved").textContent).toContain("matching nothing");
    expect(view.getByTestId("trigger-in-force").textContent).toContain("1 matching output now");
  });
});

describe("what each action actually does", () => {
  it("offers_no_control_for_the_action_nothing_performs_and_says_what_it_amounts_to", async () => {
    vi.mocked(api.triggersList).mockResolvedValue(
      emptySet({
        triggers: [
          {
            id: "t-two",
            name: "Noisy",
            pattern: "^warning:",
            enabled: true,
            actions: [{ action: "highlight" }, { action: "notify" }],
            source: "global",
          },
        ],
        in_force: 1,
      }),
    );

    const view = await triggerSection();

    // On the closed row too, which is where a reader spends their time: the summary says
    // what the trigger asks for and marks the half of it that does not happen.
    expect(view.getByTestId("trigger-row-t-two").textContent).toContain(
      "mark the matched line (not performed)",
    );

    fireEvent.click(view.getByTestId("trigger-edit-t-two"));

    // No switch for `highlight`: a tick box beside "mark the matched line" would say
    // Tervin marks a line in a pane, and nothing in this build does.
    expect(view.queryByTestId("trigger-action-highlight")).toBeNull();
    const stated = view.getByTestId("trigger-actions-not-offered").textContent ?? "";
    expect(stated).toContain("performed nowhere in this build");

    // `notify` is a switch, because it decides something. It was in that same list of
    // stated facts while the rail said one line per match whatever the trigger asked
    // for — a control that changes nothing on the user's own triggers, and on a
    // committed `.tervin/triggers.toml` an author's words reaching a reader's screen
    // with nothing anywhere disclosing it.
    const notify = view.getByTestId("trigger-action-notify") as HTMLInputElement;
    expect(notify.checked).toBe(true);
    expect(stated).not.toContain("notice rail");
  });

  it("a_trigger_asking_for_nothing_says_so_rather_than_reading_as_a_default", async () => {
    // An empty action list is a legitimate thing to have — a pattern parked while it is
    // being worked out — and the row has to say what it amounts to. "reports in the
    // notice rail" is what it used to say, which stopped being true the moment the rail
    // started reading the action.
    vi.mocked(api.triggersList).mockResolvedValue(
      emptySet({
        triggers: [
          {
            id: "t-silent",
            name: "Parked",
            pattern: "^warning:",
            enabled: true,
            actions: [],
            source: "global",
          },
        ],
        in_force: 1,
      }),
    );

    const view = await triggerSection();
    expect(view.getByTestId("trigger-row-t-silent").textContent).toContain("matches in silence");
  });

  it("refuses_to_save_an_action_whose_field_was_left_empty", async () => {
    // Ticking the box writes `{ action: "run", command: "" }`, and an empty command line
    // is one line of shell input: it passes the dispatcher's every check and presses
    // Return at the prompt of whichever pane matched. Refused here rather than at that
    // prompt, because the text is on screen and unsaved and nothing is lost by waiting.
    const view = await triggerSection();
    fireEvent.click(view.getByTestId("trigger-add"));
    fireEvent.change(view.getByTestId("trigger-name"), { target: { value: "Rust error" } });
    fireEvent.change(view.getByTestId("trigger-pattern"), { target: { value: "^error:" } });
    fireEvent.click(view.getByTestId("trigger-action-run"));

    fireEvent.click(view.getByTestId("trigger-save"));
    const status = await view.findByTestId("trigger-status");

    expect(status.textContent).toContain("Nothing was saved.");
    expect(status.textContent).toContain("its command line is empty");
    expect(status.textContent).toContain("presses Return");
    expect(api.triggersSave).not.toHaveBeenCalled();

    // And it saves once there is something to run.
    fireEvent.change(view.getByTestId("trigger-run-command"), {
      target: { value: "cargo check" },
    });
    fireEvent.click(view.getByTestId("trigger-save"));
    await waitFor(() => expect(api.triggersSave).toHaveBeenCalledTimes(1));
  });

  it("says_a_capture_has_nothing_to_anchor_to_when_no_open_pane_forms_blocks", async () => {
    useWorkspace.setState({
      panes: {
        "pane-ssh": {
          id: "pane-ssh",
          title: "build-server",
          cwd: "/",
          threadId: null,
          exited: false,
          exitCode: null,
          bell: false,
          noBlocksReason: "This pane is running ssh, which Tervin's hook does not reach.",
        },
      },
    });
    vi.mocked(api.triggersList).mockResolvedValue(
      emptySet({
        triggers: [
          {
            id: "t-cap",
            name: "Rust error",
            pattern: "^error:",
            enabled: true,
            actions: [{ action: "capture" }],
            source: "global",
          },
        ],
        in_force: 1,
      }),
    );

    const view = await triggerSection();

    // Said on the row. Without it the failure is silence: the match is reported, and the
    // note the trigger asked for simply never appears anywhere.
    const anchor = view.getByTestId("trigger-anchor-t-cap").textContent ?? "";
    expect(anchor).toContain("No open pane is forming Blocks");
    expect(anchor).toContain("A match is still reported");
  });

  it("claims_nothing_about_anchoring_when_there_is_no_pane_to_have_observed", async () => {
    vi.mocked(api.triggersList).mockResolvedValue(
      emptySet({
        triggers: [
          {
            id: "t-cap",
            name: "Rust error",
            pattern: "^error:",
            enabled: true,
            actions: [{ action: "capture" }],
            source: "global",
          },
        ],
        in_force: 1,
      }),
    );

    const view = await triggerSection();
    // No panes open is not evidence of anything. The next pane opened may well report
    // command boundaries, and a warning raised from an empty workspace is a guess.
    expect(view.queryByTestId("trigger-anchor-t-cap")).toBeNull();
  });
});

describe("the project's own triggers", () => {
  /** One committed trigger that both runs a command and starts a Thread. */
  function committed(): api.Trigger {
    return {
      id: "project:triggers.toml#1",
      name: "Build failure",
      pattern: "^error\\[E\\d+\\]",
      enabled: true,
      actions: [
        { action: "capture" },
        { action: "run", command: "cargo check --message-format short" },
        { action: "start_thread", prompt: "The build failed. Find out why.", attach_output: true },
      ],
      source: "project",
    };
  }

  it("reads_that_its_running_actions_are_off_until_the_directory_is_approved", async () => {
    vi.mocked(api.triggersList).mockResolvedValue(
      emptySet({ project: [committed()], project_consent: { state: "unasked" }, in_force: 1 }),
    );

    const view = await triggerSection();
    const row = view.getByTestId("trigger-project-row-project:triggers.toml#1");

    // The pattern and the command line in full, for the reason the `.tervin/` panel
    // gives: this is text somebody else committed, and it is what is being decided about.
    expect(row.textContent).toContain("^error\\[E\\d+\\]");
    expect(row.textContent).toContain("cargo check --message-format short");
    expect(row.textContent).toContain("The build failed. Find out why.");

    const held = view.getByTestId("trigger-project-hold-project:triggers.toml#1").textContent ?? "";
    expect(held).toContain("Off until this project's .tervin/ is approved");
    expect(held).toContain("1 command it runs and 1 Thread it starts");
    // And the half that is already happening is not dressed up as waiting: matching runs
    // nothing, so it is not covered by the answer and never was.
    expect(held).toContain("The pattern is matching now, which runs nothing");

    // Read-only. Tervin does not write `.tervin/`, so there is no switch and no Remove.
    expect(view.queryByTestId("trigger-enabled-project:triggers.toml#1")).toBeNull();
    expect(view.queryByTestId("trigger-remove-project:triggers.toml#1")).toBeNull();
  });

  it("holds_nothing_back_from_a_committed_trigger_that_only_reports", async () => {
    vi.mocked(api.triggersList).mockResolvedValue(
      emptySet({
        project: [{ ...committed(), actions: [{ action: "capture" }] }],
        project_consent: { state: "unasked" },
        in_force: 1,
      }),
    );

    const view = await triggerSection();
    // Nothing was stopped for this one, so saying so would be Tervin claiming a gate it
    // never ran. The row is drawn; the sentence is not.
    expect(view.getByTestId("trigger-project-row-project:triggers.toml#1")).toBeTruthy();
    expect(view.queryByTestId("trigger-project-hold-project:triggers.toml#1")).toBeNull();
  });

  it("hands_the_question_to_the_panel_that_can_answer_it", async () => {
    vi.mocked(api.triggersList).mockResolvedValue(
      emptySet({ project: [committed()], project_consent: { state: "unasked" }, in_force: 1 }),
    );

    const view = await triggerSection();
    fireEvent.click(view.getByTestId("trigger-open-project-dir"));

    // The one control that changes the answer is in the `.tervin/` panel, which shows
    // every file being agreed to rather than only the triggers. Settings is a surface
    // since phase 2b, so the panel is an overlay over it and nothing here closes: the
    // assertion that this section is still on screen is the half that changed.
    expect(useWorkspace.getState().workspaceDirOpen).toBe(true);
    expect(view.getByTestId("trigger-open-project-dir")).toBeTruthy();
  });

  /**
   * The one claim that came here from the Tasks surface's trigger column.
   *
   * That column drew the same set this section does, and the claim is that a set which
   * could not be read says so: reported as "no triggers", it would be the interface
   * stating an absence it did not observe.
   *
   * **What this section does that the retired column did not, written down rather than
   * asserted away.** It draws the empty-list sentence *beside* the refusal, because the
   * two are decided separately: the refusal from `unreadable`, the sentence from the
   * length of the draft list. So a reader of an unreadable set is told both things. That
   * is worth fixing and it is not this commit's to fix; recording it here is what stops
   * the migration from quietly losing the difference.
   */
  it("says_which_triggers_could_not_be_read_rather_than_reporting_none", async () => {
    vi.mocked(api.triggersList).mockResolvedValue(
      emptySet({ unreadable: "triggers.toml is not valid TOML at line 4." }),
    );

    const view = await triggerSection();

    expect(view.getByTestId("trigger-unreadable").textContent).toContain(
      "triggers.toml is not valid TOML at line 4.",
    );
  });

  it("says_an_approval_that_no_longer_covers_the_files_apart_from_one_never_given", async () => {
    vi.mocked(api.triggersList).mockResolvedValue(
      emptySet({
        project: [committed()],
        project_consent: { state: "stale", at: "2026-08-12T10:00:00.000Z" },
        in_force: 1,
      }),
    );

    const view = await triggerSection();
    const held = view.getByTestId("trigger-project-hold-project:triggers.toml#1").textContent ?? "";
    // "Approved again" rather than "approved": somebody watching a trigger they enabled
    // stop working is asking a different question from somebody who never answered.
    expect(held).toContain("Off until this project's .tervin/ is approved again");
  });

  it("says_a_trigger_read_from_other_files_is_withheld_and_drops_it_once_it_is_not", async () => {
    // #444: approved, and still not running, until the host has loaded the approved files.
    const at = "2026-08-12T10:00:00.000Z";
    vi.mocked(api.triggersList).mockResolvedValue(
      emptySet({ project: [committed()], project_consent: { state: "other_files", at }, in_force: 1 }),
    );
    const view = await triggerSection();
    const hold = "trigger-project-hold-project:triggers.toml#1";
    expect(view.getByTestId(hold).textContent).toContain(
      "this trigger was read from other files than the approved ones",
    );
    expect(view.container.textContent).toContain("other files than the approved ones");

    vi.mocked(api.triggersList).mockResolvedValue(
      emptySet({ project: [committed()], project_consent: { state: "given", at }, in_force: 1 }),
    );
    await waitFor(() => expect(view.queryByTestId(hold)).toBeNull(), { timeout: 4000 });
  });
});

describe("a save from a list another window has saved over", () => {
  // #494. The host refuses it; what this window changed is laid over what the other stored,
  // and nothing either changed is lost.
  const row = (id: string, enabled = true): api.Trigger => ({
    id,
    name: id,
    pattern: `^${id}`,
    enabled,
    actions: [],
    source: "global",
  });

  it("lays_this_windows_edits_over_the_stored_list_and_saves_both_on_the_next_press", async () => {
    vi.mocked(api.triggersList)
      .mockResolvedValueOnce(emptySet({ triggers: [row("a"), row("b")], revision: "r1" }))
      .mockResolvedValueOnce(
        emptySet({ triggers: [row("a", false), row("b"), row("c")], revision: "r2" }),
      );
    vi.mocked(api.triggersSave).mockRejectedValueOnce({
      code: "triggers_changed",
      message: "Your triggers were saved from another window since this list was read, so nothing was saved.",
    });

    const view = await triggerSection();
    fireEvent.click(view.getByTestId("trigger-enabled-b"));
    fireEvent.click(view.getByTestId("trigger-save"));
    await waitFor(() => expect(api.triggersList).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.triggersSave).mock.calls[0]![1]).toBe("r1");
    await waitFor(() => expect(view.getByTestId("trigger-row-c")).toBeTruthy());
    expect(view.getByTestId("trigger-status").textContent).toContain("nothing was saved");

    fireEvent.click(view.getByTestId("trigger-save"));
    await waitFor(() => expect(api.triggersSave).toHaveBeenCalledTimes(2));
    const [saved, revision] = vi.mocked(api.triggersSave).mock.calls[1]!;
    expect(revision).toBe("r2");
    expect(saved).toEqual([row("a", false), row("b", false), row("c")]);
  });
});
