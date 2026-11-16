/**
 * @vitest-environment jsdom
 *
 * Settings, Isolation defaults (spec 008, T035 and T036 as this branch draws them): opening
 * the section reads docker without starting a container, every sentence is the probe's, and a
 * check that starts containers is sent only by a press.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { IsolationSection } from "./isolation";

const partial = (note: string): api.CapabilityLevel => ({ level: "partial", note });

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
    expect(save.mock.calls[0]![0]).toMatchObject({
      defaultTier: "container",
      image: "tervin/project",
      imageSource: "settings",
    });
    expect(probe.mock.calls.every(([action]) => action.kind === "read")).toBe(true);
    // No profile chosen: the check is not offered, and says why.
    expect(view.queryByTestId("isolation-check-button")).toBeNull();
  });
});
