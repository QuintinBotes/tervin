import fs from "node:fs";
import path from "node:path";

interface E2eStamp {
  path: string;
  size: number;
  mtimeMs: number;
}

// Cargo reuses the executable path across feature sets, so existence alone cannot
// establish that the embedded WebDriver server is still in the binary.
export function assertE2eStamp(binaryPath: string): void {
  const resolved = path.resolve(binaryPath);
  const refusal = new Error(
    `${binaryPath} was rebuilt since \`pnpm e2e:build\` or its e2e stamp is missing or invalid; ` +
      `\`cargo test --workspace\` relinks it without the e2e feature, and \`pnpm e2e:build\` restores it.`,
  );
  try {
    const stamp: E2eStamp | null = JSON.parse(fs.readFileSync(`${resolved}.e2e-stamp.json`, "utf8"));
    const binary = fs.statSync(resolved);
    if (stamp?.path !== resolved || stamp.size !== binary.size || stamp.mtimeMs !== binary.mtimeMs) {
      throw refusal;
    }
  } catch {
    // An unreadable stamp proves no more than an absent one and needs the same rebuild.
    throw refusal;
  }
}
