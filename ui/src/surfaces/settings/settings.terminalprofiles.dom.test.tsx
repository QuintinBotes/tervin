/**
 * @vitest-environment jsdom
 *
 * Making a terminal profile in Settings, and setting one as the default.
 *
 * The claims are about what reaches the host, because the host is what writes
 * `terminals.toml` and what every launch reads: a form that holds the right values and
 * sends the wrong ones would look correct on screen and produce a file that says
 * something else. So the save is spied at the IPC boundary and the argument is
 * inspected field by field.
 *
 * The two honesty claims sit beside it. A profile naming a theme this machine does not
 * have says so rather than appearing to apply it — the pane will look like every other
 * pane, and silence there is a profile that seems to be doing something it is not. And
 * a refusal from the host is shown as written rather than swallowed, because those are
 * sentences about what the user typed.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { SettingsSurface } from "./SettingsSurface";

const WORK: api.TerminalProfile = {
  id: "work",
  name: "Work · zsh",
  program: "/bin/zsh",
  args: ["-l"],
  cwd: "~/work",
  env: { EDITOR: "nvim" },
  theme_id: null,
  font_family: null,
  font_size: null,
};

let save: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.restoreAllMocks();
  save = vi.spyOn(api, "terminalProfilesSave").mockResolvedValue("/config/terminals.toml");
  vi.spyOn(api, "terminalProfileLaunchSpec").mockResolvedValue({
    program: "/bin/zsh",
    args: ["-l"],
    cwd: "/home/dev/work",
    env: [["EDITOR", "nvim"]],
    description: "Work · zsh (/bin/zsh)",
  });
  vi.spyOn(api, "terminalProfiles").mockResolvedValue({
    path: "/config/terminals.toml",
    default_profile: null,
    profiles: [WORK],
  });

  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    customPalettes: [],
    notices: [],
    terminalProfiles: { path: "/config/terminals.toml", default_profile: null, profiles: [WORK] },
    defaultTerminalLaunch: null,
  });
});

afterEach(cleanup);

/** Settings, on the terminal-profiles section. */
function openSection() {
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-terminals"));
  return view;
}

describe("the terminal profiles section", () => {
  it("writes_what_was_typed_including_the_environment_and_the_appearance", async () => {
    const view = openSection();
    fireEvent.click(view.getByTestId("terminal-profile-new"));

    fireEvent.change(view.getByTestId("terminal-profile-name"), {
      target: { value: "Logs" },
    });
    fireEvent.change(view.getByTestId("terminal-profile-program"), {
      target: { value: "/bin/bash" },
    });
    fireEvent.change(view.getByTestId("terminal-profile-args"), {
      target: { value: "-l\n--noprofile" },
    });
    fireEvent.change(view.getByTestId("terminal-profile-cwd"), {
      target: { value: "~/logs" },
    });
    fireEvent.change(view.getByTestId("terminal-profile-env"), {
      target: { value: "PAGER=less -R\nEDITOR=nvim" },
    });
    // The palette picker is the stock `Select` rather than a native one, so the claim is
    // made the way a reader makes it: open the list, press the row. The id under it is
    // unchanged and is what the assertion below still reads.
    fireEvent.click(
      within(view.getByTestId("terminal-profile-theme")).getByRole("combobox"),
    );
    // Base UI commits a row on a click that follows a pointer press on the same row.
    const parchment = await view.findByRole("option", { name: /^Parchment/ });
    fireEvent.pointerDown(parchment);
    fireEvent.click(parchment);
    fireEvent.change(view.getByTestId("terminal-profile-size"), {
      target: { value: "15" },
    });
    fireEvent.click(view.getByTestId("terminal-profile-save"));

    await waitFor(() => expect(save).toHaveBeenCalled());
    const [profiles, defaultProfile] = save.mock.calls[0] as [
      api.TerminalProfile[],
      string | null,
    ];

    // The set is written whole, with the profile that was already there kept: a save
    // that sent only the new one would delete the rest of the file.
    expect(profiles.map((p) => p.id)).toEqual(["work", "logs"]);
    const added = profiles[1]!;
    expect(added.name).toBe("Logs");
    expect(added.program).toBe("/bin/bash");
    // One argument per line, so nothing here had to guess at shell quoting.
    expect(added.args).toEqual(["-l", "--noprofile"]);
    expect(added.cwd).toBe("~/logs");
    // `less -R` has a space in it, and the split is on the *first* `=` for the same
    // reason: a value is whatever follows, verbatim.
    expect(added.env).toEqual({ PAGER: "less -R", EDITOR: "nvim" });
    // `parchment`, which was `paper` until spec 20.4 gave that word to a chrome.
    expect(added.theme_id).toBe("parchment");
    expect(added.font_size).toBe(15);
    // Adding a profile is not choosing one. A save that promoted the last thing edited
    // would change what every new pane opens without being asked.
    expect(defaultProfile).toBeNull();
  });

  it("makes_a_profile_the_default_without_touching_the_profiles_themselves", async () => {
    const view = openSection();
    fireEvent.click(view.getByLabelText("Use Work · zsh for new panes"));

    await waitFor(() => expect(save).toHaveBeenCalled());
    const [profiles, defaultProfile] = save.mock.calls[0] as [
      api.TerminalProfile[],
      string | null,
    ];
    expect(defaultProfile).toBe("work");
    expect(profiles).toEqual([WORK]);
  });

  it("offers_a_way_back_to_no_default_at_all", async () => {
    // Otherwise setting a default is a one-way door: there would be no control that
    // returns new panes to the plain login shell.
    useWorkspace.setState({
      terminalProfiles: {
        path: "/config/terminals.toml",
        default_profile: "work",
        profiles: [WORK],
      },
    });
    const view = openSection();
    fireEvent.click(view.getByTestId("terminal-default-none"));

    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0]![1]).toBeNull();
  });

  it("says_when_a_profile_names_a_theme_this_machine_does_not_have", () => {
    useWorkspace.setState({
      terminalProfiles: {
        path: "/config/terminals.toml",
        default_profile: null,
        profiles: [{ ...WORK, theme_id: "solarised-from-a-colleague" }],
      },
    });
    const view = openSection();
    const row = view.getByTestId("terminal-profile-work");
    expect(row.textContent).toContain("solarised-from-a-colleague");
    expect(row.textContent).toContain("use the workspace palette");
  });

  it("shows_the_hosts_refusal_as_written_rather_than_swallowing_it", async () => {
    // The host is the authority on what a profile may be — its own rules, checked
    // against a hand-edited file too. A form that quietly discarded the refusal would
    // leave a Save that appears to work and a file that never changed.
    save.mockRejectedValue({
      code: "invalid",
      message:
        "Arguments need a program to pass them to. Tervin starts your login shell with its own arguments.",
    });
    const view = openSection();
    fireEvent.click(view.getByTestId("terminal-profile-new"));
    fireEvent.change(view.getByTestId("terminal-profile-name"), {
      target: { value: "Broken" },
    });
    fireEvent.click(view.getByTestId("terminal-profile-save"));

    await waitFor(() =>
      expect(useWorkspace.getState().notices.join(" ")).toContain(
        "Arguments need a program to pass them to",
      ),
    );
    // And the form stays open on what was typed, so the refusal is something the user
    // can act on rather than a message about work that has already been lost.
    expect(view.getByTestId("terminal-profile-name")).toBeTruthy();
  });

  it("refuses_a_line_that_is_not_a_variable_before_the_host_is_asked", () => {
    // The one rule the form itself can see. Sending it would produce a variable with
    // an empty name, which the host refuses in less specific words.
    const view = openSection();
    fireEvent.click(view.getByTestId("terminal-profile-new"));
    fireEvent.change(view.getByTestId("terminal-profile-name"), {
      target: { value: "Logs" },
    });
    fireEvent.change(view.getByTestId("terminal-profile-env"), {
      target: { value: "EDITOR nvim" },
    });
    fireEvent.click(view.getByTestId("terminal-profile-save"));

    expect(view.getByTestId("terminal-profile-problem").textContent).toContain(
      "NAME=value",
    );
    expect(save).not.toHaveBeenCalled();
  });

  it("refuses_a_new_profile_whose_id_would_overwrite_one_that_exists", () => {
    // The id is derived from the name and shown nowhere, so a collision is invisible
    // until the damage is done. `Work · zsh` is stored under `work`, and a new profile
    // named "Work" derives the same id: the add path took the *replace* branch, and that
    // profile's program, directory and environment went with no warning and no change in
    // the row count. The host refuses two profiles with one id — but the list it is
    // handed holds only one of them, so the refusal has to happen here or not at all.
    const view = openSection();
    fireEvent.click(view.getByTestId("terminal-profile-new"));
    fireEvent.change(view.getByTestId("terminal-profile-name"), {
      target: { value: "Work" },
    });
    fireEvent.change(view.getByTestId("terminal-profile-program"), {
      target: { value: "/bin/bash" },
    });
    fireEvent.click(view.getByTestId("terminal-profile-save"));

    // Named by the profile that holds the id, because "that name is taken" is not
    // obviously true of two names that look nothing alike on screen.
    const problem = view.getByTestId("terminal-profile-problem").textContent ?? "";
    expect(problem).toContain("Work · zsh");
    expect(problem).toContain("`work`");
    // Nothing was sent. The stored profile still runs zsh out of ~/work.
    expect(save).not.toHaveBeenCalled();
    expect(useWorkspace.getState().terminalProfiles?.profiles).toEqual([WORK]);
  });

  it("names_the_file_it_writes_rather_than_a_path_it_composed", () => {
    // The config directory differs by platform. Sending a user to the wrong path is
    // worse than sending them nowhere.
    const view = openSection();
    expect(view.container.textContent).toContain("/config/terminals.toml");
  });
});
