/**
 * Which port a run drives its window on.
 *
 * Two runs on one port drive one another's window, and a scenario is then green or red for
 * the other branch (#424). The config is loaded as a worker loads it, because the launcher
 * clears the last run's artefacts as it loads.
 */
import net from "node:net";
import os from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** The port a config loaded with `set` in its environment leaves there. */
async function portOf(set: string | undefined): Promise<string | undefined> {
  vi.stubEnv("WDIO_WORKER_ID", "0-0");
  vi.stubEnv("TERVIN_E2E_HOME", os.tmpdir());
  vi.stubEnv("TAURI_WEBDRIVER_PORT", set);
  vi.resetModules();
  await import("./wdio.conf");
  return process.env.TAURI_WEBDRIVER_PORT;
}

describe("the port a run drives its window on", () => {
  it("is_its_own_and_not_the_one_another_run_holds", async () => {
    const first = Number(await portOf(undefined));
    expect(first).toBeGreaterThan(0);
    expect(first).not.toBe(4445);
    const held = net.createServer();
    await new Promise<void>((ready) => held.listen(first, "127.0.0.1", ready));
    expect(Number(await portOf(undefined))).not.toBe(first);
    await new Promise((closed) => held.close(closed));
  });

  it("is_the_one_set_by_hand", async () => {
    expect(await portOf("4465")).toBe("4465");
  });
});
