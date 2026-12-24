/**
 * 50, 500 and 2,000 finished commands in one pane, in the real window (spec 049 T007, T034).
 *
 * A measurement, and it asserts nothing about the figures. It fails if the pane draws a number
 * of cards other than the one asked for, or if the screen is locked, because WebKit services no
 * animation frame for a locked session. `docs/PERFORMANCE.md` is where a figure goes.
 *
 * It runs only when asked for, on an idle machine:
 *
 *   TERVIN_E2E_CARDS=1 pnpm e2e:spec -- tests/e2e/cards-scale.e2e.ts
 *
 * What it does not read: paint and composite time, which WKWebView does not give a page, and the
 * time from a key to its glyph. The frames while typing say whether the cards delay a frame.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { appPid, appWebkitPids, artifactDir, profileHome } from "./app";
import { waitForWorkspace } from "./ipc";
import { openScratchPane, openTerminalSurface, runInNamedPane, typeInNamedPane } from "./pane";
import { residentProcesses } from "./renderer-comparison";
import { headCommit, screenIsLocked, spread } from "./well";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
/** The spike's populations; the last is `MAX_PANE_CARDS`, past which the oldest cards leave. */
const POPULATIONS = [50, 500, 2_000];
/** The spike's card: sixty lines of real styled output. */
const LINES = 60;
/** Lines sent at once. Small, because a shell that is still running a command reads none of them. */
const BATCH = 20;

const drawnIn = (pane: string) =>
  browser.execute((id) => document.querySelectorAll(`[data-pane="${id}"] .history-column > article`).length, pane);

/** Frame gaps as the figures a table holds. */
const summary = (gaps: number[]) => {
  const { runs, median, range } = spread(gaps);
  const p95 = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length * 0.95)];
  return { frames: runs, medianMs: median, p95Ms: p95, worstMs: range[1] };
};

interface Scrolled {
  layoutMs: number;
  height: number;
  gaps: number[];
  /** How far the column went and how far it could have gone; a pane that jumped shows here. */
  reached: number;
  end: number;
}

/**
 * Lay the whole column out from nothing, then scroll it end to end at 300px a frame.
 *
 * Started in the page and polled for: 2,000 cards take over thirty seconds, which is past the
 * driver's bound on one script, and a script it sends again scrolls beside the first.
 */
const layoutAndScroll = async (pane: string, visibility: "visible" | "auto") => {
  await browser.execute(
    (id: string, value: string) => {
      const w = window as unknown as { __scrolled: Scrolled | null };
      w.__scrolled = null;
      const column = document.querySelector<HTMLElement>(`[data-pane="${id}"] .history-column`)!;
      const style = document.createElement("style");
      style.textContent = `.history-column > article { content-visibility: ${value}; contain-intrinsic-size: auto 220px; }`;
      document.head.append(style);
      column.style.display = "none";
      void column.offsetHeight;
      const from = performance.now();
      column.style.display = "";
      const height = column.scrollHeight;
      const layoutMs = performance.now() - from;
      const gaps: number[] = [];
      let last = 0;
      let at = 0;
      const step = (now: number) => {
        if (last > 0) gaps.push(now - last);
        last = now;
        at += 300;
        column.scrollTop = at;
        const end = column.scrollHeight - column.clientHeight;
        if (at < end) requestAnimationFrame(step);
        else {
          w.__scrolled = { layoutMs, height, gaps, reached: column.scrollTop, end };
          style.remove();
        }
      };
      // The pane follows its last card when the column comes back, so the top is taken after that.
      setTimeout(() => {
        column.scrollTop = 0;
        requestAnimationFrame(step);
      }, 500);
    },
    pane,
    visibility,
  );
  let read: Scrolled | null = null;
  await browser.waitUntil(
    async () => (read = await browser.execute(() => (window as unknown as { __scrolled: Scrolled | null }).__scrolled)) !== null,
    { timeout: 120_000, interval: 1_000, timeoutMsg: "the column never reached its end" },
  );
  const { gaps, ...rest } = read as unknown as Scrolled;
  return { ...rest, scroll: summary(gaps) };
};

const framesWhileTyping = async (pane: string) => {
  await browser.execute(() => {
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
  for (const key of "the quick brown fox jumps over the lazy dog and back again") {
    await typeInNamedPane(pane, key);
    // A fast typist's pace, so the reading is a few hundred frames and not one burst.
    await browser.pause(80);
  }
  const gaps = await browser.execute(() => {
    const w = window as unknown as { __gaps: number[] | null };
    const read = w.__gaps ?? [];
    w.__gaps = null;
    return read;
  });
  // ^U: the next population's first command starts on an empty line.
  await typeInNamedPane(pane, "\u0015");
  return summary(gaps);
};

(process.env.TERVIN_E2E_CARDS === "1" ? describe : describe.skip)("Finished commands at scale", () => {
  let pane = "";
  let sent = 0;

  before(async () => {
    if (screenIsLocked() !== false) throw new Error("the screen is locked, so no frame would be drawn");
    const styled = (file: string, args: string[]) => {
      const out = execFileSync(file, args, { cwd: repoRoot, encoding: "utf8", maxBuffer: 64 << 20, env: { ...process.env, CLICOLOR_FORCE: "1" } });
      return `${out.split("\n").slice(0, LINES).join("\n")}\u001b[0m\n`;
    };
    fs.writeFileSync(path.join(profileHome(), "card0"), styled("/bin/ls", ["-lG", "/usr/bin"]));
    fs.writeFileSync(path.join(profileHome(), "card1"), styled("/usr/bin/git", ["log", "-p", "--color=always", "-n", "20", "--", "ui/src"]));
    await waitForWorkspace();
    await openTerminalSurface();
    pane = await openScratchPane();
    await runInNamedPane(pane, `card() { cat '${profileHome()}/card'$1; }`);
    sent = 1;
    await browser.waitUntil(async () => (await drawnIn(pane)) === sent, { timeout: 40_000, timeoutMsg: "the first command drew no card" });
  });

  for (const population of POPULATIONS) {
    it(`draws_${population}_cards_and_records_their_layout_scroll_and_memory`, async () => {
      const from = performance.now();
      const first = sent;
      while (sent < population) {
        const count = Math.min(BATCH, population - sent);
        await runInNamedPane(pane, Array.from({ length: count }, (_, i) => `card ${(sent + i) % 2}`).join("\n"));
        sent += count;
        let drawn = 0;
        await browser
          .waitUntil(async () => (drawn = await drawnIn(pane)) === sent, { timeout: 60_000 })
          .catch(() => {
            throw new Error(`the pane was given ${sent} commands and draws ${drawn} cards`);
          });
      }
      const arrivalMs = performance.now() - from;
      const pid = appPid();
      const reading = {
        population,
        drawn: await drawnIn(pane),
        // The shell, the store and the window together, for each command.
        arrivalMsPerCommand: arrivalMs / (population - first),
        folded: await layoutAndScroll(pane, "visible"),
        contentVisibilityAuto: await layoutAndScroll(pane, "auto"),
        typing: await framesWhileTyping(pane),
        processes: residentProcesses([...(pid === null ? [] : [pid]), ...appWebkitPids()]),
        locked: screenIsLocked(),
        loadAverage: os.loadavg(),
        cpu: os.cpus()[0]?.model,
        darwin: os.release(),
        commit: headCommit(),
      };
      fs.mkdirSync(artifactDir, { recursive: true });
      fs.writeFileSync(path.join(artifactDir, `cards-scale-${population}.json`), `${JSON.stringify(reading, null, 2)}\n`);
      console.log(`[e2e] cards-scale ${JSON.stringify(reading)}`);
      expect(reading.drawn).toBe(population);
      expect(reading.locked).toBe(false);
    });
  }
});
