/**
 * @vitest-environment jsdom
 *
 * What a Muse Thread says of the project's own files, and the sheet a person agrees on (spec 003
 * T031). The host's half, that the flag follows this answer and nothing else, is
 * `crates/tervin-app/tests/muse_trust.rs`.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

const FOLDER = "/p/tervin";
const file = (path: string, digest: string): api.MuseProjectFile => ({ path, link: null, bytes: 12, digest });

const FILES = [
  file(".agents/skills/a/SKILL.md", "a".repeat(64)),
  file(".mcp.json", "b".repeat(64)),
  file(".muse/hooks.json", "c".repeat(64)),
  { ...file("AGENTS.md", "d".repeat(64)), link: "docs/rules.md" },
];

const view = (over: Partial<api.MuseTrust> = {}): api.MuseTrust => ({
  root: `${FOLDER}/app`, repository: FOLDER, files: FILES, problems: [], digest: "e".repeat(64), agreeable: true,
  standing: "unasked", at: null, through: null, changed: [], added: [], removed: [], revision: 7,
  ...over,
});

/** A Muse Thread as the host reports one: the drift is a diagnostic in the host's words. */
function mount(trusted: boolean, diagnostics: unknown[] = []) {
  const info = {
    thread_id: "thr_m", profile_id: "p_muse", runtime_id: "muse", running: true,
    accepts_input: true, turn_active: false, capabilities: null, permissions: null, diagnostics,
    metadata: { hook_runs: [], modes: [], cwd: FOLDER, workspace_trusted: trusted },
  } as unknown as api.ThreadInfo;
  vi.spyOn(api, "threadInfo").mockResolvedValue(info);
  useWorkspace.setState({
    activeThreadId: "thr_m",
    threads: {
      thr_m: {
        id: "thr_m", profileId: "p_muse", runtimeId: "muse", title: "muse", state: "idle",
        events: [], capabilities: null, paneId: null, info,
        permissions: { mode: "ask", tervin_can_intercept: true, explanation: "Muse asks Tervin.", denials: [] },
      } as unknown as ThreadView,
    },
  });
  return render(<ThreadPanel />);
}

async function press(name: string) {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    threads: {}, activeThreadId: null, tabs: [], panes: {}, activeTabId: null,
    appearance: DEFAULT_APPEARANCE, agents: null, notices: [], pendingApprovals: [],
    stagedAttachments: [], composerDrafts: {}, queuedPrompts: {}, activeModel: "",
    activeEffort: "", activeMode: "", activeCwd: null,
  });
});

describe("a Muse Thread and the project's own files", () => {
  it("an_untrusted_muse_thread_says_project_skills_rules_and_hooks_not_loaded", () => {
    mount(false);
    expect(screen.getByTestId("muse-trust").textContent).toContain(
      "Muse's documentation says it then does not load the project's skills, rules, hooks and MCP servers.",
    );
    cleanup();
    // Started with the flag: how Tervin started it, and no claim that Muse loaded anything.
    mount(true);
    const said = screen.getByTestId("muse-trust").textContent!;
    expect(said).toContain("Tervin started this Thread with the project's files allowed");
    expect(said).not.toContain("without trust");
  });

  it("the_trust_sheet_lists_every_file_and_its_digest_before_consent", async () => {
    let arrive!: (now: api.MuseTrust) => void;
    const read = vi.spyOn(api, "museWorkspaceTrust").mockReturnValue(new Promise((r) => { arrive = r; }));
    const answer = vi.spyOn(api, "museWorkspaceTrustAnswer")
      .mockResolvedValue(view({ standing: "given", at: "2026-12-29T10:00:00Z", revision: 8 }));
    mount(false);
    // Read on a press, not for every Thread drawn.
    expect(read).not.toHaveBeenCalled();
    await press("Project files for Muse");
    expect(read).toHaveBeenCalledWith(FOLDER);
    // Nothing to agree to while the list is not there.
    expect(screen.queryByRole("button", { name: "Agree to these files" })).toBeNull();

    await act(async () => arrive(view()));
    const rows = screen.getAllByTestId("muse-trust-file").map((row) => row.textContent!);
    expect(rows).toHaveLength(FILES.length);
    FILES.forEach((f, i) => {
      expect(rows[i]).toContain(f.path);
      expect(rows[i]).toContain(f.digest);
    });
    expect(rows[1]).toContain("programs Muse can start");
    expect(rows[2]).toContain("programs Muse can run");
    expect(rows[3]).toContain("reached by a link; the file is docs/rules.md");
    const dialog = screen.getByRole("dialog").textContent!;
    expect(dialog).toContain("with your rights, and Tervin does not ask you before they act");
    // Which folder `AGENTS.md` is in, for a Muse that starts further down.
    expect(dialog).toContain(`Files are named from${FOLDER}`);
    expect(dialog).toContain("Muse publishes no full list of what it loads");

    // What is agreed to is the list that was on screen.
    await press("Agree to these files");
    expect(answer).toHaveBeenCalledWith(`${FOLDER}/app`, "e".repeat(64), 7);
    expect(screen.getByTestId("muse-trust-standing").textContent).toContain("You agreed to exactly these files");
    expect(screen.queryByRole("button", { name: "Agree to these files" })).toBeNull();

    answer.mockResolvedValue(view({ revision: 9 }));
    await press("Take my answer back");
    expect(answer).toHaveBeenLastCalledWith(`${FOLDER}/app`, null, 8);
    expect(screen.getByTestId("muse-trust-standing").textContent).toContain("You have not agreed");
  });

  it("a_stale_answer_names_what_changed_and_a_list_with_a_problem_offers_no_consent", async () => {
    vi.spyOn(api, "museWorkspaceTrust").mockResolvedValue(view({
      standing: "stale", at: "2026-12-29T10:00:00Z", agreeable: false,
      problems: [".agents/x leads out of the project."],
      changed: [".mcp.json"], added: ["AGENTS.md"], removed: ["CLAUDE.md"],
    }));
    mount(false);
    await press("Project files for Muse");
    const said = screen.getByTestId("muse-trust-standing").textContent!;
    for (const line of ["your answer does not count", "Changed: .mcp.json", "Added: AGENTS.md", "Removed: CLAUDE.md"]) {
      expect(said).toContain(line);
    }
    expect(screen.getByTestId("muse-trust-problems").textContent).toContain("leads out of the project");
    expect(screen.queryByRole("button", { name: "Agree to these files" })).toBeNull();
  });

  it("a_refused_answer_leaves_no_list_to_agree_to_until_it_is_read_again", async () => {
    vi.spyOn(api, "museWorkspaceTrust").mockResolvedValue(view());
    vi.spyOn(api, "museWorkspaceTrustAnswer").mockRejectedValue({ code: "consent_stale", message: "The files changed after you read the list." });
    mount(false);
    await press("Project files for Muse");
    await press("Agree to these files");
    expect(screen.getByRole("alert").textContent).toContain("The files changed after you read the list.");
    expect(screen.queryByTestId("muse-trust-file")).toBeNull();
    expect(screen.queryByRole("button", { name: "Agree to these files" })).toBeNull();
    await press("Read the files again");
    expect(screen.getAllByTestId("muse-trust-file")).toHaveLength(FILES.length);
  });

  it("the_composer_offers_the_sheet_for_the_folder_a_muse_thread_would_start_in", async () => {
    const read = vi.spyOn(api, "museWorkspaceTrust").mockResolvedValue(view());
    const profile = (id: string, runtime_id: string) => ({ id, name: id, runtime_id, binary: runtime_id, args: [], env: {} });
    useWorkspace.setState({
      agents: {
        profiles: [profile("p_codex", "codex"), profile("p_muse", "muse")], launch_options: {}, installations: [],
      } as unknown as api.AgentsOverview,
      activeProfileId: "p_codex",
      activeCwd: FOLDER,
    });
    render(<ThreadPanel />);
    expect(screen.queryByTestId("muse-trust")).toBeNull();
    act(() => useWorkspace.setState({ activeProfileId: "p_muse" }));
    await press("Project files for Muse");
    expect(read).toHaveBeenCalledWith(FOLDER);
  });

  it("a_schema_drift_line_names_installed_and_tested", () => {
    // `InitializeResult::drift`'s own words, as `protocol.rs` tests them.
    const { container } = mount(false, [{
      severity: "warning", message: "version 1.5.6 differs from the tested 1.5.5", code: null, at: "2026-12-29T10:00:00Z",
    }]);
    expect(container.textContent).toContain("version 1.5.6 differs from the tested 1.5.5");
  });
});
