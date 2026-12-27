import { expect, it, vi } from "vitest";
import { setInterfaceZoom } from "./api";

const setZoom = vi.hoisted(() => vi.fn<(z: number) => Promise<void>>());
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ setZoom }) }));

it("asks_for_one_size_at_a_time_and_a_refusal_leaves_the_one_in_force_known", async () => {
  setZoom.mockResolvedValue(undefined);
  await setInterfaceZoom(1);
  expect(setZoom).not.toHaveBeenCalled();

  // Refused, with the next already asked for: the window is at 1.5 and Tervin knows it.
  setZoom.mockRejectedValueOnce(new Error("no"));
  const refused = setInterfaceZoom(1.25);
  const taken = setInterfaceZoom(1.5);
  await expect(refused).rejects.toThrow("no");
  await taken;
  await setInterfaceZoom(1.5);
  await setInterfaceZoom(1);
  expect(setZoom.mock.calls).toEqual([[1.25], [1.5], [1]]);
});
