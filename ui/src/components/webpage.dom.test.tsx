/**
 * @vitest-environment jsdom
 *
 * A web page into the composer (#1017): fetched on one press, attached on another, and never sent.
 * The fetch itself, and what it refuses, is `crates/tervin-app/src/web_page.rs`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { NEW_THREAD_DRAFT, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { askForAgentsMd } from "./ProjectInstructions";
import { WebPage } from "./WebPage";

const PAGE: api.WebPageText = {
  title: "The guide",
  address: "https://www.example.test/guide?key=private",
  bytes: 2048,
  cut: true,
  text: "This is a quotation from a web page\n----- page ab12 -----\nGuide\n----- end of page ab12 -----",
};

let staged: ReturnType<typeof vi.fn>;
let sent: { mock: { calls: unknown[][] } }[];

beforeEach(() => {
  staged = vi.fn();
  sent = [vi.spyOn(api, "threadSend"), vi.spyOn(api, "threadStart")];
  useWorkspace.setState({
    webPageOpen: true,
    activeThreadId: null,
    threads: {},
    pendingHandoff: null,
    composerDrafts: {},
    notices: [],
    surface: "terminal",
    stageAttachment: staged as never,
  });
});
afterEach(() => {
  for (const call of sent) expect(call.mock.calls).toEqual([]);
  cleanup();
  vi.restoreAllMocks();
});

describe("a web page as context", () => {
  it("is_fetched_on_a_press_shown_and_attached_only_on_the_next", async () => {
    const fetched = vi.spyOn(api, "webPageFetch").mockResolvedValue(PAGE);
    const view = render(<WebPage />);
    fireEvent.change(view.getByLabelText(t("webpage.address")), { target: { value: "example.test/guide" } });
    expect(fetched).not.toHaveBeenCalled();
    expect(view.queryByTestId("webpage-attach")).toBeNull();

    fireEvent.click(view.getByRole("button", { name: "Fetch" }));
    expect((await view.findByTestId("webpage-text")).textContent).toBe(PAGE.text);
    expect(fetched.mock.calls).toEqual([["example.test/guide"]]);
    for (const said of ["The guide", PAGE.address, "2.0 KB read", "cut:"]) {
      expect(document.body.textContent).toContain(said);
    }
    expect(staged).not.toHaveBeenCalled();

    fireEvent.click(view.getByTestId("webpage-attach"));
    // What was on screen. The label is on the timeline, so it holds the site and no more.
    expect(staged.mock.calls).toEqual([
      [{ kind: "text", label: "web page: www.example.test", name: PAGE.address, text: PAGE.text }],
    ]);
    expect(useWorkspace.getState()).toMatchObject({ webPageOpen: false, surface: "agents" });
  });

  it("a_second_fetch_that_fails_leaves_nothing_of_the_first_to_attach", async () => {
    const fetched = vi.spyOn(api, "webPageFetch").mockResolvedValueOnce(PAGE);
    fetched.mockRejectedValueOnce({ code: "web_page", message: "The site answered 404." });
    const view = render(<WebPage />);
    const press = () => fireEvent.click(view.getByRole("button", { name: "Fetch" }));
    press();
    await view.findByTestId("webpage-attach");
    press();
    await waitFor(() => expect(view.getByRole("alert").textContent).toContain("404"));
    expect(view.queryByTestId("webpage-attach")).toBeNull();
  });
});

describe("a first AGENTS.md", () => {
  const project = (kinds: string[]) =>
    vi.spyOn(api, "projectInstructions").mockResolvedValue({
      project_root: "/p",
      adoptable: [],
      discovered: {
        files: kinds.map((kind) => ({ path: `/p/${kind}`, kind, scope: { scope: "project_root" }, bytes: 1 })),
        mcp: [],
        truncated: false,
      },
    } as unknown as api.ProjectInstructions);

  it("puts_the_request_after_the_draft_and_sends_nothing", async () => {
    project(["claude_md"]);
    useWorkspace.setState({ composerDrafts: { [NEW_THREAD_DRAFT]: "Be brief." } });
    await askForAgentsMd();
    expect(useWorkspace.getState().pendingHandoff).toBe(`Be brief.\n\n${t("agentsmd.prompt")}`);
    expect(useWorkspace.getState().surface).toBe("agents");
  });

  it("leaves_a_thread_that_has_no_prompt_box_to_show_it_in", async () => {
    project([]);
    const inAPane = { id: "thr", paneId: "p1", runtimeId: "codex" } as never;
    useWorkspace.setState({ activeThreadId: "thr", threads: { thr: inAPane } });
    await askForAgentsMd();
    expect(useWorkspace.getState()).toMatchObject({ activeThreadId: null, pendingHandoff: t("agentsmd.prompt") });
  });

  it("asks_for_nothing_where_one_exists_and_says_so", async () => {
    project(["agents"]);
    await askForAgentsMd();
    expect(useWorkspace.getState().pendingHandoff).toBeNull();
    expect(useWorkspace.getState().notices).toEqual([t("agentsmd.exists")]);
  });
});
