/**
 * One person's pattern over lines of text, in a thread that can be ended: `filterworker.ts`'s
 * reason, and where each match is rather than which lines have one (#981). It imports nothing,
 * so its test can run this file in a thread of Node's.
 */

addEventListener("message", ({ data }: MessageEvent<{ source: string; texts: string[] }>) => {
  const pattern = new RegExp(data.source, "g");
  postMessage(
    data.texts.map((text) =>
      Array.from(text.matchAll(pattern), (m) => ({ start: m.index, end: m.index + m[0].length })).filter(
        (span) => span.start < span.end,
      ),
    ),
  );
});
