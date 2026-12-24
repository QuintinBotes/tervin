/**
 * @vitest-environment jsdom
 *
 * Reviewers in Settings, Advanced (spec 043 T016): read from `reviewers.toml`, never edited here.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

const FILE = "/Users/x/Library/Application Support/tervin/reviewers.toml";

beforeEach(() => {
  useWorkspace.setState({ panes: {}, tabs: [], notices: [], workspaceDirOpen: false,
    environment: { project_root: "/proj", project_key: "/proj" } as api.ShellEnvironment });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function open(list: api.ReviewerList) {
  vi.spyOn(api, "reviewerList").mockResolvedValue(list);
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-reviewers"));
  await act(async () => {});
  return view;
}

describe("reviewers", () => {
  it("reviewers_are_listed_from_the_file_and_named_as_read_only", async () => {
    await open({ file: FILE, problem: null, reviewers: [{ name: "partner", command: ["/opt/bin/partner", "--json"] }],
      tools: [{ name: "lint", tool: "mcp__house__lint" }] });
    const panel = screen.getByTestId("settings-reviewers");
    expect(panel.textContent).toContain(`Read from ${FILE}. Tervin never writes this file; edit it yourself.`);
    expect(screen.getByText("partner")).toBeTruthy();
    expect(screen.getByText("/opt/bin/partner --json")).toBeTruthy();
    expect(screen.getByText("mcp__house__lint")).toBeTruthy();
    expect(panel.querySelector("input, textarea")).toBeNull();
  });

  it("a_file_that_was_not_read_says_why", async () => {
    await open({ file: FILE, problem: "Two reviewers are named \"a\".", reviewers: [], tools: [] });
    expect(within(screen.getByTestId("settings-reviewers")).getByRole("alert").textContent).toBe("Two reviewers are named \"a\".");
  });
});
