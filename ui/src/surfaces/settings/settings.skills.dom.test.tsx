/**
 * @vitest-environment jsdom
 *
 * Skills in Settings, Agent tools (spec 038, T010): every skill folder Tervin found, with where
 * it came from and which hosts are documented to read it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

const HOSTS: api.SkillHostDir[] = [
  { runtime_id: "claude-code", host: "Claude Code", scope: "user", dir: ".claude/skills", source: "https://code.claude.com/docs/en/skills", read: "2026-11-19" },
  { runtime_id: "claude-code", host: "Claude Code", scope: "project", dir: ".claude/skills", source: "https://code.claude.com/docs/en/skills", read: "2026-11-19" },
  { runtime_id: "codex", host: "Codex", scope: "user", dir: ".agents/skills", source: "https://developers.openai.com/codex/skills", read: "2026-11-19" },
  { runtime_id: "codex", host: "Codex", scope: "project", dir: ".agents/skills", source: "https://developers.openai.com/codex/skills", read: "2026-11-19" },
];

function skill(over: Partial<api.Skill>): api.Skill {
  return {
    name: "pdf",
    description: "Reads PDFs.",
    folder: "/home/a/.claude/skills/pdf",
    scope: "user",
    dir: ".claude/skills",
    read_by: ["claude-code"],
    files: [{ path: "SKILL.md", bytes: 120 }],
    script_count: 0,
    frontmatter: "name: pdf\ndescription: Reads PDFs.\n",
    digest: "ab",
    ...over,
  };
}

const searchedAll: api.SkillSearched[] = [
  { scope: "user", dir: "/home/a/.claude/skills", state: "read" },
  { scope: "project", dir: "/proj/.claude/skills", state: "absent" },
];

function view(over: Partial<api.DiscoveredSkills> = {}, project = "/proj"): api.SkillsView {
  return {
    discovered: {
      skills: [],
      problems: [],
      searched: searchedAll,
      project_digest: "00",
      project_whole: true,
      ...over,
    },
    hosts: HOSTS,
    project_root: project,
    project_key: project,
  };
}

beforeEach(() => {
  useWorkspace.setState({
    panes: {},
    tabs: [],
    notices: [],
    workspaceDirOpen: false,
    environment: { project_root: "/proj", project_key: "/proj" } as api.ShellEnvironment,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function open(answer: api.SkillsView) {
  const list = vi.spyOn(api, "skillsList").mockResolvedValue(answer);
  const page = render(<SettingsSurface />);
  fireEvent.click(page.getByTestId("settings-nav-agentSkills"));
  await act(async () => {});
  return { page, list };
}

const row = (name: string, at = 0) => screen.getAllByTestId(`skill-${name}`)[at]!.textContent ?? "";

describe("the skills Tervin found", () => {
  it("each_skill_row_says_which_host_or_project_it_came_from", async () => {
    await open(
      view({
        skills: [
          skill({}),
          skill({
            name: "review",
            description: "Reviews a diff.",
            folder: "/proj/.agents/skills/review",
            scope: "project",
            dir: ".agents/skills",
            read_by: ["codex"],
          }),
        ],
      }),
    );
    expect(row("pdf")).toContain("Reads PDFs.");
    expect(row("pdf")).toContain("Yours, in ~/.claude/skills");
    expect(row("pdf")).toContain("Claude Code");
    expect(row("pdf")).not.toContain("Codex");
    expect(row("review")).toContain("This project's, in .agents/skills");
    expect(row("review")).toContain("Codex");
    // Part C is not built, so a project's skill is offered nowhere and the row says so.
    expect(row("review")).toContain("Not offered on a Role");
  });

  it("a_problem_row_names_the_file_and_the_missing_field", async () => {
    await open(
      view({
        problems: [
          {
            path: "/home/a/.claude/skills/broken/SKILL.md",
            scope: "user",
            reason: "Its frontmatter has no `name`.",
          },
        ],
      }),
    );
    const problem = screen.getByTestId("skill-problem-0").textContent ?? "";
    expect(problem).toContain("/home/a/.claude/skills/broken/SKILL.md");
    expect(problem).toContain("no `name`");
    expect(screen.queryByTestId("skill-broken")).toBeNull();
  });

  it("two_rows_with_one_name_each_say_the_other_exists", async () => {
    await open(
      view({
        skills: [
          skill({}),
          skill({ folder: "/proj/.claude/skills/pdf", scope: "project" }),
        ],
      }),
    );
    expect(row("pdf", 0)).toContain("Another skill named pdf is in /proj/.claude/skills/pdf");
    expect(row("pdf", 1)).toContain("Another skill named pdf is in /home/a/.claude/skills/pdf");
    // Neither wins: no row says which one a host picks.
    expect(row("pdf", 0)).not.toMatch(/wins|preferred|overrides/i);
  });

  it("a_scripts_count_says_tervin_runs_none_of_them", async () => {
    await open(view({ skills: [skill({ script_count: 3 })] }));
    expect(row("pdf")).toContain("3 scripts. Tervin runs none of them.");
  });

  it("no_skill_found_names_the_directories_looked_in", async () => {
    await open(view());
    const empty = screen.getByTestId("skills-empty").textContent ?? "";
    expect(empty).toContain("No skill found.");
    const searched = screen.getByTestId("skills-searched").textContent ?? "";
    expect(searched).toContain("/home/a/.claude/skills");
    expect(searched).toContain("/proj/.claude/skills");
  });

  it("a_partial_list_says_it_is_partial", async () => {
    await open(
      view({
        skills: [skill({})],
        searched: [{ scope: "user", dir: "/home/a/.claude/skills", state: "partial" }],
      }),
    );
    expect(screen.getByTestId("skills-partial").textContent).toContain("This list is partial");
  });

  it("every_searched_state_is_drawn_inside_project_included", async () => {
    await open(
      view({
        searched: [
          { scope: "user", dir: "/h/a", state: "absent" },
          { scope: "user", dir: "/h/b", state: "read" },
          { scope: "user", dir: "/h/c", state: "partial" },
          { scope: "user", dir: "/h/d", state: "unreadable", detail: "permission denied" },
          { scope: "user", dir: "/h/e", state: "inside_project" },
        ],
      }),
    );
    const lines = [...screen.getByTestId("skills-searched").querySelectorAll("li")].map(
      (li) => li.textContent ?? "",
    );
    expect(lines).toHaveLength(5);
    for (const line of lines) expect(line).toMatch(/ · \S/);
    expect(lines[3]).toContain("permission denied");
    expect(lines[4]).toContain("inside this project");
  });

  it("a_list_read_for_another_project_is_not_drawn_as_this_ones", async () => {
    const { list } = await open(
      view({ skills: [skill({ scope: "project", folder: "/a/.claude/skills/pdf" })] }, "/a"),
    );
    expect(screen.queryByTestId("skill-pdf")).toBeNull();
    // The window moved to /b with the group open: it reads again, for /b.
    list.mockResolvedValue(view({ skills: [skill({ name: "review", scope: "project" })] }, "/b"));
    await act(async () => {
      useWorkspace.setState({
        environment: { project_root: "/b", project_key: "/b" } as api.ShellEnvironment,
      });
    });
    await act(async () => {});
    expect(list).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("skill-pdf")).toBeNull();
    expect(row("review")).toContain("This project's");
  });

  it("a_rows_frontmatter_and_folder_are_shown_as_written", async () => {
    // Diff review 7: a host-specific key such as allowed-tools is what a person needs to read.
    const front = "name: pdf\ndescription: Reads PDFs.\nallowed-tools: Bash(*)\n";
    const { page } = await open(view({ skills: [skill({ scope: "project", folder: "/proj/docs/pdf", dir: ".claude/skills", frontmatter: front })] }));
    const row = page.getByTestId("skill-pdf");
    expect(row.querySelector("pre")?.textContent).toBe(front);
    expect(row.textContent).toContain("/proj/docs/pdf");
  });
});
