/**
 * @vitest-environment jsdom
 *
 * Settings, Notifications: the notices already given, the sound, and the muted projects (#1011).
 *
 * What the host decides is held in Rust, by `past_notices.rs`, `notice_sound.rs` and
 * `tests/muted_notices.rs`; its answers are stood in for here. Nothing here makes a sound.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import * as api from "../../lib/api";
import { showPastNotices, useNoticeMutes } from "../../lib/noticemutes";
import { useWorkspace } from "../../lib/store";
import { NoticeSoundRows } from "./noticesound";
import { MutedProjects, PastNotices } from "./pastnotices";

const said = vi.fn();
const before = useWorkspace.getState();

beforeEach(() => {
  said.mockReset();
  useWorkspace.setState({ pushNotice: said });
  useNoticeMutes.setState({ projects: null, panes: [], past: 0 });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState(before, true);
});

const notice = (over: Partial<api.PastNotice>): api.PastNotice => ({
  id: 1,
  kind: "approval",
  title: "Approval needed",
  body: "rm -rf build",
  at: "2026-12-28T09:42:00Z",
  muted: false,
  ...over,
});

describe("past notices", () => {
  it("lists_every_kind_as_the_host_gave_it_and_says_which_was_muted_and_that_a_launch_starts_empty", async () => {
    vi.spyOn(api, "noticesPast").mockResolvedValue([
      notice({ id: 2, kind: "program", title: "make", body: "built", muted: true }),
      notice({}),
    ]);
    render(<PastNotices />);
    const rows = await screen.findAllByTestId("past-notice");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^makeProgram · muted · .*built$/),
      expect.stringMatching(/^Approval neededApproval · .*rm -rf build$/),
    ]);
    expect(document.body.textContent).toContain("starts empty at each launch");
  });

  it("a_press_opens_the_thread_and_says_so_where_there_is_nothing_to_go_to", async () => {
    vi.spyOn(api, "noticesPast").mockResolvedValue([notice({ id: 7 })]);
    const open = vi.spyOn(api, "noticeOpen").mockResolvedValue({ to: "pane" });
    const reveal = vi.fn(async () => true);
    const elsewhere = { id: "role_1", name: "Coder" } as never;
    useWorkspace.setState({ revealThread: reveal, agentsRoleFilter: elsewhere });
    render(<PastNotices />);
    const row = await screen.findByTestId("past-notice");

    fireEvent.click(row);
    await waitFor(() => expect(open).toHaveBeenCalledWith(7));
    expect(said).not.toHaveBeenCalled();

    open.mockResolvedValue({ to: "thread", id: "thr_1" });
    fireEvent.click(row);
    await waitFor(() => expect(reveal).toHaveBeenCalledWith("thr_1", "Back to past notices"));
    // A filter for another Role would hide what was opened.
    await waitFor(() => expect(useWorkspace.getState().agentsRoleFilter).toBeNull());
    expect(said).not.toHaveBeenCalled();

    open.mockResolvedValue({ to: "gone" });
    fireEvent.click(row);
    await waitFor(() => expect(said).toHaveBeenLastCalledWith("What that notice was about is not open any more."));

    open.mockResolvedValue({ to: "nowhere" });
    fireEvent.click(row);
    await waitFor(() => expect(said).toHaveBeenLastCalledWith("That notice was not about a pane or a Thread."));
  });

  it("the_palettes_row_opens_settings_with_the_keyboard_on_the_list", async () => {
    vi.spyOn(api, "noticesPast").mockResolvedValue([notice({})]);
    showPastNotices();
    expect(useWorkspace.getState().surface).toBe("settings");
    render(<PastNotices />);
    const list = await screen.findByTestId("past-notices");
    await waitFor(() => expect(document.activeElement).toBe(list));
  });
});

const SOUND: api.NoticeSound = { name: "default", volume: 100, system: ["Ping"], own: false, problem: null };

describe("the notice sound", () => {
  it("offers_no_volume_for_macoss_own_sound_which_tervin_cannot_set", async () => {
    vi.spyOn(api, "noticeSound").mockResolvedValue(SOUND);
    render(<NoticeSoundRows />);
    expect((await screen.findByTestId("notice-which")).textContent).toContain("macOS default");
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("saves_the_volume_when_the_slider_is_let_go_and_not_at_each_step", async () => {
    vi.spyOn(api, "noticeSound").mockResolvedValue({ ...SOUND, name: "Ping" });
    const save = vi
      .spyOn(api, "noticeSoundSave")
      .mockImplementation(async (sound) => ({ ...SOUND, ...sound }));
    render(<NoticeSoundRows />);
    const slider = await screen.findByRole("slider", { name: "Notice volume" });
    fireEvent.change(slider, { target: { value: "60" } });
    fireEvent.change(slider, { target: { value: "40" } });
    expect(save).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider);
    fireEvent.blur(slider);
    await waitFor(() => expect(slider.getAttribute("aria-valuetext")).toBe("40%"));
    expect(save.mock.calls).toEqual([[{ volume: 40 }]]);
  });

  it("says_why_a_chosen_file_cannot_be_played", async () => {
    const problem = "The file is not there. The Mac's alert sound is played in its place.";
    vi.spyOn(api, "noticeSound").mockResolvedValue({ ...SOUND, name: "own", problem });
    render(<NoticeSoundRows />);
    expect((await screen.findByRole("status")).textContent).toBe(problem);
    // What is heard in its place has no volume Tervin can set.
    expect(screen.queryByRole("slider")).toBeNull();
  });
});

describe("muted projects", () => {
  it("mutes_the_open_one_and_lets_a_named_one_through_again", async () => {
    const mute = vi.spyOn(api, "noticeProjectMute").mockResolvedValue({} as api.NoticeMutes);
    const unmute = vi.spyOn(api, "noticeProjectUnmute").mockResolvedValue({} as api.NoticeMutes);
    const now = vi
      .spyOn(api, "noticeMutes")
      .mockResolvedValue({ open: "/code/app", openMuted: true, muted: ["/code/app"] });
    vi.spyOn(api, "noticeMutedPanes").mockResolvedValue([]);
    useNoticeMutes.setState({ projects: { open: "/code/app", openMuted: false, muted: [] } });
    render(<MutedProjects />);
    const box = screen.getByTestId("muted-projects");
    expect(box.textContent).toContain("No project is muted.");

    fireEvent.click(within(box).getByRole("button", { name: "Mute app" }));
    const again = await within(box).findByRole("button", { name: "Unmute app" });
    expect(mute.mock.calls).toEqual([["/code/app"]]);
    expect(box.textContent).toContain("/code/app");
    expect(within(box).queryByRole("button", { name: "Mute app" })).toBeNull();

    now.mockResolvedValue({ open: "/code/app", openMuted: false, muted: [] });
    fireEvent.click(again);
    await waitFor(() => expect(box.textContent).toContain("No project is muted."));
    expect(unmute).toHaveBeenCalledWith("/code/app");
  });
});
