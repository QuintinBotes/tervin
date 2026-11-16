/**
 * @vitest-environment jsdom
 *
 * Settings, Isolation defaults (spec 008, T035 and T036 as this branch draws them): opening
 * the section reads docker without starting a container, every sentence is the probe's, and a
 * check that starts containers is sent only by a press.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { IsolationSection } from "./isolation";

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
});
