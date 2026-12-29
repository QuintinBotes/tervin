/**
 * @vitest-environment jsdom
 *
 * Extensions in Settings, Advanced (#952). The host is stubbed at the IPC boundary; the section,
 * the store and the palette registry are the shipped ones.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import exported from "../../design/exported-palette.fixture.json";
import { DEFAULT_PALETTE_ID, findPalette, registerCustomPalettes, resolvePalette } from "../../design/themes";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { STRINGS } from "../../lib/strings";
import { AppearanceSection } from "./appearance";
import { ExtensionsSection } from "./extensions";

const picked = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: picked, save: vi.fn() }));

const ID = "example-dev.dusk";
const PALETTE_ID = `extension:${ID}/${exported.id}`;
const FILES: api.ExtensionFile[] = [
  { path: "LICENSE", bytes: 3, sha256: "3".repeat(64), adds: "nothing", name: null, commands: [], executable: false },
  {
    path: "commands.toml",
    bytes: 90, sha256: "9".repeat(64),
    adds: "commands",
    name: null,
    commands: [{ name: "Logs", command: "tail -f {{file}}\u200b" }],
    executable: false,
  },
  { path: "extension.toml", bytes: 70, sha256: "7".repeat(64), adds: "manifest", name: null, commands: [], executable: false },
  { path: "palettes/dusk.json", bytes: 700, sha256: "7".repeat(64), adds: "palette", name: exported.name, commands: [], executable: false },
  {
    path: "workflows/tag.yaml",
    bytes: 40, sha256: "4".repeat(64),
    adds: "workflow",
    name: "Tag",
    commands: [{ name: null, command: "git tag {{version}}" }],
    executable: false,
  },
];

const row = (over: Partial<api.ExtensionRow> = {}): api.ExtensionRow => ({
  id: ID,
  folder: `/data/extensions/${ID}`,
  version: "1.0.0",
  ours: true,
  problem: null,
  off: false,
  program: null,
  files: FILES,
  palettes: [exported],
  origin: null,
  revoked: [],
  previous: null,
  ...over,
});

const sheet = (over: Partial<api.ExtensionSheet> = {}): api.ExtensionSheet => ({
  folder: "/picked/dusk",
  origin: null,
  id: ID,
  version: "1.0.0",
  program: null,
  files: FILES,
  digest: "d".repeat(64),
  listed: null,
  replaces: null,
  off: false,
  update: null,
  ...over,
});

async function show(rows: api.ExtensionRow[]) {
  vi.spyOn(api, "extensionList").mockResolvedValue(rows);
  await act(async () => {
    render(<ExtensionsSection />);
  });
}

const press = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

const UNCONFINED = "It reads your cluster's settings\u200b";
const confinement = (over: Partial<api.ExtensionConfinement> = {}): api.ExtensionConfinement => ({
  network: null,
  unconfined: null,
  checked: false,
  failed: null,
  ...over,
});
const PROGRAM: api.ExtensionProgram = {
  command: "bin/status --watch",
  confinement: confinement({ unconfined: UNCONFINED }),
  asks: [
    { ask: "show status", means: "Show one line of text.", reason: "Shows the cluster\u200b" },
    { ask: "read pane.cwd", means: "Read the folder of every pane.", reason: "It follows the folder" },
  ],
};
const program = (over: Partial<api.ExtensionProgramRow> = {}): api.ExtensionProgramRow => ({
  id: ID,
  command: `/data/extensions/${ID}/bin/status --watch`,
  digest: "e".repeat(64),
  running: false,
  note: "Not started.",
  unmet: [],
  confinement: PROGRAM.confinement,
  asks: PROGRAM.asks,
  withdrawn: [],
  shown: null,
  ...over,
});

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "catalogueList").mockResolvedValue([]);
  useWorkspace.getState().setExtensions([]);
});
afterEach(cleanup);

describe("Extensions in Settings", () => {
  it("lists_every_file_before_anything_is_installed_and_sends_back_the_digest_it_listed", async () => {
    await show([]);
    expect(document.body.textContent).toContain("No extensions are installed.");
    picked.mockResolvedValue("/picked/dusk");
    const inspect = vi.spyOn(api, "extensionInspect").mockResolvedValue(sheet());
    const install = vi.spyOn(api, "extensionInstall").mockResolvedValue([row()]);

    await press("Install from a folder");
    expect(inspect).toHaveBeenCalledWith("/picked/dusk");
    expect(install, "a pick installed something").not.toHaveBeenCalled();
    const files = screen.getAllByTestId("extension-file").map((f) => f.textContent ?? "");
    expect(files).toHaveLength(FILES.length);
    for (const [i, file] of FILES.entries()) expect(files[i]).toContain(file.path);
    expect(files[0]).toContain("Adds nothing");
    // The whole line, with the character that would hide in it named.
    expect(files[1]).toContain("tail -f {{file}}U+200B");
    expect(files[4]).toContain("git tag {{version}}");
    for (const [i, file] of FILES.entries()) expect(files[i]).toContain(`SHA-256 ${file.sha256}`);
    const said = screen.getByTestId("extension-sheet").textContent;
    expect(said).toContain("d".repeat(64));
    expect(said).toContain("Data only");
    expect(said).toContain("What it adds1 palette, 1 workflow, 1 saved command.");

    await press("Install");
    expect(install).toHaveBeenCalledWith(sheet());
    expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("Data only");
    expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("1 palette, 1 workflow, 1 saved command.");
  });

  it("a_git_address_connects_on_the_press_alone_and_the_sheet_and_the_row_say_the_whole_commit", async () => {
    const origin = { address: "https://code.example.com/dusk.git", commit: "ab".repeat(20), revision: "main", repository: null };
    const fetch = vi.spyOn(api, "extensionFetch").mockResolvedValue(sheet({ folder: "", origin }));
    await show([]);
    fireEvent.change(screen.getByLabelText("Git address"), { target: { value: origin.address } });
    fireEvent.change(screen.getByLabelText("Commit, branch or tag"), { target: { value: "main" } });
    expect(fetch, "opening or typing connected").not.toHaveBeenCalled();
    await press("Install from a Git address");
    expect(fetch).toHaveBeenCalledExactlyOnceWith(origin.address, "main");
    expect(screen.getByTestId("extension-origin").textContent).toBe(`From ${origin.address} at commit ${origin.commit}.`);
    expect(screen.getAllByTestId("extension-file")).toHaveLength(FILES.length);

    // The commit goes back with the digest, not the branch that was typed.
    const invoke = vi.fn().mockResolvedValue([row({ origin: { ...origin, at: "2020-01-02T10:00:00Z" } })]);
    vi.stubGlobal("__TAURI_INTERNALS__", { invoke });
    await press("Install");
    // A folder's sheet takes the folder's route.
    await api.extensionInstall(sheet());
    vi.unstubAllGlobals();
    expect(invoke.mock.calls.at(-1)?.slice(0, 2)).toEqual([
      "extension_install",
      { folder: "/picked/dusk", digest: "d".repeat(64), replaces: null },
    ]);
    expect(invoke.mock.calls.map(([command, args]) => [command, args])).toContainEqual([
      "extension_install_fetched",
      { origin, digest: "d".repeat(64), replaces: null },
    ]);
    const said = screen.getByTestId(`extension-${ID}`).textContent;
    expect(said).toContain(`Installed from ${origin.address} at commit ${origin.commit},`);
    expect(said).toMatch(/2020 \d\d:\d\d\./);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("one_with_no_record_of_its_source_says_so_and_a_refused_address_is_said", async () => {
    await show([row()]);
    expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("Tervin has no record of where these files are from.");
    vi.spyOn(api, "extensionFetch").mockRejectedValueOnce({ code: "extension_fetch", message: "vendor is a submodule." });
    await press("Install from a Git address");
    expect(screen.getByRole("status").textContent).toBe("vendor is a submodule.");
    expect(screen.queryByTestId("extension-sheet")).toBeNull();
  });

  it("cancelling_the_list_installs_nothing_and_a_refusal_is_said", async () => {
    await show([]);
    picked.mockResolvedValue("/picked/dusk");
    const install = vi.spyOn(api, "extensionInstall").mockResolvedValue([]);
    vi.spyOn(api, "extensionInspect").mockResolvedValueOnce(sheet());
    await press("Install from a folder");
    await press("Cancel");
    expect(screen.queryByTestId("extension-sheet")).toBeNull();
    expect(install).not.toHaveBeenCalled();

    vi.spyOn(api, "extensionInspect").mockRejectedValueOnce({ code: "extension_unusable", message: "link.md is a link." });
    await press("Install from a folder");
    expect(screen.getByRole("status").textContent).toContain("link.md is a link.");
  });

  it("one_whose_files_changed_says_so_and_asks_again_about_the_copy", async () => {
    await show([row({ problem: "Its files changed after you agreed to them.", palettes: [] })]);
    expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("Not in use. Its files changed");
    expect(resolvePalette(PALETTE_ID).matched).toBe(false);
    const inspect = vi.spyOn(api, "extensionInspect").mockResolvedValue(sheet({ replaces: "e".repeat(64) }));
    await press(`Read the files of ${ID} again`);
    expect(inspect).toHaveBeenCalledWith(`/data/extensions/${ID}`);
    expect(screen.getByTestId("extension-sheet").textContent).toContain(`You already have ${ID}, and that copy is not in use`);
  });

  it("a_folder_tervin_did_not_install_is_listed_with_nothing_to_press", async () => {
    await show([row({ ours: false, problem: "Tervin has no record of installing this folder.", files: [], palettes: [] })]);
    expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("no record");
    expect(screen.getByTestId(`extension-${ID}`).querySelectorAll("button")).toHaveLength(0);
  });

  it("a_listing_that_failed_is_not_said_to_be_empty", async () => {
    vi.spyOn(api, "extensionList").mockRejectedValue({ code: "extension_io", message: "Tervin could not read them." });
    await act(async () => {
      render(<ExtensionsSection />);
    });
    expect(document.body.textContent).toContain("Tervin could not read them.");
    expect(document.body.textContent).not.toContain("No extensions are installed.");
  });

  it("opening_appearance_drops_a_palette_whose_extension_changed_since_the_launch", async () => {
    useWorkspace.getState().setExtensions([row()]);
    vi.spyOn(api, "extensionList").mockResolvedValue([row({ problem: "Its files changed.", palettes: [] })]);
    await act(async () => {
      render(<AppearanceSection />);
    });
    expect(screen.queryByText(`${exported.name} · ${ID}`)).toBeNull();
    // And no stored palette can stand in for an extension's.
    const kept = registerCustomPalettes([{ ...exported, id: PALETTE_ID }]);
    expect(kept.registered).toEqual([]);
    expect(kept.rejected[0]).toContain("kept for extensions");
  });

  it("claims_nothing_about_the_files_being_safe", async () => {
    await show([row()]);
    picked.mockResolvedValue("/picked/dusk");
    vi.spyOn(api, "extensionInspect").mockResolvedValue(sheet());
    const page = document.body.textContent ?? "";
    await press("Install from a folder");
    const all = page + (document.body.textContent ?? "");
    expect(all).toContain("nobody has reviewed them for you");
    expect(all).not.toMatch(/\bsafe\b|verified|trusted|approved|sandbox/i);
  });

  it("its_palette_is_offered_under_its_name_and_goes_when_it_is_removed", async () => {
    await show([row()]);
    // An id of its own: the shipped palette of the same id is still the shipped one.
    expect(findPalette(exported.id).name).toBe(exported.name);
    await act(async () => {
      render(<AppearanceSection />);
    });
    await act(async () => {
      fireEvent.click(screen.getByText(`${exported.name} · ${ID}`));
    });
    expect(useWorkspace.getState().appearance.themeId).toBe(PALETTE_ID);
    expect(resolvePalette(PALETTE_ID).matched).toBe(true);

    // Not in use keeps the choice; removed does not.
    act(() => useWorkspace.getState().setExtensions([row({ problem: "changed", palettes: [] })]));
    expect(useWorkspace.getState().appearance.themeId).toBe(PALETTE_ID);
    const remove = vi.spyOn(api, "extensionRemove").mockResolvedValue([]);
    await press(`Remove ${ID}`);
    expect(remove).toHaveBeenCalledWith(ID);
    await waitFor(() => expect(useWorkspace.getState().appearance.themeId).toBe(DEFAULT_PALETTE_ID));
    expect(resolvePalette(PALETTE_ID).matched).toBe(false);
  });

  it("a_launch_loads_its_palettes_and_says_once_which_one_is_not_in_use", async () => {
    vi.spyOn(api, "settingsGet").mockResolvedValue(null);
    vi.spyOn(api, "extensionList").mockResolvedValue([
      row(),
      row({ id: "example-dev.old", problem: "Its files changed after you agreed to them.", palettes: [] }),
    ]);
    const said = () => useWorkspace.getState().notices.filter((n) => n.includes("example-dev.old"));
    await useWorkspace.getState().loadAppearance();
    expect(resolvePalette(PALETTE_ID).matched).toBe(true);
    expect(said()).toHaveLength(1);
    await useWorkspace.getState().loadAppearance();
    expect(said()).toHaveLength(1);
  });

  it("says_before_an_install_that_it_runs_a_program_as_you_and_what_that_may_ask_for", async () => {
    await show([]);
    picked.mockResolvedValue("/picked/dusk");
    const files = [...FILES, { path: "bin/status", bytes: 9, sha256: "9".repeat(64), adds: "program" as const, name: null, commands: [], executable: true }];
    vi.spyOn(api, "extensionInspect").mockResolvedValue(sheet({ program: PROGRAM, files }));
    const start = vi.spyOn(api, "extensionStart");
    await press("Install from a folder");
    const said = screen.getByTestId("extension-sheet-program").textContent ?? "";
    expect(said).toContain("Runs a program as you. Tervin does not stop what that program does on its own.");
    // Before anything else about it, with the author's reason.
    expect(said.indexOf("Runs a program as you.")).toBe(0);
    expect(said).toContain("The author's reason: It reads your cluster's settingsU+200B");
    expect(said).toContain("Installing does not start it.");
    expect(said).toContain("does not know what it wrote elsewhere");
    expect(said).toContain("bin/status --watch");
    expect(said).toContain("What it may ask Tervin for:");
    // The author's words are marked as the author's, with what would hide in them named.
    expect(said).toContain("The author's reason: Shows the clusterU+200B");
    expect(screen.getAllByTestId("extension-file").at(-1)!.textContent).toContain("Can be run as a program");
    expect(document.body.textContent).not.toMatch(/\bsafe\b|verified|trusted|approved|sandbox|permission/i);
    vi.spyOn(api, "extensionInstall").mockResolvedValue([row({ program: PROGRAM })]);
    vi.spyOn(api, "extensionPrograms").mockResolvedValue([program()]);
    await press("Install");
    expect(start, "an install started it").not.toHaveBeenCalled();
    expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("Runs a program");
    expect(screen.getByTestId(`extension-${ID}`).textContent).not.toContain("Data only");
  });

  it("says_that_macos_keeps_a_program_from_anything_only_after_the_check_passed", async () => {
    const kept = "macOS keeps";
    const network = { network: "It asks a server" };
    const failed = "Tervin tried on this Mac. In its confined run, reading a file was not refused. So it does not start.";
    const cases: [Partial<api.ExtensionConfinement>, string][] = [
      [{}, "does not start it if the check fails."],
      [
        { checked: true },
        "macOS keeps this program from your files and from the network. Tervin checked that on this Mac when it started. " +
          "The program can read its own folder and those of macOS, Xcode and Homebrew, and write to a folder of its own.",
      ],
      [network, "Runs a program that can use the network, including servers on this Mac,"],
      [
        { ...network, checked: true },
        "It can use the network, including servers on this Mac. macOS keeps it from your files.",
      ],
      [{ failed }, failed],
      [{ ...network, failed }, "It asks to use the network, including servers on this Mac."],
    ];
    vi.spyOn(api, "extensionInspect").mockImplementation(async () => sheet({ program: { ...PROGRAM, confinement: now } }));
    vi.spyOn(api, "extensionPrograms").mockImplementation(async () => [
      program({ confinement: now, unmet: now.failed ? [now.failed] : [] }),
    ]);
    picked.mockResolvedValue("/picked/dusk");
    let now = confinement();
    for (const [over, sentence] of cases) {
      now = confinement(over);
      await show([row({ program: { ...PROGRAM, confinement: now } })]);
      const drawn = [screen.getByTestId(`extension-program-${ID}`).textContent ?? ""];
      expect(screen.queryByRole("button", { name: `Start the program of ${ID}` }) === null).toBe(now.failed !== null);
      await press("Install from a folder");
      drawn.push(screen.getByTestId("extension-sheet-program").textContent ?? "");
      for (const said of drawn) {
        expect(said).toContain(sentence);
        expect(said.split(sentence), "said once").toHaveLength(2);
        expect(said.includes(kept)).toBe(now.checked);
        expect(said).not.toContain("Runs a program as you.");
        expect(said.includes("The author's reason: It asks a server")).toBe(now.network !== null);
      }
      expect(document.body.textContent).not.toMatch(/\bsafe\b|verified|trusted|approved|sandbox|permission/i);
      cleanup();
    }
  });

  it("starts_on_a_press_with_the_digest_it_showed_and_each_ask_has_a_switch", async () => {
    let now = program({ withdrawn: ["read pane.cwd"] });
    vi.spyOn(api, "extensionPrograms").mockImplementation(async () => [now]);
    const start = vi.spyOn(api, "extensionStart").mockResolvedValue({ state: "held", request_id: "r" });
    const ask = vi.spyOn(api, "extensionAsk").mockResolvedValue(undefined);
    const stop = vi.spyOn(api, "extensionStop").mockResolvedValue(undefined);
    await show([row({ program: PROGRAM })]);
    expect(start).not.toHaveBeenCalled();
    const first = screen.getByRole("switch", { name: `show status, for ${ID}` });
    const second = screen.getByRole("switch", { name: `read pane.cwd, for ${ID}` });
    expect([first, second].map((s) => s.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    const drawn = () => screen.getByTestId(`extension-program-${ID}`).textContent;
    const waiting = "Waiting for your answer on the approval sheet.";
    now = program({ note: waiting, unmet: [waiting] });
    await press(`Start the program of ${ID}`);
    expect(start).toHaveBeenCalledWith(ID, "e".repeat(64));
    expect(drawn()!.split(waiting), "said once").toHaveLength(2);
    // Once answered, nothing on the row still asks for the answer.
    now = program({ running: true, note: "Running." });
    await act(async () => {
      fireEvent.click(first);
    });
    expect(ask).toHaveBeenCalledWith(ID, "show status", false);
    expect(drawn()).toContain("Running.");
    expect(drawn()).not.toContain("approval sheet");
    await press(`Stop the program of ${ID}`);
    expect(stop).toHaveBeenCalledWith(ID);
  });

  it("offers_no_start_while_something_stands_in_its_way_and_says_what", async () => {
    vi.spyOn(api, "extensionPrograms").mockResolvedValue([program({ unmet: ["Turn on external control."] })]);
    await show([row({ program: PROGRAM })]);
    expect(screen.getByTestId(`extension-program-${ID}`).textContent).toContain("Turn on external control.");
    expect(screen.queryByRole("button", { name: `Start the program of ${ID}` })).toBeNull();
  });

  it("sends_a_forms_answer_to_the_extension_that_asked", async () => {
    const shown: api.SidecarGroup = {
      sidecar: ID,
      status: { text: "up", done: 3, unit: "pods" },
      badges: [],
      rows: [],
      forms: [{ form_id: "form-1", title: "Which cluster?", fields: [{ name: "cluster", type: "string" }] }],
      ended: null,
    };
    vi.spyOn(api, "extensionPrograms").mockResolvedValue([program({ running: true, shown })]);
    const answer = vi.spyOn(api, "extensionFormAnswer").mockResolvedValue(undefined);
    const sidecars = vi.spyOn(api, "formAnswer");
    await show([row({ program: PROGRAM })]);
    const drawn = screen.getByTestId(`extension-program-${ID}`);
    expect(drawn.textContent).toContain(`${ID}: up, 3 pods`);
    expect(drawn.textContent).not.toMatch(/sidecar/i);
    await press(/Answer .* question/);
    fireEvent.change(screen.getByLabelText("cluster"), { target: { value: "dev" } });
    await press(`Send to ${ID}`);
    expect(answer).toHaveBeenCalledWith(ID, "form-1", { state: "answered", values: { cluster: "dev" } });
    expect(sidecars).not.toHaveBeenCalled();
  });

  it("a_copy_that_changed_while_the_page_is_open_keeps_its_program_and_offers_its_files", async () => {
    vi.useFakeTimers();
    try {
      let now = program({ running: true, note: "Running." });
      vi.spyOn(api, "extensionPrograms").mockImplementation(async () => [now]);
      const list = vi.spyOn(api, "extensionList").mockResolvedValue([row({ program: PROGRAM })]);
      await act(async () => {
        render(<ExtensionsSection />);
      });
      now = program({ digest: "", note: "Stopped because a file changed.", unmet: ["it has no such file."], asks: [] });
      list.mockResolvedValue([row({ version: "", program: null, problem: "It cannot be used.", files: [], palettes: [] })]);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2100);
      });
      expect(screen.getByTestId(`extension-program-${ID}`).textContent).toContain("Stopped because a file changed.");
      expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("It cannot be used.");
      expect(screen.getByRole("button", { name: `Read the files of ${ID} again` })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  const GIT = { address: "https://github.com/dev/dusk", commit: "ab".repeat(20), revision: "main", repository: 7 };
  const AT = "2020-01-02T10:00:00Z";
  const side = (sha: string, executable = false): api.ExtensionFileSide => ({ bytes: 3, sha256: sha.repeat(64), executable });
  const UPDATE: api.ExtensionChanges = {
    version: "1.0.0",
    publisher: "same_repository",
    from: GIT,
    asks: [{ ...PROGRAM.asks[1]!, off: false }],
    dropped: ["show form"],
    command: { was: "bin/status", now: "bin/status --watch" },
    files: [
      {
        path: "bin/status",
        was: side("1"),
        now: side("2", true),
        shown: "text",
        hunks: [
          {
            old_start: 1, old_lines: 1, new_start: 1, new_lines: 1, section: null, digest: "",
            lines: [
              { kind: "removed", content: "\tls", old_lineno: 1, new_lineno: null },
              { kind: "added", content: "\trm\u202e x", old_lineno: null, new_lineno: 1 },
            ],
          },
        ],
      },
      { path: "logo.png", was: side("3"), now: side("4"), shown: "not_text", hunks: [] },
      { path: "long.txt", was: null, now: side("5"), shown: "too_long", hunks: [] },
    ],
    wider: { network: null, unconfined: "Reads your kubeconfig", checked: false, failed: null },
    not_compared: null,
  };
  const newer = (update: Partial<api.ExtensionChanges> = {}, origin: Partial<api.ExtensionOrigin> = {}) =>
    sheet({
      version: "1.1.0",
      program: PROGRAM,
      origin: { ...GIT, commit: "cd".repeat(20), ...origin },
      replaces: "e".repeat(64),
      update: { ...UPDATE, ...update },
    });

  it("looks_for_an_update_on_the_press_alone_and_says_what_it_newly_asks_for_before_any_file", async () => {
    const check = vi.spyOn(api, "extensionCheck").mockResolvedValue(newer());
    const install = vi.spyOn(api, "extensionInstall").mockResolvedValue([row({ version: "1.1.0" })]);
    await show([row({ origin: { ...GIT, at: AT } })]);
    expect(check, "opening the page looked for one").not.toHaveBeenCalled();
    await press(`Check for an update to ${ID}`);
    expect(check).toHaveBeenCalledExactlyOnceWith(ID, AT, "main");

    const drawn = screen.getByTestId("extension-sheet").textContent ?? "";
    const order = [
      `Update ${ID} from 1.0.0 to 1.1.0?`,
      "GitHub's number for the repository is still 7.",
      "Version 1.0.0 stays installed",
      "It would reach more than the version you have:",
      "Runs a program as you.",
      "Reads your kubeconfig",
      "It newly asks Tervin for:",
      "read pane.cwd",
      "Its command changed. It was:",
      "It no longer asks for: show form",
      "3 files differ from version 1.0.0.",
      "It can now be run as a program.",
      "logo.png",
      "Everything in version 1.1.0",
    ].map((said) => [said, drawn.indexOf(said)] as const);
    for (const [said, at] of order) expect(at, said).toBeGreaterThan(-1);
    const places = order.map(([, at]) => at);
    expect(places).toEqual([...places].sort((a, b) => a - b));

    const [text, binary, long] = screen.getAllByTestId("extension-change").map((f) => f.textContent ?? "");
    expect(text).toContain("It can now be run as a program.");
    // What would turn the line around is named, and so is a tab, which could have become spaces.
    expect(text).toContain("U+0009rmU+202E x");
    expect(binary).toContain("Not text");
    expect(binary).toContain(`SHA-256 before: ${"3".repeat(64)}SHA-256 now: ${"4".repeat(64)}`);
    expect(long).toContain("New file. Not shown");
    expect(long).not.toContain("SHA-256 before");
    expect(install, "drawing it installed it").not.toHaveBeenCalled();
    await press("Update");
    expect(install).toHaveBeenCalledExactlyOnceWith(newer());
  });

  it("leaving_an_update_installs_nothing_and_one_with_no_difference_asks_nothing", async () => {
    const check = vi.spyOn(api, "extensionCheck").mockResolvedValueOnce(newer());
    const install = vi.spyOn(api, "extensionInstall");
    await show([row({ origin: { ...GIT, at: AT } })]);
    await press(`Check for an update to ${ID}`);
    await press("Leave it as it is");
    expect(screen.queryByTestId("extension-sheet")).toBeNull();
    check.mockResolvedValueOnce(newer({ files: [], asks: [], command: null, dropped: [], publisher: "not_known" }));
    fireEvent.change(screen.getByLabelText(`Commit, branch or tag of ${ID}`), { target: { value: "v2" } });
    await press(`Check for an update to ${ID}`);
    expect(check).toHaveBeenLastCalledWith(ID, AT, "v2");
    expect(screen.queryByTestId("extension-sheet")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(
      `${ID}: no file differs. The files at ${GIT.address} at commit ${"cd".repeat(20)} are the ones you have. ` +
        "Whether this is still the same publisher is not known.",
    );
    expect(install).not.toHaveBeenCalled();
  });

  it("another_publisher_is_said_first_with_the_whole_sheet_before_what_differs", async () => {
    const check = vi.spyOn(api, "extensionCheck");
    await show([row({ origin: { ...GIT, at: AT } })]);
    // Even where not one file differs.
    check.mockResolvedValueOnce(newer({ publisher: "another_repository", files: [], asks: [], dropped: [], command: null }, { repository: 8 }));
    await press(`Check for an update to ${ID}`);
    const drawn = screen.getByTestId("extension-sheet").textContent ?? "";
    expect(drawn).toContain("GitHub's number for it was 7 and is now 8, so treat it as a new publisher");
    const at = (said: string) => drawn.indexOf(said);
    expect(at("new publisher")).toBeLessThan(at("Version 1.0.0 stays"));
    expect(at("tail -f")).toBeGreaterThan(-1);
    expect(drawn).toContain("keeps nothing to go back to");
    expect(at("tail -f")).toBeLessThan(at("What differs from version 1.0.0"));
    await press("Leave it as it is");

    check.mockResolvedValueOnce(newer({ publisher: "not_known" }, { repository: null }));
    await press(`Check for an update to ${ID}`);
    const said = screen.getByTestId("extension-publisher").textContent;
    expect(said).toBe("Whether this is still the same publisher is not known.");
  });

  it("a_folder_is_checked_again_and_a_commit_is_left_to_the_person", async () => {
    const check = vi.spyOn(api, "extensionCheck").mockRejectedValue({ code: "extension_io", message: "It is gone." });
    await show([row({ origin: { folder: "/picked/dusk", at: AT } })]);
    expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("Installed from the folder /picked/dusk,");
    await press(`Check for an update to ${ID}`);
    expect(check).toHaveBeenCalledExactlyOnceWith(ID, AT, null);
    expect(screen.getByRole("status").textContent).toBe("It is gone.");
    cleanup();
    await show([row({ origin: { ...GIT, revision: GIT.commit, at: AT } })]);
    expect(screen.getByLabelText<HTMLInputElement>(`Commit, branch or tag of ${ID}`).value).toBe("");
    cleanup();
    // One Tervin has no record of has nothing to read again.
    await show([row()]);
    expect(screen.queryByRole("button", { name: `Check for an update to ${ID}` })).toBeNull();
  });

  it("going_back_names_the_version_and_sends_the_digest_it_showed", async () => {
    const previous = { version: "0.9.0", digest: "9".repeat(64), origin: { ...GIT, at: AT } };
    const back = vi.spyOn(api, "extensionGoBack").mockResolvedValue([row({ version: "0.9.0" })]);
    const start = vi.spyOn(api, "extensionStart");
    await show([row({ previous, problem: "Its files changed after you agreed to them.", palettes: [] })]);
    expect(screen.getByTestId(`extension-update-${ID}`).textContent).toContain("before this one, 0.9.0, from https://");
    await press(`Go back to version 0.9.0 of ${ID}`);
    expect(back).toHaveBeenCalledExactlyOnceWith(ID, previous.digest);
    expect(start).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe(`${ID} is at 0.9.0 again. Nothing was started.`);
  });

  const CHANGED = "Its files changed after you agreed to them.";
  const headings = () =>
    screen.getAllByRole("heading").map((h) => h.textContent);
  const under = (heading: string) => {
    const list = screen.getByRole("heading", { name: heading }).nextElementSibling!;
    return [...list.querySelectorAll(":scope > li")].map((li) => li.getAttribute("aria-label"));
  };

  it("is_in_one_order_what_you_have_then_what_is_not_used_then_where_to_get_more", async () => {
    const one = (id: string, over: Partial<api.ExtensionRow> = {}) => row({ id: `example-dev.${id}`, ...over });
    await show([
      one("changed", { problem: CHANGED, palettes: [] }),
      one("off", { problem: "You switched it off.", off: true, palettes: [] }),
      one("used"),
    ]);
    expect(headings()).toEqual(["Installed", "Tervin does not use these", "Add an extension", "Catalogues"]);
    // One the person switched off is as they left it, and asks for nothing.
    expect(under("Installed")).toEqual(["example-dev.off", "example-dev.used"]);
    expect(under("Tervin does not use these")).toEqual(["example-dev.changed"]);
    cleanup();
    await show([one("used")]);
    expect(headings()).not.toContain("Tervin does not use these");
  });

  it("each_is_switched_off_and_on_and_says_what_it_adds_and_where_it_is_from_either_way", async () => {
    const origin = { folder: "/picked/dusk", at: "2020-01-02T10:00:00Z" };
    const off = row({ problem: "You switched it off.", off: true, palettes: [], origin });
    const turn = vi.spyOn(api, "extensionSwitch").mockResolvedValueOnce([off]).mockResolvedValueOnce([row({ origin })]);
    await show([row({ origin })]);
    const control = () => screen.getByRole("switch", { name: `Use ${ID}` });
    const drawn = () => screen.getByTestId(`extension-${ID}`).textContent;
    const flip = () =>
      act(async () => {
        fireEvent.click(control());
      });
    expect(control().getAttribute("aria-checked")).toBe("true");
    await flip();
    expect(turn).toHaveBeenLastCalledWith(ID, false, []);
    expect(control().getAttribute("aria-checked")).toBe("false");
    for (const said of ["You switched it off.", "Data only", "1 palette, 1 workflow, 1 saved command.", "Installed from the folder /picked/dusk,"]) {
      expect(drawn()).toContain(said);
    }
    expect(screen.getByRole("button", { name: `Check for an update to ${ID}` })).toBeTruthy();
    await flip();
    expect(turn).toHaveBeenLastCalledWith(ID, true, []);
    expect(screen.getByRole("status").textContent).toBe(`${ID} is on. Nothing was started.`);
    expect(drawn()).not.toContain("Not in use.");
  });

  it("switching_one_on_that_is_still_not_used_says_why_and_off_does_not_wait_for_a_slow_address", async () => {
    let end: (why: unknown) => void = () => undefined;
    vi.spyOn(api, "extensionFetch").mockReturnValue(new Promise((_, no) => (end = no)));
    const changed = row({ problem: CHANGED, palettes: [] });
    const turn = vi.spyOn(api, "extensionSwitch")
      .mockResolvedValueOnce([row({ problem: "You switched it off.", off: true, palettes: [] })])
      .mockResolvedValueOnce([changed]);
    const remove = vi.spyOn(api, "extensionRemove");
    await show([row()]);
    await press("Install from a Git address");
    // Any other press says that it was not taken.
    await press(`Remove ${ID}`);
    expect(remove).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("Press again when it is done.");
    const flip = () => act(async () => void fireEvent.click(screen.getByRole("switch", { name: `Use ${ID}` })));
    await flip();
    expect(turn).toHaveBeenLastCalledWith(ID, false, []);
    await flip();
    expect(screen.getByRole("status").textContent).toBe(`${ID} is not in use. ${CHANGED}`);
    await act(async () => end({ code: "x", message: "It did not answer." }));
  });

  it("a_sheet_over_one_that_is_off_says_it_stays_off", async () => {
    await show([row({ problem: "You switched it off.", off: true, palettes: [] })]);
    picked.mockResolvedValue("/picked/dusk");
    vi.spyOn(api, "extensionInspect").mockResolvedValue(sheet({ replaces: "e".repeat(64), off: true }));
    await press("Install from a folder");
    expect(screen.getByTestId("extension-sheet").textContent).toContain(`You switched ${ID} off. It stays off until you switch it on.`);
  });

  it("a_launch_says_nothing_of_one_the_person_switched_off", async () => {
    vi.spyOn(api, "settingsGet").mockResolvedValue(null);
    vi.spyOn(api, "extensionList").mockResolvedValue([row({ id: "example-dev.mine", problem: "You switched it off.", off: true })]);
    await useWorkspace.getState().loadAppearance();
    expect(useWorkspace.getState().notices.filter((n) => n.includes("example-dev.mine"))).toEqual([]);
  });

  it("every_row_says_in_words_whether_it_runs_a_program_or_that_this_is_not_known", async () => {
    vi.spyOn(api, "extensionPrograms").mockResolvedValue([]);
    await show([
      row({ id: "example-dev.data" }),
      row({ id: "example-dev.runs", program: PROGRAM }),
      row({ id: "example-dev.unread", version: "", problem: "It has no extension.toml.", files: [], palettes: [] }),
    ]);
    const said = (id: string) => screen.getByTestId(`extension-example-dev.${id}`).textContent;
    expect(said("data")).toContain("Data only");
    expect(said("runs")).toContain("Runs a program");
    expect(said("unread")).toContain("Not known whether it runs a program");
    expect(said("unread")).not.toContain("Data only");
  });

  it("reading_a_failed_read_and_none_are_three_sentences_and_a_failed_read_can_be_tried_again", async () => {
    let answer: (rows: api.ExtensionRow[]) => void = () => undefined;
    const list = vi.spyOn(api, "extensionList").mockReturnValueOnce(new Promise((done) => (answer = done)));
    render(<ExtensionsSection />);
    expect(document.body.textContent).toContain("Reading which extensions are installed.");
    expect(document.body.textContent).toContain("Reading which catalogues you added.");
    await act(async () => answer([]));
    expect(document.body.textContent).toContain("No extensions are installed.");
    expect(document.body.textContent).toContain("No catalogue is listed.");
    expect(document.body.textContent).not.toContain("Reading which");
    cleanup();

    list.mockRejectedValue({ code: "extension_io", message: "Tervin could not read them." });
    await act(async () => {
      render(<ExtensionsSection />);
    });
    expect(document.body.textContent).toContain("could not read which extensions are installed");
    expect(document.body.textContent).not.toContain("Reading which extensions");
    list.mockResolvedValue([row()]);
    await press("Read the list again");
    expect(screen.getByTestId(`extension-${ID}`)).toBeTruthy();
    expect(document.body.textContent).not.toContain("could not read which extensions are installed");
  });

  it("where_a_program_stands_is_said_to_be_read_and_a_first_read_that_failed_says_why", async () => {
    let fail: (why: unknown) => void = () => undefined;
    vi.spyOn(api, "extensionPrograms").mockReturnValue(new Promise((_, no) => (fail = no)));
    await show([row({ program: PROGRAM })]);
    expect(document.body.textContent).toContain("Reading where its program stands.");
    await act(async () => fail({ code: "x", message: "The table is locked." }));
    expect(document.body.textContent).toContain("could not read where its program stands: The table is locked.");
  });

  it("the_keyboard_goes_to_the_sheet_and_back_and_never_to_nothing", async () => {
    await show([row()]);
    picked.mockResolvedValue("/picked/dusk");
    vi.spyOn(api, "extensionInspect").mockResolvedValue(sheet());
    const from = screen.getByRole("button", { name: "Install from a folder" });
    from.focus();
    await press("Install from a folder");
    expect(document.activeElement?.textContent).toBe(`Install ${ID} 1.0.0?`);
    screen.getByRole("button", { name: "Cancel" }).focus();
    await press("Cancel");
    expect(document.activeElement).toBe(from);

    // What was pressed is gone with its row.
    vi.spyOn(api, "extensionRemove").mockResolvedValue([]);
    screen.getByRole("button", { name: `Remove ${ID}` }).focus();
    await press(`Remove ${ID}`);
    expect(document.activeElement?.textContent).toBe("Installed");

    // The same for a catalogue's sheet.
    vi.spyOn(api, "catalogueLook").mockResolvedValue({ address: "a", commit: "c", key: "k", number: 1, entries: 0 });
    screen.getByRole("button", { name: "Read a catalogue to add it" }).focus();
    await press("Read a catalogue to add it");
    expect(document.activeElement?.textContent).toBe("Add this catalogue?");
    screen.getByRole("button", { name: "Cancel" }).focus();
    await press("Cancel");
    expect(document.activeElement?.textContent).toBe("Installed");
  });

  /** The page with one of everything a control is drawn for. */
  async function everything() {
    const origin = { ...GIT, at: AT };
    const revoked = { sha256: "a".repeat(64), by: "https://code.example.com/list.git", reason: "Bad", at: AT, on: false };
    vi.spyOn(api, "extensionPrograms").mockResolvedValue([program({ id: "example-dev.runs" })]);
    // Two that list the same one, so their Install buttons have to be told apart.
    vi.spyOn(api, "catalogueList").mockResolvedValue(["https://code.example.com/list.git", "https://code.example.com/two.git"].map((address) => (
      {
        address, key: "SHA256:k", number: 1, commit: "c".repeat(40), at: AT, stopped: null,
        entries: [{
          id: "example-dev.other", name: "Other", description: "A plain thing", version: "1.0.0", commit: "c".repeat(40),
          repository: "https://code.example.com/other.git", sha256: "a".repeat(64), licence: "MIT",
        }],
      }
    )));
    await show([
      row({ origin, previous: { version: "0.9.0", digest: "9".repeat(64), origin } }),
      row({ id: "example-dev.runs", program: PROGRAM, origin }),
      row({ id: "example-dev.changed", problem: CHANGED, palettes: [] }),
      row({ id: "example-dev.revoked", problem: "A catalogue you added revoked its files.", palettes: [], revoked: [revoked] }),
    ]);
  }

  it("every_control_is_reached_by_the_keyboard_and_has_a_name_no_other_has", async () => {
    await everything();
    const check = () => {
      const page = screen.getByTestId("extensions-section");
      // By role, so what is hidden or has no role is not counted as reached.
      const found = (["button", "switch", "textbox"] as const).flatMap((role) => screen.queryAllByRole(role));
      const drawn = page.querySelectorAll("button, input:not([aria-hidden]), [role=switch], a, summary");
      expect([...drawn].filter((c) => !c.closest("[hidden]") && !found.includes(c as HTMLElement))).toEqual([]);
      const names = found.map((c) => {
        c.focus();
        expect(document.activeElement, c.outerHTML).toBe(c);
        expect(c.tabIndex, c.outerHTML).toBeGreaterThanOrEqual(0);
        const label = c instanceof HTMLInputElement ? c.labels?.[0]?.textContent : null;
        return c.getAttribute("aria-label") ?? label ?? c.textContent;
      });
      expect(names.filter((name) => !name)).toEqual([]);
      expect(new Set(names).size, names.join("\n")).toBe(names.length);
      return names;
    };
    const names = check();
    for (const name of [
      `Use ${ID}`, `Check for an update to ${ID}`, `Go back to version 0.9.0 of ${ID}`, "Start the program of example-dev.runs",
      "Read the files of example-dev.changed again", "Turn example-dev.revoked on again", "Remove example-dev.revoked",
      "Install example-dev.other 1.0.0 from https://code.example.com/list.git", "Catalogue address",
    ]) expect(names).toContain(name);

    picked.mockResolvedValue("/picked/dusk");
    vi.spyOn(api, "extensionInspect").mockResolvedValue(sheet());
    await press("Install from a folder");
    expect(check()).toEqual(["Install", "Cancel"]);
  });

  it("no_rating_count_of_installs_or_word_that_vouches_is_drawn_or_in_any_sentence_of_the_page", async () => {
    const vouches =
      /\b(safe|safely|secure|trusted|approved|sandbox\w*|rat(ed|ings?)|stars?|popular\w*|recommended|featured|downloads?|downloaded|users)\b|verif|\binstalls\b|\d+ installed/i;
    // Held to be able to fail.
    for (const said of ["Verified", "4 stars", "1,204 installs", "Safe to use", "12 installed", "Rated 5"]) expect(said).toMatch(vouches);
    const sentences = Object.entries(STRINGS).filter(([key]) => /^(extensions|catalogues)\./.test(key));
    expect(sentences.length).toBeGreaterThan(100);
    expect(sentences.filter(([, said]) => vouches.test(said))).toEqual([]);

    await everything();
    const drawn = () => document.body.textContent + [...document.querySelectorAll("[aria-label], [title]")].map((e) => `${e.getAttribute("aria-label")} ${e.getAttribute("title")}`).join("\n");
    expect(drawn()).toContain("Listed is not reviewed");
    expect(drawn()).not.toMatch(vouches);
    picked.mockResolvedValue("/picked/dusk");
    vi.spyOn(api, "extensionInspect").mockResolvedValue(newer());
    await press("Install from a folder");
    expect(screen.getByTestId("extension-sheet")).toBeTruthy();
    expect(drawn()).not.toMatch(vouches);
  });
});
