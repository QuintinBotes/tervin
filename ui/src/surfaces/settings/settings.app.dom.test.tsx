/**
 * @vitest-environment jsdom
 *
 * The editor, login and Dock rows (#985). Each draws the host's answer, so what is held here is
 * that a refusal, an absence and "could not be checked" are three different things on screen.
 * Whether macOS registers a login item or hides an icon needs a person and the built app.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { AppRows } from "./app";

const row = (id: string, over: Partial<api.EditorRow> = {}): api.EditorRow => ({ id, name: id, path: null, unproven: null, ...over });
const editors = (over: Partial<api.Editors> = {}): api.Editors => ({
  choice: "tervin",
  command: "",
  editors: [row("Zed", { path: "/usr/local/bin/zed" }), row("Helix"), row("Emacs", { unproven: "The login shell did not answer." })],
  ...over,
});

const icons = (choice: api.AppIconName): api.AppIcon => ({
  choice,
  pictures: (["standard", "light", "grey", "mono"] as const).map((name) => [name, `data:image/png;base64,${name}`]),
});

beforeEach(() => {
  vi.spyOn(api, "editorsList").mockResolvedValue(editors());
  vi.spyOn(api, "webLinkRules").mockResolvedValue([]);
  vi.spyOn(api, "loginItem").mockResolvedValue({ on: false, said: null, available: true });
  vi.spyOn(api, "dockIcon").mockResolvedValue({ hidden: false, wanted: false, refused: null });
  vi.spyOn(api, "appIcon").mockResolvedValue(icons("standard"));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the app's own rows in Settings", () => {
  it("not_found_is_said_only_of_what_was_looked_for", async () => {
    const view = render(<AppRows />);
    const missing = await view.findByTestId("settings-editor-missing");
    expect(missing.textContent).toContain("Helix");
    expect(missing.textContent).not.toContain("Emacs");
    const unproven = view.getByTestId("settings-editor-unproven");
    expect(unproven.textContent).toContain("Emacs");
    expect(unproven.textContent).toContain("did not answer");
  });

  it("an_own_command_is_stored_as_typed_and_a_refusal_is_drawn", async () => {
    vi.mocked(api.editorsList).mockResolvedValue(editors({ choice: "own", command: "code --goto {file}:{line}" }));
    const choose = vi.spyOn(api, "editorChoose").mockRejectedValue({ code: "bad", message: "A shell is refused." });
    const view = render(<AppRows />);
    const field = await view.findByTestId("settings-editor-command");
    expect((field as HTMLInputElement).value).toBe("code --goto {file}:{line}");
    fireEvent.change(field, { target: { value: "sh -c {file}" } });
    fireEvent.click(view.getByTestId("settings-editor-save"));
    expect(choose).toHaveBeenCalledWith("own", "sh -c {file}");
    expect((await view.findByRole("alert")).textContent).toContain("A shell is refused.");
    // Still what was typed, to be put right.
    expect((field as HTMLInputElement).value).toBe("sh -c {file}");
  });

  it("a_stored_command_is_read_back_from_the_host", async () => {
    vi.mocked(api.editorsList).mockResolvedValue(editors({ choice: "own", command: "old {file}" }));
    vi.spyOn(api, "editorChoose").mockResolvedValue(undefined);
    const view = render(<AppRows />);
    const field = (await view.findByTestId("settings-editor-command")) as HTMLInputElement;
    fireEvent.change(field, { target: { value: "new {file}" } });
    vi.mocked(api.editorsList).mockResolvedValue(editors({ choice: "own", command: "new {file}" }));
    fireEvent.click(view.getByTestId("settings-editor-save"));
    await waitFor(() => expect(api.editorsList).toHaveBeenCalledTimes(2));
    expect(field.value).toBe("new {file}");
    expect(view.queryByRole("alert")).toBeNull();
  });

  it("a_site_opens_in_the_app_a_person_picked_and_one_that_is_gone_is_said", async () => {
    const rule = { site: "github.com", name: "Firefox", app: "/Applications/Firefox.app", found: false };
    vi.mocked(api.webLinkRules).mockResolvedValue([rule]);
    const choose = vi.spyOn(api, "webLinkRuleChoose");
    const remove = vi.spyOn(api, "webLinkRuleRemove").mockResolvedValue([]);
    const view = render(<AppRows />);
    expect((await view.findByTestId("settings-web-rule")).textContent).toContain("Firefox is not at /Applications/Firefox.app");

    const site = view.getByTestId("settings-web-site") as HTMLInputElement;
    fireEvent.change(site, { target: { value: "github.com" } });
    choose.mockRejectedValueOnce({ code: "web_link_rule", message: "That is not an application." });
    fireEvent.click(view.getByTestId("settings-web-add"));
    await view.findByText("That is not an application.");

    choose.mockResolvedValueOnce(null);
    fireEvent.click(view.getByTestId("settings-web-add"));
    await waitFor(() => expect(view.queryByText("That is not an application.")).toBeNull());
    expect(site.value).toBe("github.com");
    expect(view.queryAllByTestId("settings-web-rule")).toHaveLength(1);

    choose.mockResolvedValueOnce([{ ...rule, found: true }]);
    fireEvent.click(view.getByTestId("settings-web-add"));
    await view.findByText("Opens in Firefox.");
    expect(choose).toHaveBeenLastCalledWith("github.com");
    expect(site.value).toBe("");

    fireEvent.click(view.getByRole("button", { name: "Remove the rule for github.com" }));
    expect(remove).toHaveBeenCalledExactlyOnceWith("github.com");
  });

  it("the_login_switch_shows_what_macos_answered_and_not_what_was_pressed", async () => {
    const view = render(<AppRows />);
    const login = await view.findByTestId("settings-login-switch");
    expect(api.loginItem).toHaveBeenCalledExactlyOnceWith();
    vi.mocked(api.loginItem).mockResolvedValue({ on: false, said: "macOS refused: not permitted.", available: true });
    fireEvent.click(login);
    expect(api.loginItem).toHaveBeenLastCalledWith(true);
    expect((await view.findByTestId("settings-login-said")).textContent).toContain("macOS refused");
    expect(login.getAttribute("aria-checked")).toBe("false");
  });

  it("no_switch_is_drawn_where_macos_cannot_be_asked", async () => {
    vi.mocked(api.loginItem).mockResolvedValue({ on: false, said: "This is not the built Tervin.app.", available: false });
    const view = render(<AppRows />);
    expect((await view.findByTestId("settings-login-said")).textContent).toContain("not the built");
    expect(view.queryByTestId("settings-login-switch")).toBeNull();
  });

  it("an_icon_is_shown_as_a_picture_and_the_one_marked_is_the_one_the_host_answered", async () => {
    const view = render(<AppRows />);
    const grey = await view.findByTestId("settings-icon-grey");
    expect(grey.querySelector("img")?.getAttribute("src")).toContain("grey");
    expect(view.getByTestId("settings-icon-standard").getAttribute("aria-pressed")).toBe("true");
    expect(view.getByTestId("settings-icon").textContent).toContain("Finder");
    vi.mocked(api.appIcon).mockRejectedValueOnce({ code: "app_icon", message: "Not stored." });
    fireEvent.click(grey);
    expect(api.appIcon).toHaveBeenLastCalledWith("grey");
    expect((await view.findByRole("alert")).textContent).toContain("Not stored.");
    expect(grey.getAttribute("aria-pressed")).toBe("false");
    vi.mocked(api.appIcon).mockResolvedValue(icons("grey"));
    fireEvent.click(grey);
    await waitFor(() => expect(grey.getAttribute("aria-pressed")).toBe("true"));
  });

  it("a_saved_settings_toml_moves_the_chosen_icon_under_the_open_page", async () => {
    let reloaded!: () => void;
    vi.spyOn(api, "on").mockImplementation(async (_event, heard) => {
      reloaded = heard as () => void;
      return () => {};
    });
    const view = render(<AppRows />);
    const grey = await view.findByTestId("settings-icon-grey");
    vi.mocked(api.appIcon).mockResolvedValue(icons("grey"));
    reloaded();
    await waitFor(() => expect(grey.getAttribute("aria-pressed")).toBe("true"));
  });

  it("the_dock_icon_cannot_be_hidden_without_a_way_back_and_can_always_be_shown", async () => {
    vi.mocked(api.dockIcon).mockResolvedValue({ hidden: false, wanted: false, refused: "The menu bar item is not there." });
    const view = render(<AppRows />);
    expect((await view.findByTestId("settings-dock-refused")).textContent).toContain("menu bar item is not there");
    expect(view.queryByTestId("settings-dock-switch")).toBeNull();
    cleanup();
    vi.mocked(api.dockIcon).mockResolvedValue({ hidden: true, wanted: true, refused: "The menu bar item is not there." });
    const stored = render(<AppRows />);
    fireEvent.click(await stored.findByTestId("settings-dock-switch"));
    expect(api.dockIcon).toHaveBeenLastCalledWith(false);
  });

  it("a_stored_hide_that_did_not_happen_is_told_from_a_hidden_icon_and_can_be_taken_back", async () => {
    vi.mocked(api.dockIcon).mockResolvedValue({ hidden: false, wanted: true, refused: "The menu bar item is not there." });
    const view = render(<AppRows />);
    expect((await view.findByTestId("settings-dock-stored")).textContent).toContain("next start");
    vi.mocked(api.dockIcon).mockResolvedValue({ hidden: false, wanted: false, refused: null });
    fireEvent.click(view.getByTestId("settings-dock-keep"));
    expect(api.dockIcon).toHaveBeenLastCalledWith(false);
    await waitFor(() => expect(view.queryByTestId("settings-dock-stored")).toBeNull());
  });

  it("coming_back_to_the_window_reads_again_what_macos_may_have_changed", async () => {
    const view = render(<AppRows />);
    const login = await view.findByTestId("settings-login-switch");
    // A change still out is not overtaken by the read.
    let answer!: (item: api.LoginItem) => void;
    vi.mocked(api.loginItem).mockReturnValueOnce(new Promise((r) => (answer = r)));
    fireEvent.click(login);
    const asked = vi.mocked(api.loginItem).mock.calls.length;
    fireEvent.focus(window);
    expect(api.loginItem).toHaveBeenCalledTimes(asked);
    answer({ on: false, said: "Waiting for approval in System Settings.", available: true });
    await view.findByTestId("settings-login-said");

    vi.mocked(api.loginItem).mockResolvedValue({ on: true, said: null, available: true });
    fireEvent.focus(window);
    await waitFor(() => expect(login.getAttribute("aria-checked")).toBe("true"));
  });
});
