/**
 * @vitest-environment jsdom
 *
 * The Connections panel's tmux control-mode surface.
 *
 * Two claims. First, honesty at the button: "Attach as tabs" is offered exactly when
 * the backend says the capability is Partial, its note is shown verbatim beside it,
 * and when tmux is missing the reason renders where the button would be — a stated
 * absence, not a silent one. Second, the flow: pressing the button hands the payload
 * to the store, which is what turns it into tabs; a session this window already holds
 * offers Detach instead, wired to the connection the attach created.
 *
 * `tmuxCcAttach` is stubbed with the exact payload shape
 * `tervin-app/tests/tmux_control_mode.rs` observed the real backend produce against a
 * real tmux — the protocol itself is proven there, not here.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ConnectionsPanel } from "./ConnectionsPanel";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

const NOTE =
  "Stage one, exercised against tmux 3.7c: attaching renders the session's windows " +
  "as tabs and its panes as splits. Not yet: Block capture, zellij.";

function connections(tmux: api.CapabilityLevel): api.Connections {
  return {
    shells: [],
    ssh_hosts: [],
    ssh_warnings: [],
    multiplexers: [
      { program: "tmux", name: "work", detail: "2 windows", attached: false },
      { program: "zellij", name: "other", detail: null, attached: false },
    ],
    serial: [],
    wsl: [],
    tmux_control_mode: tmux,
    // `unknown` so the tmux claims stay about tmux: nothing probed draws nothing,
    // and the zellij tests below set their own answer.
    zellij: { level: "unknown" },
  };
}

function attachedPayload(): api.TmuxCcAttached {
  return {
    connectionId: "cc_7",
    session: "work",
    windows: [{ id: "@0", name: "editor", active: true }],
    panes: [
      {
        paneId: "pane_x",
        tmuxId: "%0",
        window: "@0",
        active: true,
        width: 80,
        height: 24,
        left: 0,
        top: 0,
        path: "/tmp",
      },
    ],
  };
}

beforeEach(() => {
  vi.spyOn(api, "sshKeyStatus").mockResolvedValue([]);
  vi.spyOn(api, "connectionProfiles").mockResolvedValue({ profiles: [], unreadable: [] });
  vi.spyOn(api, "workspaceList").mockResolvedValue([]);
  useWorkspace.setState({
    tabs: [],
    panes: {},
    activeTabId: null,
    tmuxConnections: {},
    notices: [],
    connections: connections({ level: "partial", note: NOTE }),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the attach-as-tabs offer", () => {
  it("the_button_appears_only_with_the_partial_note_shown_verbatim_beside_it", () => {
    const { getByTestId, queryByTestId } = render(<ConnectionsPanel />);
    expect(getByTestId("tmux-cc-note").textContent).toBe(NOTE);
    expect(getByTestId("tmux-cc-attach-work")).toBeTruthy();
    // zellij is in the note's "not yet" list, so its row gets no button.
    expect(queryByTestId("tmux-cc-attach-other")).toBeNull();
  });

  it("a_missing_tmux_is_a_stated_absence_beside_the_sessions_that_did_resolve", () => {
    // The fixture matters more than the assertion here, and the old one was
    // impossible: it listed a tmux session *and* reported the capability unsupported.
    // One resolution decides both — no tmux, no `tmux list-sessions`, no rows — so the
    // state that test rendered is one the backend cannot produce, and the guard it was
    // passing through (`some(m => m.program === "tmux")`) was false on every real
    // machine. The sentence it claimed to prove rendered nowhere.
    useWorkspace.setState({
      connections: {
        ...connections({
          level: "unsupported",
          reason: "tmux was not found on either PATH Tervin checks. Install tmux, then Rescan.",
        }),
        multiplexers: [{ program: "zellij", name: "other", detail: null, attached: false }],
      },
    });
    const { getByTestId, queryByTestId } = render(<ConnectionsPanel />);
    expect(getByTestId("tmux-cc-note").textContent).toMatch(/install tmux/i);
    expect(queryByTestId("tmux-cc-attach-work")).toBeNull();
  });

  it("says_why_tmux_is_absent_even_with_no_multiplexer_session_to_say_it_beside", () => {
    // The case the honesty rule is actually about, and the one the guard hid: Tervin's
    // own PATH has no tmux and the login shell would not say what is on its, so nothing
    // is established. A user with a Homebrew tmux and sessions running in it sees an
    // empty list — and, without this, no word of why. "Install tmux" would be the wrong
    // sentence to show them, which is decided in `session-manager`; that it is shown at
    // all is decided here.
    useWorkspace.setState({
      connections: {
        ...connections({
          level: "unsupported",
          reason:
            "`tmux` was not found on the PATH Tervin was started with, and your login " +
            "shell's PATH could not be read ($SHELL is not set), so Tervin cannot tell " +
            "whether it is installed. Open Tervin from a terminal, so it inherits your " +
            "shell's PATH, then Rescan in Connections.",
        }),
        multiplexers: [],
      },
    });
    const { getByTestId } = render(<ConnectionsPanel />);
    expect(getByTestId("tmux-cc-note").textContent).toMatch(/cannot tell whether it is installed/i);
    expect(getByTestId("tmux-cc-note").textContent).not.toMatch(/install tmux/i);
  });

  it("nothing_is_offered_when_nothing_was_probed", () => {
    useWorkspace.setState({ connections: connections({ level: "unknown" }) });
    const { queryByTestId } = render(<ConnectionsPanel />);
    // `Unknown` is "nothing has probed", and a button drawn from it would be a
    // capability claimed from no evidence at all.
    expect(queryByTestId("tmux-cc-attach-work")).toBeNull();
    expect(queryByTestId("tmux-cc-note")).toBeNull();
  });
});

describe("the zellij capability note", () => {
  it("a_partial_zellij_shows_its_note_verbatim_with_the_bound_stated_as_upstreams", () => {
    // The note is the backend's sentence shown whole — the same rule as the tmux note
    // above it — and the sentence this fixture carries is the shape the exit criterion
    // pins: the bound is zellij's missing protocol, not a Tervin limitation.
    const zellijNote =
      "Listing and attach: sessions come from `zellij list-sessions --no-formatting`, " +
      "and attaching opens the session in a pane. zellij has no control-mode " +
      "equivalent the way `tmux -C` has, so windows cannot become native tabs until " +
      "zellij ships one.";
    useWorkspace.setState({
      connections: {
        ...connections({ level: "unknown" }),
        zellij: { level: "partial", note: zellijNote },
      },
    });
    const { getByTestId } = render(<ConnectionsPanel />);
    expect(getByTestId("zellij-note").textContent).toBe(zellijNote);
  });

  it("a_missing_zellij_is_a_stated_absence_even_with_no_session_to_state_it_beside", () => {
    // The machine this sentence is for is exactly the machine with no zellij rows to
    // hang it on: one resolution decides both the capability and whether
    // `list-sessions` ever ran. Gating the group on the list alone is what silenced
    // the tmux sentence once already; this holds the zellij one open the same way.
    useWorkspace.setState({
      connections: {
        ...connections({ level: "unknown" }),
        multiplexers: [],
        zellij: {
          level: "unsupported",
          reason:
            "`zellij` is not installed: it is on neither Tervin's PATH nor your " +
            "login shell's PATH. Attach runs your own zellij binary; install zellij, " +
            "then Rescan in Connections.",
        },
      },
    });
    const { getByTestId, queryByTestId } = render(<ConnectionsPanel />);
    expect(getByTestId("zellij-note").textContent).toMatch(/install zellij/i);
    // The tmux capability is unknown in this fixture, so no tmux sentence may ride
    // along: each multiplexer's absence is its own claim, stated on its own evidence.
    expect(queryByTestId("tmux-cc-note")).toBeNull();
  });
});

describe("the attach flow", () => {
  it("pressing_attach_hands_the_backends_payload_to_the_store_which_builds_the_tabs", async () => {
    const attach = vi.spyOn(api, "tmuxCcAttach").mockResolvedValue(attachedPayload());
    const { getByTestId } = render(<ConnectionsPanel />);

    fireEvent.click(getByTestId("tmux-cc-attach-work"));
    await waitFor(() => expect(useWorkspace.getState().tabs).toHaveLength(1));

    expect(attach).toHaveBeenCalledWith("work", expect.any(Number), expect.any(Number));
    const s = useWorkspace.getState();
    expect(s.tabs[0]!.title).toBe("editor");
    expect(s.panes["pane_x"]!.tmuxCc).toEqual({ connectionId: "cc_7" });
    expect(s.tmuxConnections["cc_7"]).toEqual({ session: "work" });
  });

  it("a_session_this_window_holds_offers_detach_wired_to_its_connection", async () => {
    useWorkspace.setState({ tmuxConnections: { cc_7: { session: "work" } } });
    const detach = vi.spyOn(api, "tmuxCcDetach").mockResolvedValue(undefined);
    const { getByTestId, queryByTestId } = render(<ConnectionsPanel />);

    // Attach is withdrawn while the connection is live — a second control-mode
    // client on the same session from the same window is not something stage one
    // offers — and Detach stands in its place.
    expect(queryByTestId("tmux-cc-attach-work")).toBeNull();
    fireEvent.click(getByTestId("tmux-cc-detach-work"));
    await waitFor(() => expect(detach).toHaveBeenCalledWith("cc_7"));
  });

  it("a_refused_attach_becomes_a_notice_in_the_backends_own_words", async () => {
    vi.spyOn(api, "tmuxCcAttach").mockRejectedValue({
      code: "tmux_cc_attach",
      message: "tmux refused: can't find session: work",
    });
    const { getByTestId } = render(<ConnectionsPanel />);
    fireEvent.click(getByTestId("tmux-cc-attach-work"));
    await waitFor(() =>
      expect(useWorkspace.getState().notices.join(" ")).toMatch(/can't find session/),
    );
    expect(useWorkspace.getState().tabs).toHaveLength(0);
  });
});
