/**
 * @vitest-environment jsdom
 *
 * The one setting in Tervin that lets it run the user's programs, and the one row that
 * admits it cannot complete at all.
 *
 * Completion normally asks the user's own shell, and asking costs nothing but time.
 * `--help` parsing is the exception: turning it on means Tervin executes a binary out
 * of `PATH` to find out what its flags are. That was rejected as a default for exactly
 * that reason, so what is asserted here is the refusal — a fresh profile reads off,
 * nothing is written until the user writes it, and the copy beside the switch states
 * the cost rather than describing the feature.
 *
 * The second half is 03.6: a shell there is no driver for is stated on a surface rather
 * than only inside the menu, so a nushell user who never presses ⌘E is still told — and
 * stated *once*, which on this side of the IPC boundary means a dismissal has to survive
 * the next reread of the environment, something this section's own buttons perform.
 *
 * **The row itself is no longer in this section.** Spec 21.8 moved it into the Bridge
 * tab, where a capability shortfall belongs, and moved it rather than copying it —
 * `settings.bridge.dom.test.tsx` renders both sections and counts the sentence. What
 * stays here is the half that is about *this* section: pressing one of its buttons
 * rereads the environment, and a notice the user dismissed must not come back with it.
 *
 * The settings database is the only thing stubbed, the same two spies
 * `settings.keybindings.dom.test.tsx` uses: `settingsGet` answers from a map that starts
 * empty, which is what a fresh profile is, and `settingsSet` records what was written so
 * the payload can be read rather than inferred from the switch.
 */

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

/** The environment as `commands::environment` reports it, with the shells left out. */
function environment(completion: api.UndrivableShell | null): api.ShellEnvironment {
  return {
    shell: "/usr/local/bin/nu",
    integration: [],
    aliases: {
      aliases: {},
      functions: [],
      global_aliases: {},
      shell: "/usr/local/bin/nu",
      notes: [],
      enumerated: true,
    },
    project_root: "/Users/dev/Projects/tervin",
    project_key: "/Users/dev/Projects/tervin",
    home: "/Users/dev",
    notices: [],
    completion,
    supervisor: { kind: "window", socket: null, reason: "No daemon was asked for.", lost: null },
    version: "0.1.0",
  };
}

/** Settings written, by key, most recent last. */
let saved: [string, string][];
/** What the settings database answers with. Empty is a fresh profile. */
let stored: Record<string, string>;

beforeEach(() => {
  saved = [];
  stored = {};
  // An environment left behind by one test would decide what the next one draws, and
  // the row under test here is the one that renders only when there is a shortfall.
  // The notice lists go with it: a dismissal that escaped would suppress the very line
  // the test after it is waiting for, and it would do it without drawing anything.
  useWorkspace.setState({ environment: undefined, notices: [], dismissedNotices: [] });
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
    stored[key] = value;
  });
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => stored[key] ?? null);
});

afterEach(cleanup);

/** Open Settings on the shell section, where completion's own row lives. */
async function shellSection() {
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-shell"));
  // The section reads the stored setting on mount; without flushing that, every
  // assertion below would be made against the value before the database answered.
  await act(async () => {});
  return view;
}

/**
 * The switch itself, found by the name a user reads.
 *
 * Glow's `Toggle` is a `role="switch"` button carrying that name as its accessible one,
 * and the row draws the same words beside it: one control, one name, and `aria-checked`
 * is where the position is written. `checked` on a replaced element is what this used to
 * read, and the two say the same thing about the same switch.
 */
function toggle(view: ReturnType<typeof render>): { checked: boolean; el: HTMLElement } {
  const el = view.getByRole("switch", {
    name: "Run the command with --help when the shell offers nothing",
  });
  return { checked: el.getAttribute("aria-checked") === "true", el };
}

describe("--help parsing in Settings", () => {
  it("reads_off_on_a_fresh_profile_and_writes_nothing_by_itself", async () => {
    // Rendered without flushing first, on purpose: the switch has to read off *before*
    // the database has answered as well as after. That is also the state a profile
    // whose settings cannot be read at all is left in, and it is the one where showing
    // "on" would tell a user their programs are being run when nothing runs them.
    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-nav-shell"));
    expect(toggle(view).checked).toBe(false);

    await act(async () => {});

    expect(toggle(view).checked).toBe(false);
    // Nothing at all is written on the way in. A default row would make "off" and
    // "never asked" the same database state, and this is the setting where the
    // difference is worth keeping: one of them can still be offered, once.
    expect(saved).toEqual([]);
  });

  it("states_what_turning_it_on_costs_rather_than_what_it_does", async () => {
    const view = await shellSection();
    const copy = view.container.textContent ?? "";

    // The sentence a user has to be able to read before answering. Not "completes flags
    // for more commands" — the cost, in the words that name the action.
    //
    // The hint had a third sentence, "Tervin does not do that unless you turn it on",
    // which restated the second one in the other direction. It is gone and the cost is
    // not: what this asserts is that the row still says a program gets run, which is the
    // behaviour the test is named for.
    expect(copy).toContain(
      "Parse --help for commands your shell has no completions for. Off by default, " +
        "because it runs the program to read its flags.",
    );
    // And the bounds, so "runs the program" is not left to the imagination: what is
    // run, when, and what is refused outright.
    expect(copy).toContain("only when your shell had nothing to offer");
    expect(copy).toContain("never for a path like ./configure");
  });

  it("stores_the_users_answer_under_the_key_the_backend_reads", async () => {
    const view = await shellSection();

    fireEvent.click(toggle(view).el);
    await waitFor(() => expect(saved).toEqual([["completion.help_parsing", "true"]]));
    // The key is spelled once on each side of the IPC boundary and there is no shared
    // source for it; `commands.rs` holds the other half, asserted by
    // `the_help_parsing_setting_is_off_until_it_is_stored`.
    expect(api.HELP_PARSING_KEY).toBe("completion.help_parsing");

    fireEvent.click(toggle(view).el);
    await waitFor(() =>
      expect(saved.at(-1)).toEqual(["completion.help_parsing", "false"]),
    );
    expect(toggle(view).checked).toBe(false);
  });

  it("shows_on_only_when_the_stored_setting_says_so", async () => {
    // A returning profile that turned it on. The switch is the state of the database,
    // not of this session.
    stored[api.HELP_PARSING_KEY] = "true";
    expect(toggle(await shellSection()).checked).toBe(true);
    cleanup();

    // And a profile that turned it back off, which is a stored value rather than an
    // absent one. The backend accepts exactly one spelling for on — anything else runs
    // nothing — so a switch that read "there is a row here" as "on" would be showing a
    // permission the thing that acts on it does not have.
    for (const answered of ["false", "off", "0", ""]) {
      stored[api.HELP_PARSING_KEY] = answered;
      expect(toggle(await shellSection()).checked).toBe(false);
      cleanup();
    }
  });

  it("states_a_shell_it_cannot_drive_by_name_and_by_reason", async () => {
    // 03.6, on the surface that exists — which since 21.8 is the Bridge tab. The backend
    // sends the two halves apart because they are drawn apart, the shell in the leading
    // column and the reason beside it, so both are asserted; and the reason is asserted
    // to be the sentence the Rust side wrote rather than one a component composed.
    const reason =
      "Tervin has no completion driver for this shell — it drives zsh, bash and fish. " +
      "Path and command history still complete.";
    useWorkspace.setState({ environment: environment({ shell: "nushell", reason }) });

    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-nav-bridge"));
    await act(async () => {});
    const row = view.getByTestId("completion-support");

    expect(row.textContent).toContain("nushell");
    expect(row.textContent).toContain(reason);
    // Not a dead end: whatever the reason says, it has to end somewhere other than "no".
    expect(reason.length).toBeGreaterThan(0);
    expect(row.textContent).toContain("still complete");
    // And nothing to press. There is no action a user can take about a shell Tervin has
    // no driver for, and a disabled control would be the silent dead end DESIGN.md
    // rejects — the row is the whole statement.
    expect(row.querySelector("button")).toBeNull();
  });

  it("does_not_hand_back_a_notice_the_user_dismissed_when_the_environment_is_reread", async () => {
    // The half of "said once" that lives on this side of the IPC boundary. Every other
    // backend notice describes something that went wrong once, so nobody noticed that
    // `refreshEnvironment` re-takes whatever the backend still holds; the completion
    // degradation is the first that is *permanently* true, and this whole section is
    // full of buttons that reread the environment.
    //
    // So the path is driven rather than described: dismiss, then press Remove on a
    // shell-integration row. A rail that showed the sentence again here would show it
    // again on every install, every alias reload and every project opened, for the rest
    // of the session — which is the toast-per-keystroke 03.6 rules out, arriving
    // through the other door.
    const notice =
      "Completion: nushell — Tervin has no completion driver for this shell — it " +
      "drives zsh, bash and fish. Path and command history still complete.";
    const reported: api.ShellEnvironment = {
      ...environment({
        shell: "nushell",
        reason:
          "Tervin has no completion driver for this shell — it drives zsh, bash and " +
          "fish. Path and command history still complete.",
      }),
      integration: [
        {
          shell: "zsh",
          script_written: true,
          script_path: "/Users/dev/Library/Application Support/tervin/shell/tervin.zsh",
          installed: true,
          rc_path: "/Users/dev/.zshrc",
          proposed_line: "source ~/.config/tervin/shell/tervin.zsh",
          mechanism: "source_line",
        },
      ],
      notices: [notice],
    };
    // The backend keeps saying it, because it is still true. That is the record
    // `AppState::startup_notices` is, and it is not what decides whether the rail
    // draws the line.
    vi.spyOn(api, "environment").mockResolvedValue(reported);
    // True: the line was there and was taken out. What happens next is the reread.
    vi.spyOn(api, "shellIntegrationUninstall").mockResolvedValue(true);
    useWorkspace.setState({ environment: reported, notices: [notice] });

    act(() => useWorkspace.getState().dismissNotice(0));
    expect(useWorkspace.getState().notices).toEqual([]);

    // Read for the choices of what New tab opens; here there is no host to answer.
    useWorkspace.setState({ layouts: { configurations: [], unreadable: [] } });
    const view = await shellSection();
    fireEvent.click(view.getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(api.environment).toHaveBeenCalled());
    expect(useWorkspace.getState().notices).toEqual([]);
  });

  it("says_nothing_about_completion_in_this_section_wherever_the_row_lives", async () => {
    // Two claims in one, and the second is what makes this worth keeping here after the
    // row moved. A shell with a driver produces no statement anywhere — "supported"
    // because zsh is on the path would be a capability claimed from configuration — and
    // Shell integration says nothing about completion even for a shell that has no
    // driver, because the row moved rather than being copied.
    useWorkspace.setState({ environment: environment(null) });
    expect((await shellSection()).container.textContent).not.toContain("completion driver");
    cleanup();

    useWorkspace.setState({
      environment: environment({
        shell: "nushell",
        reason: "Tervin has no completion driver for this shell.",
      }),
    });
    const view = await shellSection();
    expect(view.queryByTestId("completion-support")).toBeNull();
    expect(view.container.textContent).not.toContain("completion driver");
  });

  it("goes_back_to_off_when_the_write_fails", async () => {
    // The backend reads the stored value on every completion, so a switch left showing
    // "on" after the write failed would be describing a permission nothing granted —
    // and the user would be told programs are being run when none are.
    vi.spyOn(api, "settingsSet").mockRejectedValue({
      code: "db_error",
      message: "database is locked",
    });
    const view = await shellSection();

    fireEvent.click(toggle(view).el);

    await waitFor(() => expect(toggle(view).checked).toBe(false));
    expect(useWorkspace.getState().notices.at(-1)).toContain("database is locked");
  });
});
