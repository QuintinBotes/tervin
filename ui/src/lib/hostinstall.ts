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
import { t } from "./strings";

export type InstallHost = "claude" | "codex" | "muse";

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
/** Muse's own name for a hook or MCP server of one plugin. */
const HELD_ID = /^plugin:[A-Za-z0-9][A-Za-z0-9._-]*:(?:hook|mcp_server):[A-Za-z0-9][A-Za-z0-9._-]*$/;
const HASH = /^sha256:[0-9a-f]{64}$/;
/** An https git URL with nothing a shell would read, and no port. */
const PLAIN_URL = /^https:\/\/[A-Za-z0-9.-]+(?:\/[A-Za-z0-9._~-]+)+\/?$/;

const HOST_NAME: Record<InstallHost, string> = { claude: "Claude", codex: "Codex", muse: "Muse" };

/**
 * The sequence that installs `plugin` on `host` from `source`, or null when a part is not
 * plain. The marketplace is always added from the URL, even where the host has one of that
 * name: a name is not a source, and the URL is what the person agrees to.
 *
 * Muse is the exception, because it refuses to add a name it has. Where `museHas` holds that
 * name from the same URL, the first line looks for that URL in Muse's own list instead, in the
 * pane: a shell with another configuration has another list, and there the line finds nothing,
 * fails, and the install after it is not sent. Where the name came from anywhere else, or Muse
 * did not say what it has, there is no sequence.
 */
export function installSequence(
  plugin: string,
  host: InstallHost,
  source: InstallSource,
  museHas: Array<{ name: string; url: string | null }> | null = null,
): InstallSequence | null {
  if (!PLAIN_NAME.test(plugin) || !PLAIN_NAME.test(source.marketplace) || !PLAIN_URL.test(source.url)) {
    return null;
  }
  const selector = `${plugin}@${source.marketplace}`;
  // Verbs and argument order as `claude` 2.1.351, `codex` 0.180.0 and `muse` 1.5.5 print them
  // in --help.
  if (host === "muse") {
    const had = museHas?.find((m) => m.name === source.marketplace);
    if (!museHas || (had && had.url !== source.url)) return null;
    // `name<tab>plugins=<n><tab>source=<url>`, as 1.5.5 prints a marketplace.
    const find = `^${literal(source.marketplace)}[[:space:]].*source=${literal(source.url)}$`;
    const lines = [
      had
        ? `muse plugins marketplace list | grep -E '${find}'`
        : `muse plugins marketplace add ${source.marketplace} ${source.url}`,
      `muse plugins install ${selector}`,
    ];
    return { name: t("hostinstall.installOnMuse", { plugin }), steps: lines.map((command) => ({ name: null, command })) };
  }
  const add = `${host} plugin marketplace add ${source.url}`;
  const install =
    host === "claude" ? `claude plugin install ${selector} --scope user` : `codex plugin add ${selector}`;
  return {
    name: t("hostinstall.installOn", { plugin, host: HOST_NAME[host] }),
    steps: [add, install].map((command) => ({ name: null, command })),
  };
}

/** A plain name or URL as `grep -E` reads it literally: a dot is the one special it can hold. */
const literal = (plain: string) => plain.replace(/\./g, "\\.");

/**
 * The second Muse sequence: for each hook or MCP server Muse holds for review, a line that
 * finds the definition that was listed, and the line that approves it. The first fails, and
 * stops the sequence, where the pane's Muse holds another definition under that id by now.
 */
export function activateSequence(
  plugin: string,
  held: Array<{ id: string; hash: string }>,
): InstallSequence | null {
  if (held.length === 0 || !PLAIN_NAME.test(plugin)) return null;
  if (!held.every(({ id, hash }) => HELD_ID.test(id) && HASH.test(hash))) return null;
  return {
    name: t("hostinstall.activateOnMuse", { plugin }),
    steps: held
      .flatMap(({ id, hash }) => [
        `muse plugins inspect ${plugin} --json | grep -F ${hash}`,
        `muse plugins approve ${id}`,
      ])
      .map((command) => ({ name: null, command })),
  };
}
