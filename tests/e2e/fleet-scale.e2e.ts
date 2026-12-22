/**
 * The Graph surface at 200 and 500 nodes, in the real window (spec 010 T049).
 *
 * A measurement, and it asserts nothing about the figures: it records the gaps between animation
 * frames over a five second drag and over 4x playback, and fails only if the window draws fewer
 * nodes than it was given. `docs/PERFORMANCE.md` is where a figure goes, with the machine's load.
 *
 * It runs only when asked for, on an idle machine:
 *
 *   TERVIN_E2E_FLEET=1 pnpm e2e:spec -- tests/e2e/fleet-scale.e2e.ts
 *
 * The nodes are fifty finished Threads and their tool calls in the Trace view. Not five hundred
 * Threads: the window reads back the sixty newest at launch, so a seeded fleet of Threads alone
 * never draws more than sixty nodes however many rows the table holds.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Key } from "webdriverio";
import { artifactDir, profileHome, relaunchApp } from "./app";
import { workspaceDb } from "./fixture";
import { waitForWorkspace } from "./ipc";

const SEED = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fleet-seed.sql");
const FORGET = "DELETE FROM events WHERE thread_id LIKE 'fleet_%'; DELETE FROM threads WHERE id LIKE 'fleet_%';";
const THREADS = 50;
/** Long enough for a few hundred frames, and T049's own figure. */
const DRAG_MS = 5_000;

const sql = (input: string) =>
  execFileSync("/usr/bin/sqlite3", ["-bail", "-cmd", ".timeout 10000", workspaceDb(profileHome())], { input });

/** Keep the gap before every animation frame until `readGaps`. */
const recordGaps = () =>
  browser.execute(() => {
    const w = window as unknown as { __gaps: number[] | null };
    const gaps: number[] = [];
    w.__gaps = gaps;
    let last = performance.now();
    const frame = (now: number) => {
      if (w.__gaps !== gaps) return;
      gaps.push(now - last);
      last = now;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });

const readGaps = async () => {
  const gaps = await browser.execute(() => {
    const w = window as unknown as { __gaps: number[] | null };
    const read = w.__gaps ?? [];
    w.__gaps = null;
    return read;
  });
  const sorted = [...gaps].sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? null;
  return { frames: sorted.length, medianMs: at(0.5), p95Ms: at(0.95), worstMs: at(1) };
};

(process.env.TERVIN_E2E_FLEET === "1" ? describe : describe.skip)("The orchestration graph at scale", () => {
  after(async () => {
    sql(FORGET);
    await relaunchApp();
    await waitForWorkspace();
  });

  for (const nodes of [200, 500]) {
    it(`draws_all_${nodes}_nodes_and_records_the_frames_of_a_drag_and_of_playback`, async () => {
      const calls = nodes / THREADS - 1;
      sql(
        `${FORGET} CREATE TEMP TABLE fleet(threads, calls); INSERT INTO temp.fleet VALUES (${THREADS}, ${calls});\n` +
          fs.readFileSync(SEED, "utf8"),
      );
      await relaunchApp();
      await waitForWorkspace();

      await browser.keys([Key.Command, "k"]);
      const input = $('[data-testid="palette-input"]');
      await input.waitForDisplayed({ timeout: 20_000, timeoutMsg: "⌘K did not open the palette" });
      await input.setValue("Graph surface");
      await browser.waitUntil(
        async () =>
          (await $('[data-testid="palette-result"][data-selected="true"], [data-testid="palette-result"][aria-selected="true"]').getText())
            .includes("Graph"),
        { timeout: 15_000, timeoutMsg: "the palette did not put the Graph surface first" },
      );
      await browser.keys([Key.Enter]);
      await $('[data-testid="graph-surface"]').waitForDisplayed({ timeout: 20_000 });
      await $('[data-testid="dock-view"]').$("button=Trace").click();

      let drawn = 0;
      await browser
        .waitUntil(
          async () => {
            drawn = await browser.execute(
              () => document.querySelectorAll('[data-testid="graph-surface"] [data-slot="graph-node"]').length,
            );
            return drawn >= nodes;
          },
          { timeout: 60_000 },
        )
        .catch(() => {
          throw new Error(`the Agents view was given ${nodes} nodes and drew ${drawn}`);
        });

      // Dispatched in the page, one move a frame: a driver's own pointer moves arrive at the
      // driver's pace, and the gaps would be about the round trips.
      await recordGaps();
      await browser.executeAsync((ms: number, done: () => void) => {
        const svg = document.querySelector('[data-testid="graph-surface"] [data-slot="graph-canvas"]')!;
        const box = svg.getBoundingClientRect();
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        const send = (target: EventTarget, type: string, dx: number) =>
          target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x + dx, clientY: y + dx / 3 }));
        send(svg, "pointerdown", 0);
        const start = performance.now();
        const move = (now: number) => {
          if (now - start > ms) {
            send(window, "pointerup", 0);
            done();
            return;
          }
          send(window, "pointermove", 200 * Math.sin((now - start) / 400));
          requestAnimationFrame(move);
        };
        requestAnimationFrame(move);
      }, DRAG_MS);
      const drag = await readGaps();

      const track = $('[data-slot="dock-track"]');
      await track.$('button[aria-label^="Playback speed, 1 "]').click();
      await track.$('button[aria-label^="Playback speed, 2 "]').click();
      await track.$('button[aria-label^="Playback speed, 4 "]').waitForExist();
      // Playback from the present starts at the track's beginning and stops at its end.
      await recordGaps();
      await track.$('button[aria-label="Play"]').click();
      await track.$('button[aria-label="Pause"]').waitForExist({ timeout: 10_000 });
      await track.$('button[aria-label="Play"]').waitForExist({ timeout: 120_000, timeoutMsg: "playback never reached the end" });
      const playback = await readGaps();

      const reading = { nodes, drawn, drag, playback, loadAverage: os.loadavg(), cpu: os.cpus()[0]?.model, macos: os.release() };
      fs.mkdirSync(artifactDir, { recursive: true });
      fs.writeFileSync(path.join(artifactDir, `fleet-scale-${nodes}.json`), `${JSON.stringify(reading, null, 2)}\n`);
      console.log(`[e2e] fleet-scale ${JSON.stringify(reading)}`);
      expect(drawn).toBeGreaterThanOrEqual(nodes);
    });
  }
});
