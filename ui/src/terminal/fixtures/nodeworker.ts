/**
 * jsdom has no `Worker`, so `filterworker.ts` runs in a real thread of Node's: a pattern that never
 * ends really does not, and is really ended.
 */

import { readFileSync } from "node:fs";
import { Worker as Thread } from "node:worker_threads";
import { expect } from "vitest";
import ts from "typescript";

const threads: Thread[] = [];

/** `Worker` as the find bars use it, over a Node thread running the shipped file. */
export class NodeBackedWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  private readonly thread: Thread;
  constructor(url: URL | string) {
    expect(String(url)).toContain("filterworker");
    const source = readFileSync(new URL("../filterworker.ts", `file://${__dirname}/`), "utf8");
    const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
    this.thread = new Thread(
      `const { parentPort } = require("node:worker_threads");
       globalThis.addEventListener = (_, f) => parentPort.on("message", (data) => f({ data }));
       globalThis.postMessage = (data) => parentPort.postMessage(data);
       ${js}`,
      { eval: true },
    );
    threads.push(this.thread);
    this.thread.on("message", (data) => this.onmessage?.({ data }));
    this.thread.on("error", (e) => this.onerror?.({ message: String(e) }));
  }
  postMessage(data: unknown) {
    this.thread.postMessage(data);
  }
  terminate() {
    void this.thread.terminate();
  }
}

export const endThreads = () => Promise.all(threads.splice(0).map((t) => t.terminate()));
