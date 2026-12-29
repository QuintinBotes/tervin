/**
 * @vitest-environment jsdom
 *
 * Where a relative path in terminal output actually points.
 *
 * `ls` prints `widget.py`, you click it, and the pane's directory decides which file
 * opens in Tervin's file panel. That directory moves — `pane://cwd` reports every `cd` — so a link resolved
 * against a value read once at mount opens a file the pane left behind. It was not
 * theoretical: the xterm link provider is built in a mount-only effect and captured
 * the spawn directory, while the context menu received the current one as a prop, so
 * left-clicking and right-clicking the same underlined text opened two different
 * files. The fix was to stop passing the directory at all and read it once, here.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../lib/api";
import { findLinks } from "../lib/links";
import { useWorkspace } from "../lib/store";
import { activateLink } from "./TerminalPane";

/** The link a run of `ls` would produce for a file in the current directory. */
function widgetLink() {
  const link = findLinks("widget.py").find((l) => l.kind === "file");
  if (!link) throw new Error("`widget.py` is no longer recognised as a file link");
  return link;
}

const PANE = "pane_links";

beforeEach(() => {
  vi.restoreAllMocks();
  useWorkspace.setState({
    panes: {
      [PANE]: {
        id: PANE,
        title: "Shell",
        cwd: "/fixture/widget-service",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      },
    },
  });
});

describe("Opening a relative path from a pane", () => {
  it("resolves_it_against_the_directory_the_pane_is_in_now", async () => {
    // The shell reports a `cd`, exactly as the pane's own listener does.
    useWorkspace.getState().setPaneCwd(PANE, "/fixture/widget-service/src");
    await activateLink(widgetLink(), PANE);

    // Not /fixture/widget-service/widget.py, which is where the pane started and is
    // either a different file or none at all.
    expect(useWorkspace.getState().markdownFile).toBe("/fixture/widget-service/src/widget.py");
  });

  it("resolves_it_the_same_way_however_the_link_was_activated", async () => {
    // The claim that failed. A click and a context-menu Open are two call sites, and
    // they used to be handed the directory separately.
    useWorkspace.getState().setPaneCwd(PANE, "/fixture/widget-service/src");

    await activateLink(widgetLink(), PANE);
    const first = useWorkspace.getState().markdownFile;
    useWorkspace.getState().setMarkdownFile(null);
    await activateLink(widgetLink(), PANE);

    expect(useWorkspace.getState().markdownFile).toBe(first);
  });

  it("opens_no_file_of_this_machine_for_a_pane_on_a_host", async () => {
    // #933: `/srv/app` may be here too, holding another project.
    const pane = useWorkspace.getState().panes[PANE]!;
    useWorkspace.setState({ panes: { [PANE]: { ...pane, remote: true } }, notices: [], markdownFile: null });
    await activateLink(widgetLink(), PANE);

    expect(useWorkspace.getState().markdownFile).toBeNull();
    expect(useWorkspace.getState().notices.join()).toContain("on the pane's host");
  });

  it("leaves_an_absolute_path_alone", async () => {
    const absolute = findLinks("see /etc/hosts for details").find((l) => l.kind === "file");

    await activateLink(absolute!, PANE);

    expect(useWorkspace.getState().markdownFile).toBe("/etc/hosts");
  });

  it("opens_the_file_in_tervin_rather_than_handing_it_to_the_system", async () => {
    // The claim the change is about, and the reason it is asserted on `api` rather than
    // only on the store: "it opened in the panel" and "it did not also leave for another
    // application" are two facts, and the second is the one a reader is owed. A path
    // clicked in a pane used to reach `open_path`, so following a stack frame out of a
    // test run raised whatever the OS had registered and put Tervin behind it.
    const openPath = vi.spyOn(api, "openPath");
    useWorkspace.getState().setPaneCwd(PANE, "/fixture/widget-service/src");

    await activateLink(widgetLink(), PANE);

    expect(useWorkspace.getState().markdownFile).toBe("/fixture/widget-service/src/widget.py");
    expect(openPath).not.toHaveBeenCalled();
  });

  it("goes_to_the_chosen_editor_at_its_line_and_asks_first_where_the_host_does", async () => {
    const link = findLinks("src/a.ts:12:5").find((l) => l.path)!;
    const actions = { confirm: vi.fn(), notice: vi.fn() };
    const open = vi.spyOn(api, "openInEditor").mockResolvedValue({ kind: "opened", path: "/x" });
    useWorkspace.setState({ markdownFile: null });
    await activateLink(link, PANE, actions);
    expect(open).toHaveBeenCalledWith("/fixture/widget-service/src/a.ts", 12, 5);
    expect(useWorkspace.getState().markdownFile).toBeNull();

    open.mockResolvedValue({ kind: "needs_confirmation", path: "/etc/x", reason: "outside" });
    await activateLink(link, PANE, actions);
    expect(actions.confirm).toHaveBeenCalledWith({ path: "/etc/x", reason: "outside", at: { line: 12, column: 5 } });
    expect(useWorkspace.getState().markdownFile).toBeNull();
  });

  it("stays_in_tervin_without_a_chosen_editor_and_when_the_editor_would_not_start", async () => {
    const actions = { confirm: vi.fn(), notice: vi.fn() };
    const open = vi.spyOn(api, "openInEditor").mockRejectedValue({ code: "no_editor", message: "none" });
    useWorkspace.setState({ markdownFile: null });
    await activateLink(widgetLink(), PANE, actions);
    expect(useWorkspace.getState().markdownFile).toBe("/fixture/widget-service/widget.py");
    expect(actions.notice).not.toHaveBeenCalled();

    open.mockRejectedValue({ code: "editor_failed", message: "Zed was not found." });
    await activateLink(widgetLink(), PANE, actions);
    expect(actions.notice).toHaveBeenCalledWith(expect.stringContaining("Zed was not found."));
    expect(useWorkspace.getState().markdownFile).toBe("/fixture/widget-service/widget.py");
  });

  it("puts_the_file_in_the_panel_s_own_tab_set_so_it_can_be_closed", async () => {
    // `setMarkdownFile` is the file explorer's opener and carries `openFiles` with it.
    // A link that set the selection without the tab would put a file on screen that the
    // panel's own close could not account for.
    await activateLink(widgetLink(), PANE);

    expect(useWorkspace.getState().openFiles).toContain(
      "/fixture/widget-service/widget.py",
    );
  });
});

describe("an address on another machine (spec 057)", () => {
  it("localhost_printed_by_a_shell_on_a_host_opens_nothing_on_this_mac", async () => {
    const opener = vi.fn();
    vi.doMock("@tauri-apps/plugin-opener", () => ({ openUrl: opener }));
    const s = useWorkspace.getState();
    useWorkspace.setState({
      notices: [],
      panes: {
        [PANE]: {
          ...s.panes[PANE]!,
          remote: true,
          sshProfile: "build-box",
          tmuxCc: { connectionId: "cc_1", kept: "tervin-0123456789ab" },
        },
      },
    });
    const link = (text: string) => ({ ...widgetLink(), kind: "url" as const, text });
    for (const own of ["http://localhost:5173/", "http://127.0.0.1:80/", "http://[::1]:3000/", "http://localhost.:5173/", "http://[::ffff:127.0.0.1]:8080/"]) {
      await activateLink(link(own), PANE);
    }
    expect(opener).not.toHaveBeenCalled();
    expect(JSON.stringify(useWorkspace.getState().notices)).toContain("localhost is build-box");
    await activateLink(link("https://example.com/"), PANE);
    expect(opener).toHaveBeenCalledExactlyOnceWith("https://example.com/");
    vi.doUnmock("@tauri-apps/plugin-opener");
  });
});

describe("an address with a rule of its own (#1003)", () => {
  it("is_opened_once_by_the_rule_and_by_the_default_browser_only_without_one", async () => {
    const opener = vi.fn();
    vi.doMock("@tauri-apps/plugin-opener", () => ({ openUrl: opener }));
    const byRule = vi.spyOn(api, "webLinkOpen").mockResolvedValue(true);
    const web = (over: object) => ({ ...widgetLink(), ...over });
    await activateLink(web({ kind: "url", text: "https://github.com/acme" }), PANE);
    await activateLink(web({ kind: "port", port: 5173 }), PANE);
    expect(byRule.mock.calls).toEqual([["https://github.com/acme"], ["http://localhost:5173"]]);
    expect(opener).not.toHaveBeenCalled();
    byRule.mockResolvedValue(false);
    await activateLink(web({ kind: "url", text: "https://example.com/" }), PANE);
    expect(opener).toHaveBeenCalledExactlyOnceWith("https://example.com/");
    // An address of a person is no web address, and no rule is asked about it.
    byRule.mockClear();
    await activateLink(web({ kind: "email", text: "a@example.com" }), PANE);
    expect(byRule).not.toHaveBeenCalled();
    vi.doUnmock("@tauri-apps/plugin-opener");
  });
});
