/**
 * @vitest-environment jsdom
 *
 * Where a relative path in terminal output actually points.
 *
 * `ls` prints `widget.py`, you click it, and the pane's directory decides which file
 * opens. That directory moves — `pane://cwd` reports every `cd` — so a link resolved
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

/** What `activateLink` needs from the component; neither is exercised here. */
const actions = { confirm: () => {}, notice: () => {} };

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
    const openPath = vi.spyOn(api, "openPath").mockResolvedValue({ kind: "opened", path: "/opened" });

    // The shell reports a `cd`, exactly as the pane's own listener does.
    useWorkspace.getState().setPaneCwd(PANE, "/fixture/widget-service/src");
    await activateLink(widgetLink(), PANE, actions);

    // Not /fixture/widget-service/widget.py, which is where the pane started and is
    // either a different file or none at all.
    expect(openPath).toHaveBeenCalledWith("/fixture/widget-service/src/widget.py", false);
  });

  it("resolves_it_the_same_way_however_the_link_was_activated", async () => {
    // The claim that failed. A click and a context-menu Open are two call sites, and
    // they used to be handed the directory separately.
    const openPath = vi.spyOn(api, "openPath").mockResolvedValue({ kind: "opened", path: "/opened" });
    useWorkspace.getState().setPaneCwd(PANE, "/fixture/widget-service/src");

    await activateLink(widgetLink(), PANE, actions);
    await activateLink(widgetLink(), PANE, actions);

    const paths = openPath.mock.calls.map((call) => call[0]);
    expect(new Set(paths).size).toBe(1);
  });

  it("leaves_an_absolute_path_alone", async () => {
    const openPath = vi.spyOn(api, "openPath").mockResolvedValue({ kind: "opened", path: "/opened" });
    const absolute = findLinks("see /etc/hosts for details").find((l) => l.kind === "file");

    await activateLink(absolute!, PANE, actions);

    expect(openPath).toHaveBeenCalledWith("/etc/hosts", false);
  });
});
