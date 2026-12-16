// Feeds the pane's whole history to one headless xterm.js (the window that never
// detached) and a reattach payload to another, then compares them cell by cell:
// the screen on display, the cursor, and after vim quits, the primary screen and
// its scrollback. Usage: node compare.mjs <dir with the spike's .bin files>
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(process.env.XTERM_HEADLESS ?? import.meta.url);
const { Terminal } = require("@xterm/headless");

const dir = process.argv[2];
const COLS = 120, ROWS = 40, SCROLLBACK = 10_000;
const fresh = () => new Terminal({ cols: COLS, rows: ROWS, scrollback: SCROLLBACK, allowProposedApi: true });
const write = (t, bytes) => new Promise((done) => t.write(bytes, done));

// xterm.js keeps `34` (16-colour mode) apart from `38;5;4` (256-colour mode) for one
// palette entry. They paint alike except under drawBoldTextInBrightColors, so the
// strict comparison keeps them apart and the loose one counts them as one.
const PALETTE = 0x1000000, P256 = 0x2000000;
const mode = (m, n) => (LOOSE && m === P256 && n < 16 ? PALETTE : m);
let LOOSE = false;
function cell(c) {
  return [c.getChars() || " ", c.getWidth(), mode(c.getFgColorMode(), c.getFgColor()), c.getFgColor(),
    mode(c.getBgColorMode(), c.getBgColor()), c.getBgColor(),
    c.isBold(), c.isItalic(), c.isDim(), c.isUnderline(), c.isInverse()].join("|");
}

// Rows of the buffer, bottom-aligned, so scrollback depth may differ and is reported.
function rows(t) {
  const b = t.buffer.active, out = [];
  for (let y = 0; y < b.length; y++) {
    const line = b.getLine(y), row = [];
    for (let x = 0; x < COLS; x++) row.push(cell(line.getCell(x)));
    out.push(row.join("\u0000"));
  }
  return out;
}

function diff(a, b) {
  const ra = rows(a), rb = rows(b), n = Math.min(ra.length, rb.length);
  let rowsDiffer = 0;
  for (let i = 1; i <= n; i++) if (ra[ra.length - i] !== rb[rb.length - i]) rowsDiffer++;
  return { rowsA: ra.length, rowsB: rb.length, rowsDiffer, screen: a.buffer.active.type,
    cursorA: [a.buffer.active.cursorX, a.buffer.active.cursorY], cursorB: [b.buffer.active.cursorX, b.buffer.active.cursorY] };
}

const stream = readFileSync(`${dir}/stream.bin`);
const truth = fresh();
await write(truth, stream);
for (const loose of [false, true]) for (const name of ["ghostty", "suffix", "vt100"]) {
  LOOSE = loose;
  const t = fresh();
  await write(t, readFileSync(`${dir}/${name}-attach.bin`));
  const onScreen = diff(truth, t);
  // Only the visible screen is compared here; scrollback is below.
  const shown = rows(t).slice(-ROWS);
  const visible = rows(truth).slice(-ROWS).filter((r, i) => r !== shown[i]).length;
  const q = fresh(), tq = fresh();
  await write(q, stream); await write(q, "\x1b[?1049l");
  await write(tq, readFileSync(`${dir}/${name}-attach.bin`)); await write(tq, "\x1b[?1049l");
  const afterQuit = diff(q, tq);
  console.log(JSON.stringify({ payload: name, loose, bytes: readFileSync(`${dir}/${name}-attach.bin`).length,
    screen: onScreen.screen, screenB: t.buffer.active.type, visibleRowsDiffer: visible, cursorA: onScreen.cursorA, cursorB: onScreen.cursorB,
    afterQuit: { rowsA: afterQuit.rowsA, rowsB: afterQuit.rowsB, rowsDiffer: afterQuit.rowsDiffer, cursorA: afterQuit.cursorA, cursorB: afterQuit.cursorB } }));
}
