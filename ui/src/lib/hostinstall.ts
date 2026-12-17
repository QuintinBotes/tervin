/**
 * The command lines that install a plugin on a host (spec 004, US4).
 *
 * Composed here and submitted by `steprunner.ts` alone, after the lines are listed in full
 * and the person presses Run: this module spawns nothing (SC-005, held by
 * `hostinstall.scan.test.ts`). The source is never a URL Tervin carries: it is the git URL
 * another host reported for the marketplace it installed the plugin from (decision T026).
 *
 * Every part comes from a host's JSON and lands at a shell prompt, so a part outside the
 * plain shapes below composes nothing rather than something quoted.
 */
import type { Step } from "./steprunner";

export type InstallHost = "claude" | "codex";

export interface InstallSource {
  marketplace: string;
  url: string;
}

export interface InstallSequence {
  name: string;
  steps: Step[];
}

/** A plugin or marketplace name: no shell syntax, and not read as a flag. */
const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** An https git URL with nothing a shell would read. */
const PLAIN_URL = /^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?(?:\/[A-Za-z0-9._~-]+)+\/?$/;

const HOST_NAME: Record<InstallHost, string> = { claude: "Claude", codex: "Codex" };

/**
 * The sequence that installs `plugin` on `host` from `source`, or null when a part is not
 * plain. `configured` is the marketplace names the host already has: a marketplace it has is
 * not added a second time.
 */
export function installSequence(
  plugin: string,
  host: InstallHost,
  source: InstallSource,
  configured: readonly string[],
): InstallSequence | null {
  if (!PLAIN_NAME.test(plugin) || !PLAIN_NAME.test(source.marketplace) || !PLAIN_URL.test(source.url)) {
    return null;
  }
  const selector = `${plugin}@${source.marketplace}`;
  // Verbs and argument order as `claude` 2.1.351 and `codex` 0.178.0 print them in --help.
  const add = `${host} plugin marketplace add ${source.url}`;
  const install =
    host === "claude" ? `claude plugin install ${selector} --scope user` : `codex plugin add ${selector}`;
  const commands = configured.includes(source.marketplace) ? [install] : [add, install];
  return {
    name: `Install ${plugin} on ${HOST_NAME[host]}`,
    steps: commands.map((command) => ({ name: null, command })),
  };
}
