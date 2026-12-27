/**
 * @vitest-environment jsdom
 *
 * The picture behind the terminal (#995): the Settings row, a real pane's xterm and the layer
 * under it. jsdom decodes no picture, so its pixels are given here; that both renderers show one
 * is in `docs/PERFORMANCE.md`, measured in WebKit.
 */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { installBrowserGaps } from "../../app.harness";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { forgetTerminalPicture, terminalPicture } from "../../lib/terminalimage";
import { TerminalPane, paneObservability, paneRenderedColours } from "../../components/TerminalPane";
import { TerminalImage } from "./terminalimage";

const PANE = "pane_picture";
const INKS = {
  "--terminal": "#05070c",
  "--terminal-foreground": "#dbe4f5",
  "--terminal-muted": "#8a97b3",
};
let pixels: number[] = [];

beforeAll(installBrowserGaps);

beforeEach(() => {
  window.localStorage.setItem("tervin.renderer.force", "dom");
  for (const [name, value] of Object.entries(INKS)) document.documentElement.style.setProperty(name, value);
  pixels = [255, 255, 255, 255];
  vi.spyOn(api, "terminalImageChoose").mockReset().mockResolvedValue(new ArrayBuffer(8));
  vi.spyOn(api, "terminalImageKeep").mockReset().mockResolvedValue(undefined);
  vi.spyOn(api, "terminalImageRemove").mockReset().mockResolvedValue(undefined);
  vi.spyOn(api, "terminalImageRead").mockReset().mockResolvedValue(new ArrayBuffer(8));
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend_picture",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  } as Awaited<ReturnType<typeof api.ptySpawn>>);
  let made = 0;
  URL.createObjectURL = () => `blob:picture-${++made}`;
  URL.revokeObjectURL = () => {};
  HTMLImageElement.prototype.decode = async () => {};
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(1);
  vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockReturnValue(1);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: () => {},
    getImageData: () => ({ data: pixels }),
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob(["x"])));
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    notices: [],
    panes: {
      [PANE]: { id: PANE, title: "Shell", cwd: "/f", threadId: null, exited: false, exitCode: null, bell: false },
    },
  });
});

afterEach(() => {
  cleanup();
  forgetTerminalPicture();
  document.documentElement.removeAttribute("style");
  window.localStorage.clear();
  vi.restoreAllMocks();
});

const layer = () => screen.getByTestId("terminal-picture");
const slider = () => screen.queryByLabelText("Picture strength") as HTMLInputElement | null;
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

async function open() {
  render(
    <>
      <TerminalPane paneId={PANE} active onFocus={() => {}} />
      <TerminalImage />
    </>,
  );
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
}

it("no_picture_is_read_and_the_terminal_is_opaque_until_a_person_chooses_one", async () => {
  await open();
  expect(api.terminalImageRead).not.toHaveBeenCalled();
  expect(layer().hidden).toBe(true);
  expect(paneRenderedColours(PANE)!.background).toBe("#05070c");

  await press("Choose a picture");
  expect(api.terminalImageKeep).toHaveBeenCalledWith(true);
  await waitFor(() => expect(layer().hidden).toBe(false));
  expect(layer().style.backgroundImage).toMatch(/^url\("?blob:picture-/);
  expect(layer().style.opacity).toBe("0.1");
  expect(paneRenderedColours(PANE)!.background).toBe("#05070c00");

  await press("Remove the copy");
  expect(api.terminalImageRemove).toHaveBeenCalledOnce();
  await waitFor(() => expect(layer().hidden).toBe(true));
  expect(layer().style.backgroundImage).toBe("");
  expect(paneRenderedColours(PANE)!.background).toBe("#05070c");
});

it("neither_the_slider_nor_a_stored_number_goes_past_what_the_picture_allows", async () => {
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE, terminalImage: true, terminalImageStrength: 35 },
  });
  await open();
  await waitFor(() => expect(slider()).not.toBeNull());
  expect(slider()!.max).toBe("14");
  expect(slider()!.value).toBe("14");
  expect(layer().style.opacity).toBe("0.14");
});

it("a_picture_that_cannot_be_read_leaves_the_plain_terminal_and_settings_says_why", async () => {
  vi.mocked(api.terminalImageRead).mockRejectedValue({
    code: "terminal_image",
    message: "There is no picture in Tervin's folder.",
  });
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, terminalImage: true } });
  await open();
  await waitFor(() => expect(screen.getByText(/There is no picture in Tervin's folder/)).toBeTruthy());
  expect(slider()).toBeNull();
  expect(layer().hidden).toBe(true);
  expect(paneRenderedColours(PANE)!.background).toBe("#05070c");
});

it("a_picture_this_window_cannot_draw_is_not_kept_and_the_one_in_use_stays", async () => {
  await open();
  await press("Choose a picture");
  await waitFor(() => expect(layer().hidden).toBe(false));
  const before = layer().style.backgroundImage;
  vi.mocked(api.terminalImageKeep).mockClear();
  HTMLImageElement.prototype.decode = () => Promise.reject(new Error("EncodingError"));
  await press("Choose a picture");
  expect(api.terminalImageKeep).toHaveBeenCalledWith(false);
  expect(api.terminalImageKeep).not.toHaveBeenCalledWith(true);
  expect(JSON.stringify(useWorkspace.getState().notices)).toContain("damaged and cannot be drawn");
  expect(layer().style.backgroundImage).toBe(before);
});

it("a_read_that_ends_after_the_picture_was_removed_does_not_bring_it_back", async () => {
  let end = (_: ArrayBuffer) => {};
  vi.mocked(api.terminalImageRead).mockReturnValue(new Promise((done) => (end = done)));
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, terminalImage: true } });
  await open();
  expect(terminalPicture().status).toBe("loading");
  await press("Remove the copy");
  await act(async () => end(new ArrayBuffer(8)));
  expect(terminalPicture().status).toBe("none");
});

it("the_ground_does_not_fade_between_themes_under_a_picture", async () => {
  await open();
  const surface = () => layer().closest<HTMLElement>(".terminal-surface")!;
  expect(surface().style.transition).toBe("");
  await press("Choose a picture");
  await waitFor(() => expect(surface().style.transition).toBe("none"));
});

it("a_file_the_host_refuses_changes_nothing", async () => {
  vi.mocked(api.terminalImageChoose).mockRejectedValue({ code: "terminal_image", message: "x is not a PNG or JPEG picture." });
  await open();
  await press("Choose a picture");
  expect(useWorkspace.getState().appearance.terminalImage).toBe(false);
  expect(terminalPicture().status).toBe("none");
  expect(JSON.stringify(useWorkspace.getState().notices)).toContain("not a PNG or JPEG");
  // The dialog closed with nothing picked.
  vi.mocked(api.terminalImageChoose).mockResolvedValue(new ArrayBuffer(0));
  await press("Choose a picture");
  expect(useWorkspace.getState().appearance.terminalImage).toBe(false);
});
