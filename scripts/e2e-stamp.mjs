#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { tsImport } from "tsx/esm/api";

// The launcher owns the path, including TERVIN_E2E_BINARY; importing it through the
// installed TypeScript loader keeps the build from stamping a different binary.
const { appBinaryPath } = await tsImport("../tests/e2e/app.ts", import.meta.url);
const binaryPath = path.resolve(appBinaryPath);
const { size, mtimeMs } = fs.statSync(binaryPath);
const stampPath = `${binaryPath}.e2e-stamp.json`;
fs.writeFileSync(stampPath, `${JSON.stringify({ path: binaryPath, size, mtimeMs }, null, 2)}\n`);
console.log(`[e2e] wrote ${stampPath}`);
