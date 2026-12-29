/**
 * `Worker` as `lib/cover.ts` uses it, over a Node thread running the shipped `coverworker.ts`,
 * as `outputfilter.dom.test.tsx` runs `filterworker.ts`: jsdom has none, and a pattern that never
 * ends has to really not end and really be stopped.
 */

import { readFileSync } from "node:fs";
import { Worker as Thread } from "node:worker_threads";
import ts from "typescript";

export class CoverWorker {
  static threads: Thread[] = [];
  static ended = 0;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  private readonly thread: Thread;
  constructor(url: URL | string) {
    if (!String(url).includes("coverworker")) throw new Error(`another worker: ${String(url)}`);
    const source = readFileSync(new URL("../lib/coverworker.ts", `file://${__dirname}/`), "utf8");
    const js = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    this.thread = new Thread(
      `const { parentPort } = require("node:worker_threads");
       globalThis.addEventListener = (_, f) => parentPort.on("message", (data) => f({ data }));
       globalThis.postMessage = (data) => parentPort.postMessage(data);
       ${js}`,
      { eval: true },
    );
    CoverWorker.threads.push(this.thread);
    this.thread.on("message", (data) => this.onmessage?.({ data }));
    this.thread.on("error", (e) => this.onerror?.({ message: String(e) }));
  }
  postMessage(data: unknown) {
    this.thread.postMessage(data);
  }
  terminate() {
    CoverWorker.ended++;
    void this.thread.terminate();
  }
}
