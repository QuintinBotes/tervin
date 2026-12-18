/**
 * @vitest-environment jsdom
 *
 * A Thread's skills (spec 038, T016): the skills found where this Thread's host is documented
 * to look, and how Tervin knows each. "Reported by the host" is said only for a name the host's
 * own session report carried (T014), and at the level of the name: a report names no folder.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

const HOSTS: api.SkillHostDir[] = [
  { runtime_id: "claude-code", host: "Claude Code", scope: "user", dir: ".claude/skills", source: "s", read: "2026-11-19" },
  { runtime_id: "codex", host: "Codex", scope: "user", dir: ".agents/skills", source: "s", read: "2026-11-19" },
];

function skill(name: string, dir: string, read_by: string[], folder = `/h/${dir}/${name}`): api.Skill {
  return {
    name,
    description: `The ${name} skill.`,
    folder,
    scope: "user",
    dir,
    read_by,
    files: [],
    script_count: 0,
    frontmatter: "",
    digest: "",
  };
}

const VIEW: api.SkillsView = {
  discovered: {
    skills: [
      skill("pdf", ".claude/skills", ["claude-code"]),
      skill("review", ".claude/skills", ["claude-code"]),
      skill("review", ".claude/skills", ["claude-code"], "/p/.claude/skills/review"),
      skill("deploy", ".agents/skills", ["codex"]),
    ],
    problems: [],
    searched: [],
    project_digest: "",
    project_whole: true,
  },
  hosts: HOSTS,
  project_root: "/p",
  project_key: "/p",
};

function mount(runtimeId: string, reported: string[] = [], cwd = "/p", view = VIEW) {
  const threadInfo = {
    thread_id: "thr_s",
    profile_id: "p",
    runtime_id: runtimeId,
    running: true,
    accepts_input: true,
    turn_active: false,
    capabilities: null,
    metadata: { hook_runs: [], modes: [], tervin_hook_events: [], skills: reported, cwd },
    permissions: null,
    diagnostics: [],
  } as unknown as api.ThreadInfo;
  vi.spyOn(api, "threadInfo").mockResolvedValue(threadInfo);
  const list = vi.spyOn(api, "skillsList").mockResolvedValue(view);
  useWorkspace.setState({
    activeThreadId: "thr_s",
    environment: { project_root: "/p", project_key: "/p" } as api.ShellEnvironment,
    threads: {
      thr_s: {
        id: "thr_s",
        profileId: "p",
        runtimeId,
        title: "skills",
        state: "idle",
        events: [],
        capabilities: null,
        permissions: {
          mode: "auto",
          tervin_can_intercept: true,
          explanation: "gated",
          denials: [],
        },
        paneId: null,
        info: threadInfo,
      } as unknown as ThreadView,
    },
  });
  render(<ThreadPanel />);
  return list;
}

async function openSkills() {
  await act(async () => {
    fireEvent.click(screen.getByTestId("thread-skills-toggle"));
  });
}

const rowFor = (name: string) =>
  screen.getAllByTestId("thread-skill").filter((el) => el.textContent?.startsWith(name));

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    threads: {},
    activeThreadId: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    composerDrafts: {},
    queuedPrompts: {},
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
  });
});

describe("a Thread's skills", () => {
  it("a_thread_outside_the_open_project_is_not_matched_against_its_project_skills", async () => {
    // Diff review 6: the list is read in the open project, and this Thread runs in a
    // worktree from its base, so the project's folders there are not this Thread's.
    const inProject = { ...skill("plan", ".claude/skills", ["claude-code"], "/p/.claude/skills/plan"), scope: "project" as const };
    mount("claude-code", [], "/worktrees/thr_s", {
      ...VIEW,
      discovered: { ...VIEW.discovered, skills: [...VIEW.discovered.skills, inProject] },
    });
    await openSkills();
    expect(rowFor("plan")).toEqual([]);
    expect(rowFor("pdf")[0]!.textContent).toContain("found on disk");
    expect(screen.getByTestId("thread-skills").textContent).toContain("not this Thread's folder");
  });

  it("a_failed_read_is_asked_again_on_the_next_open", async () => {
    const list = mount("claude-code");
    list.mockRejectedValueOnce(new Error("busy"));
    await openSkills();
    expect(screen.getByTestId("thread-skills").textContent).toContain("could not be read");
    await openSkills();
    await openSkills();
    expect(list).toHaveBeenCalledTimes(2);
    expect(rowFor("pdf")[0]!.textContent).toContain("found on disk");
  });

  it("a_threads_inspector_lists_skills_its_host_can_load_and_says_how_tervin_knows", async () => {
    const list = mount("claude-code", ["pdf", "review", "simplify"]);
    // Read on a press, not on every Thread drawn.
    expect(list).not.toHaveBeenCalled();
    await openSkills();
    expect(list).toHaveBeenCalledTimes(1);

    expect(rowFor("pdf")[0]!.textContent).toContain("reported by the host");
    // Two folders of one name: the report names the name, never which folder.
    expect(rowFor("review")[0]!.textContent).toContain("2 folders");
    expect(rowFor("review")[0]!.textContent).toContain("which one, it did not say");
    // A name the host reported that Tervin found nowhere: the host's own, a bundled one.
    expect(rowFor("simplify")[0]!.textContent).toContain("not found on disk");
    // Codex's directory is not one Claude Code reads.
    expect(rowFor("deploy")[0]!.textContent).toContain("not in a directory this host reads");
  });

  it("a_skill_the_host_did_not_report_is_found_on_disk_only", async () => {
    mount("claude-code");
    await openSkills();
    expect(rowFor("pdf")[0]!.textContent).toContain("found on disk");
    expect(rowFor("pdf")[0]!.textContent).not.toContain("reported by the host");
  });

  it("a_host_with_no_row_claims_no_skill", async () => {
    mount("some-acp-agent");
    await openSkills();
    expect(screen.queryAllByTestId("thread-skill")).toHaveLength(0);
    expect(screen.getByTestId("thread-skills").textContent).toContain(
      "Tervin has not confirmed where this host loads skills from",
    );
  });
});
