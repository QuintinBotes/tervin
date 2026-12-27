/**
 * One person's regular expression over one command's lines, in a thread that can be ended.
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
  postMessage(lines.flatMap((line, i) => (pattern.test(line) ? [i] : [])));
});
