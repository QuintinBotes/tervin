import type { Terminal } from "@xterm/xterm";

export interface Screen {
  lines: string[];
  cols: number;
  rows: number;
  alternate: boolean;
}

export function captureScreen(term: Terminal): Screen {
  const { cols, rows } = term;
  const buffer = term.buffer.active;
  // The viewport can be in scrollback, which the person did not attach.
  const end = buffer.baseY + rows;
  const lines: string[] = [];
  let text = "";
  for (let y = buffer.baseY; y < end; y++) {
    const line = buffer.getLine(y);
    if (!line) break;
    const next = y + 1 < end ? buffer.getLine(y + 1) : undefined;
    if (next?.isWrapped) {
      // Every cell is kept, blanks included, but the one edge cell xterm leaves empty when a
      // wide glyph did not fit and went to the next row: xterm's own reflow drops that one.
      const edge = line.getCell(cols - 1);
      const gap = edge?.getChars() === "" && edge.getWidth() === 1 && next.getCell(0)?.getWidth() === 2;
      text += line.translateToString(false, 0, gap ? cols - 1 : cols);
    } else {
      lines.push(text + line.translateToString(true));
      text = "";
    }
  }
  while (lines.at(-1) === "") lines.pop();
  return { lines, cols, rows, alternate: buffer.type === "alternate" };
}
