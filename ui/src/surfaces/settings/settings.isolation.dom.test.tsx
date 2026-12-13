/**
 * @vitest-environment jsdom
 *
 * Settings, Isolation defaults (spec 008, T035 and T036 as this branch draws them): opening
 * the section reads docker without starting a container, every sentence is the probe's, and a
 * check that starts containers is sent only by a press.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as terminal from "../../components/TerminalPane";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { IsolationSection } from "./isolation";
import { buildLine, mountsLine, plainText } from "./useSettings";

/** The window's open project, as the store carries it. */
function openProject(root: string) {
  useWorkspace.setState((s) => ({
    environment: { ...(s.environment ?? {}), project_root: root } as api.ShellEnvironment,
    projectSwitches: s.projectSwitches + 1,
  }));
}

beforeEach(() => openProject("/projects/a"));

const partial = (note: string): api.CapabilityLevel => ({ level: "partial", note });

type Mount = api.ProjectIsolation["extra_mounts"][number];

function status(over: Partial<api.IsolationStatus> = {}): api.IsolationStatus {
  return {
    probe: {
      docker: { kind: "unproven", value: { reason: "the login shell has not been read" } },
      socket: null,
      destination_unmet: null,
      daemon: null,
      runtimes: [],
      requested_image: null,
      image: null,
      agent_in_image: null,
      agent: null,
      dockerfile_label: null,
      container: partial(
        "could not check whether docker is installed: the login shell has not been read",
      ),
      gvisor: partial(
        "could not check whether docker is installed: the login shell has not been read",
      ),
      checked_at: "2026-11-16T10:02:00Z",
    },
    observed: [],
    defaults: { state: "absent" },
    unconfirmed: [],
    dockerfile: null,
    ...over,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("IsolationSection", () => {
  it("the_docker_row_says_could_not_check_and_never_absent_for_an_unproven_docker", async () => {
    const probe = vi.spyOn(api, "isolationProbe").mockResolvedValue(status());
    vi.spyOn(api, "agentsOverview").mockRejectedValue(new Error("not in a test"));
    const view = render(<IsolationSection />);
    const row = await view.findByTestId("isolation-docker");
    expect(row.textContent).toContain("could not check whether docker is installed");
    expect(row.textContent).not.toMatch(/not installed|absent/);
    // Opening read docker once, and asked for no container.
    expect(probe.mock.calls).toEqual([[{ kind: "read" }]]);
  });

  it("the_image_row_says_no_image_set_until_one_was_inspected", async () => {
    vi.spyOn(api, "isolationProbe").mockResolvedValue(status());
    vi.spyOn(api, "agentsOverview").mockRejectedValue(new Error("not in a test"));
    const view = render(<IsolationSection />);
    expect((await view.findByTestId("isolation-image")).textContent).toContain(
      "No image set. Tervin ships none.",
    );
    cleanup();

    vi.spyOn(api, "isolationProbe").mockResolvedValue(
      status({
        defaults: {
          state: "read",
          defaults: {
            default_tier: "container",
            image: "tervin/project",
            image_id: "sha256:abc",
            image_source: "settings",
            consented_digest: null,
            extra_mounts: [],
          },
        },
      }),
    );
    const saved = render(<IsolationSection />);
    expect((await saved.findByTestId("isolation-image")).textContent).toContain(
      "tervin/project, pinned to sha256:abc",
    );
    expect(saved.getByTestId("isolation-tier").textContent).toContain("Saved: Container");
  });

  it("an_unreadable_defaults_file_is_said_and_never_drawn_as_nothing_saved", async () => {
    vi.spyOn(api, "isolationProbe").mockResolvedValue(
      status({ defaults: { state: "unusable", path: "/c/isolation.toml", reason: "not TOML" } }),
    );
    vi.spyOn(api, "agentsOverview").mockRejectedValue(new Error("not in a test"));
    const view = render(<IsolationSection />);
    const tier = await view.findByTestId("isolation-tier");
    expect(tier.textContent).toContain("/c/isolation.toml could not be read: not TOML");
    expect(tier.textContent).not.toContain("Nothing saved");
  });

  it("saving_sends_the_tier_and_tag_and_reads_docker_again_and_a_check_waits_for_a_press", async () => {
    const probe = vi.spyOn(api, "isolationProbe").mockResolvedValue(status());
    const save = vi.spyOn(api, "isolationDefaultsSave").mockResolvedValue({
      default_tier: "container",
      image: "tervin/project",
      image_id: "sha256:abc",
      image_source: "settings",
      consented_digest: null,
      extra_mounts: [],
    });
    vi.spyOn(api, "agentsOverview").mockRejectedValue(new Error("not in a test"));
    const view = render(<IsolationSection />);
    await view.findByTestId("isolation-tier");
    fireEvent.click(view.getByText("Container"));
    fireEvent.change(view.getByLabelText("Image tag"), { target: { value: "tervin/project" } });
    fireEvent.click(view.getByTestId("isolation-save-button"));
    await waitFor(() => expect(probe).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[0]![0]).toBe("/projects/a");
    expect(save.mock.calls[0]![1]).toMatchObject({
      defaultTier: "container",
      image: "tervin/project",
      imageSource: "settings",
    });
    expect(probe.mock.calls.every(([action]) => action.kind === "read")).toBe(true);
    // No profile chosen: the check is not offered, and says why.
    expect(view.queryByTestId("isolation-check-button")).toBeNull();
  });

  it("a_project_switch_empties_the_section_drops_the_earlier_reply_and_saves_for_the_project_now_shown", async () => {
    // The review's input: A saved Worktree, B saved gVisor and a mount, Settings left open
    // across the switch, then Save. A's reply is held until after B's has been drawn.
    const saved = (tier: api.Isolation, mounts: Mount[]): api.ProjectIsolation => ({
      default_tier: tier,
      image: null,
      image_id: null,
      image_source: null,
      consented_digest: null,
      extra_mounts: mounts,
    });
    const read = (tier: api.Isolation, mounts: Mount[]) =>
      status({ defaults: { state: "read", defaults: saved(tier, mounts) } });
    const bMount = { host: "/data/b", guest: "/data", mode: "ro" } as Mount;
    let answerA!: (answer: api.IsolationStatus) => void;
    const probe = vi
      .spyOn(api, "isolationProbe")
      .mockImplementationOnce(() => new Promise((resolve) => (answerA = resolve)))
      .mockResolvedValue(read("gvisor", [bMount]));
    const save = vi
      .spyOn(api, "isolationDefaultsSave")
      .mockResolvedValue(saved("gvisor", [bMount]));
    vi.spyOn(api, "agentsOverview").mockRejectedValue(new Error("not in a test"));
    const view = render(<IsolationSection />);
    expect(probe).toHaveBeenCalledTimes(1);

    act(() => openProject("/projects/b"));
    const tierRow = await view.findByTestId("isolation-tier");
    expect(tierRow.textContent).toContain("Saved: gVisor");

    // A's answer arrives late, and changes nothing that is drawn or saved.
    await act(async () => answerA(read("worktree", [])));
    expect(view.getByTestId("isolation-tier").textContent).toContain("Saved: gVisor");
    expect(view.getByTestId("isolation-tier").textContent).not.toContain("Saved: Worktree");

    fireEvent.click(view.getByTestId("isolation-save-button"));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const [expected, draft] = save.mock.calls[0]!;
    expect(expected).toBe("/projects/b");
    expect(draft).toMatchObject({ defaultTier: "gvisor", extraMounts: [bMount] });
  });

  it("the_section_draws_nothing_of_the_previous_project_while_the_next_one_is_read", async () => {
    vi.spyOn(api, "isolationProbe")
      .mockResolvedValueOnce(
        status({
          defaults: {
            state: "read",
            defaults: {
              default_tier: "container",
              image: "tervin/a",
              image_id: "sha256:a",
              image_source: "settings",
              consented_digest: null,
              extra_mounts: [],
            },
          },
        }),
      )
      .mockImplementation(() => new Promise(() => undefined));
    vi.spyOn(api, "agentsOverview").mockRejectedValue(new Error("not in a test"));
    const view = render(<IsolationSection />);
    expect((await view.findByTestId("isolation-image")).textContent).toContain("tervin/a");

    act(() => openProject("/projects/b"));
    expect(view.queryByTestId("isolation-image")).toBeNull();
    expect(view.queryByTestId("isolation-save-button")).toBeNull();
    expect(view.getByRole("status").textContent).toContain("Reading docker");
  });

  const DIGEST = "ab".repeat(32);
  const TEXT = "FROM alpine:3.20\nRUN echo one\n";
  const dockerfile = { state: "read", text: TEXT, digest: DIGEST } as const;
  const daemon = { server_version: "29.8.2", id: "d1" };

  /** One pane, focused, standing in `cwd`. */
  function pane(cwd: string, over: object = {}) {
    const id = "pane-1";
    useWorkspace.setState({
      panes: {
        [id]: { id, title: "Shell", cwd, threadId: null, exited: false, exitCode: null, bell: false, ...over },
      },
      tabs: [
        { id: "tab-1", title: "Tab", titlePinned: false, root: null, activePaneId: id, zoomedPaneId: null },
      ],
      activeTabId: "tab-1",
      surface: "settings",
    });
  }

  async function shown(over: Partial<api.IsolationStatus> = {}) {
    vi.spyOn(api, "isolationProbe").mockResolvedValue(status(over));
    vi.spyOn(api, "agentsOverview").mockRejectedValue(new Error("not in a test"));
    const view = render(<IsolationSection />);
    await view.findByTestId("isolation-tier");
    return view;
  }

  const saved = (over: Partial<api.ProjectIsolation>): api.IsolationStatus["defaults"] => ({
    state: "read",
    defaults: {
      default_tier: "container",
      image: null,
      image_id: null,
      image_source: null,
      consented_digest: null,
      extra_mounts: [],
      ...over,
    },
  });

  it("the_isolation_panel_draws_the_four_rows_the_design_names", async () => {
    const view = await shown();
    const rows = ["tier", "image", "mounts", "docker"].map((id) => view.getByTestId(`isolation-${id}`));
    expect(rows.map((row) => row.querySelector("span")!.textContent)).toEqual([
      "Default tier",
      "Container image",
      "Mounts",
      "docker and runsc",
    ]);
    for (const [i, row] of rows.slice(1).entries()) {
      expect(rows[i]!.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(view.queryByTestId("isolation-dockerfile")).toBeNull();
  });

  it("the_default_tier_reads_worktree_the_only_tier_this_build_launches_until_docker_was_observed", async () => {
    const said = "Worktree, the only tier a launch can use until docker answers.";
    expect((await shown()).getByTestId("isolation-tier").textContent).toContain(said);
    cleanup();
    const answered = await shown({ probe: { ...status().probe, daemon } });
    expect(answered.getByTestId("isolation-tier").textContent).not.toContain(said);
  });

  it("the_mounts_row_says_will_mount_before_any_container_has_launched", async () => {
    const run = (over: Partial<api.SealedRun>): api.SealedRun =>
      ({
        repo_root: "/projects/a",
        outcome: "ok",
        started_at: "2026-12-10T09:00:00Z",
        intent: JSON.stringify({
          kind: "task_launch",
          mounts: ["Mounted at its own path: /trees/one (read-write)"],
          isolation_detail: { image: "tervin/a" },
        }),
        ...over,
      }) as api.SealedRun;
    const ledger = vi.spyOn(api, "ledgerRecent").mockResolvedValue([
      run({ intent: "cargo test" }),
      run({ intent: "42" }),
      run({ outcome: "failed" }),
      run({ repo_root: "/projects/ab" }),
      run({ intent: JSON.stringify({ kind: "task_launch", mounts: ["Worktree: /trees/two"] }) }),
    ]);
    const before = await shown({
      defaults: saved({ extra_mounts: [{ host: "/data", guest: "/data", mode: "ro" }] }),
    });
    const row = before.getByTestId("isolation-mounts");
    await act(async () => {});
    expect(row.textContent).toContain("Will mount: the worktree, read-write; /data, read-only.");
    expect(row.textContent).not.toMatch(/launch at|Mounted/);
    cleanup();

    ledger.mockResolvedValue([run({})]);
    const after = await shown();
    await waitFor(() =>
      expect(after.getByTestId("isolation-mounts").textContent).toContain(
        "mounted: Mounted at its own path: /trees/one (read-write).",
      ),
    );
  });

  it("the_mounts_row_says_the_git_directory_is_not_mounted_only_when_no_extra_mount_could_hold_it", () => {
    expect(mountsLine(saved({}))).toContain("the repository's git directory included");
    const git = saved({ extra_mounts: [{ host: "/repos/shop/.git", guest: "/repos/shop/.git", mode: "rw" }] });
    expect(mountsLine(git)).not.toMatch(/git directory/);
  });

  it("a_literal_escape_in_the_file_reads_differently_from_a_character_written_out", () => {
    expect(plainText("<U+200B>")).not.toBe(plainText("\u200b"));
    expect(plainText("a<b <U+1")).toBe("a<b <U+003C>U+1");
  });

  it("build_image_types_nothing_for_a_path_a_shell_would_quote_differently", async () => {
    for (const root of ["/repos/O'Brien", "/repos/a\\b", "/repos/\u2019x"]) {
      expect(buildLine(root, DIGEST)).toBeNull();
    }
    const sent = vi.spyOn(terminal, "writeToPane").mockReturnValue("written");
    openProject("/projects/O'Brien");
    pane("/projects/O'Brien");
    const view = await shown({ dockerfile });
    fireEvent.click(view.getByTestId("isolation-build"));
    expect(sent).not.toHaveBeenCalled();
    expect(view.getByRole("alert").textContent).toContain("quote or a backslash");
  });

  it("build_image_fills_the_pane_with_the_build_line_and_sends_no_carriage_return", async () => {
    const sent = vi.spyOn(terminal, "writeToPane").mockReturnValue("written");
    pane("/projects/a");
    const view = await shown({ dockerfile });
    expect(view.getByTestId("isolation-dockerfile-text").textContent).toBe(TEXT);
    fireEvent.click(view.getByTestId("isolation-build"));
    expect(sent.mock.calls).toEqual([
      ["pane-1", `docker build --label org.tervin.dockerfile-sha256=${DIGEST} -t tervin/a /projects/a/.tervin`],
    ]);
    expect(sent.mock.calls[0]![1]).not.toMatch(/[\r\n]/);
    expect(useWorkspace.getState().surface).toBe("terminal");

    // A pane on another machine is given nothing: the file is not there.
    // The store follows a focused pane's directory, so the section may read again.
    act(() => pane("/projects/a", { remote: true }));
    fireEvent.click(await view.findByTestId("isolation-build"));
    expect(sent).toHaveBeenCalledTimes(1);
    expect(view.getByRole("alert").textContent).toContain("another machine");
    expect(useWorkspace.getState().surface).toBe("settings");
  });

  it("using_the_projects_dockerfile_saves_the_digest_of_the_text_that_was_shown", async () => {
    const save = vi.spyOn(api, "isolationDefaultsSave").mockResolvedValue({} as api.ProjectIsolation);
    const view = await shown({ dockerfile });
    // Nothing is consented to by opening the section, or by typing the same tag.
    fireEvent.change(view.getByLabelText("Image tag"), { target: { value: "tervin/a" } });
    fireEvent.click(view.getByTestId("isolation-save-button"));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![1]).toMatchObject({ imageSource: "settings", consentedDigest: null });

    await waitFor(() => view.getByTestId("isolation-save-button"));
    fireEvent.click(view.getByTestId("isolation-use"));
    expect(view.getByTestId("isolation-dockerfile").textContent).toContain(`consent to exactly the text below, SHA-256 ${DIGEST}`);
    fireEvent.click(view.getByTestId("isolation-save-button"));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]![1]).toMatchObject({
      image: "tervin/a",
      imageSource: "dockerfile",
      consentedDigest: DIGEST,
    });
  });

  it("a_dockerfile_is_shown_with_what_would_hide_its_words_written_out_or_with_why_it_is_not", async () => {
    const view = await shown({ dockerfile: { ...dockerfile, text: "FROM a\n# \u202eevil\u200b\r\tend" } });
    expect(view.getByTestId("isolation-dockerfile-text").textContent).toBe(
      "FROM a\n# <U+202E>evil<U+200B><U+000D>\tend",
    );
    cleanup();
    const unread = await shown({ dockerfile: { state: "unusable", reason: "Dockerfile points outside .tervin/" } });
    expect(unread.getByTestId("isolation-dockerfile").textContent).toContain("points outside .tervin/");
    expect(unread.queryByTestId("isolation-build")).toBeNull();
    expect(unread.queryByTestId("isolation-use")).toBeNull();
  });

  it("the_image_row_says_labelled_only_when_the_label_equals_the_consented_digest", async () => {
    const image = { tag: "tervin/a", digest: "sha256:abc" };
    const from = (label: string | null, over: Partial<api.ProjectIsolation> = {}) => ({
      probe: { ...status().probe, daemon, image, dockerfile_label: label },
      defaults: saved({
        image: "tervin/a",
        image_id: "sha256:abc",
        image_source: "dockerfile",
        consented_digest: DIGEST,
        ...over,
      }),
    });
    const said = async (over: Partial<api.IsolationStatus>) => {
      const text = (await shown(over)).getByTestId("isolation-image").textContent ?? "";
      cleanup();
      return text;
    };
    expect(await said(from(DIGEST))).toContain(" Labelled with the digest");
    expect(await said(from("cd".repeat(32)))).toContain("Not labelled with the digest");
    // No label read is also a timed-out inspection, and a probe of another image says nothing of this one.
    for (const over of [from(null), from(DIGEST, { image_id: "sha256:old" })]) {
      const text = await said(over);
      expect(text).toContain("Could not read whether it is labelled with the digest");
      expect(text).not.toMatch(/Not labelled/);
    }
    expect(await said(from(DIGEST, { image_source: "settings" }))).not.toMatch(/labelled/i);
    expect(await said(from(DIGEST))).not.toMatch(/built from/i);
  });
});
