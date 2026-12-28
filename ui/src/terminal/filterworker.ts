/**
 * One person's regular expression over some lines, in a thread that can be ended. It answers with
 * the lines that match; with the `g` flag, with where each match is: line, first character, length.
 *
 * A pattern such as `(a+)+$` can take longer than anyone will wait on one line, and JavaScript
 * cannot interrupt a match: on the window's own thread it would hold every pane. It imports
 * nothing, so its test can run this file in a thread of Node's.
 */

let lines: string[] = [];

addEventListener("message", ({ data }: MessageEvent<{ lines: string[] } | { source: string; flags: string }>) => {
  if ("lines" in data) {
    lines = data.lines;
    return;
  }
  const pattern = new RegExp(data.source, data.flags);
  postMessage(
    lines.flatMap((line, i) => {
      if (!pattern.global) return pattern.test(line) ? [i] : [];
      return [...line.matchAll(pattern)].flatMap((m) => (m[0] === "" ? [] : [i, m.index, m[0].length]));
    }),
  );
});
