/**
 * What the More menu says about this build and where it is: the three links that leave
 * the window, the version, and who git would commit as.
 *
 * This was the top bar's identity menu. The bar is gone (spec 048) and these rows have no
 * section in Settings yet, so they sit at the foot of the More menu until phase 6 moves
 * them to Settings, Advanced. The file keeps its name because `openUrl` below is one of
 * three callers of the opener permission, and the host's audit names each caller by path.
 *
 * **The name is git's answer, not an account.** Tervin has no account, no login and no
 * telemetry. What it can observe is `git config --get user.name` in the open project,
 * which is what a commit made here, an agent's included, would be signed with. Where git
 * has none, no name is drawn.
 *
 * **The three outward rows are disabled together when the build has no opener**, and the
 * reason is a row of its own: a browser dispatches no pointer events to a disabled
 * control, so a tooltip is the one indication the reader who needs it cannot reach.
 */

import { useEffect, useState } from "react";
import { projectName } from "@/App";
import * as api from "@/lib/api";
import { describeError, useWorkspace } from "@/lib/store";
import { t } from "@/lib/strings";

/**
 * Where the three outward rows point.
 *
 * Written out rather than composed from a base, because each was checked against the
 * repository as it stands. There is no Discussions row: it is switched off there, so the
 * row would point at a 404.
 */
const LINKS = [
  ["menu.docs", "https://github.com/QuintinBotes/tervin/tree/main/docs"],
  ["menu.releases", "https://github.com/QuintinBotes/tervin/releases"],
  ["menu.issues", "https://github.com/QuintinBotes/tervin/issues"],
] as const;

/** What this module needs of the opener plugin, which is one call. */
interface Opener {
  openUrl(url: string): Promise<void>;
}

/**
 * The opener, or `null` for a build that has none.
 *
 * A dynamic import because it is a Tauri plugin, and a test that mounts the menu has no
 * host behind it.
 */
async function loadOpener(): Promise<Opener | null> {
  const mod = await import("@tauri-apps/plugin-opener").catch(() => null);
  return mod === null ? null : { openUrl: (url: string) => mod.openUrl(url) };
}

export interface About {
  /** The rows that leave the window, each with what pressing it does. */
  links: { label: string; open: () => void }[];
  /** False once the probe has answered that this build cannot open a link. */
  canOpen: boolean;
  /** "Version 2.2.0", or null until the environment has arrived. */
  version: string | null;
  /** Who git would commit as and in which project, or the project alone. */
  identity: string;
  /** The project's whole path, for a tooltip. */
  root: string | null;
}

export function useAbout(): About {
  const s = useWorkspace();
  const root = s.environment?.project_root ?? null;
  const [name, setName] = useState<string | null>(null);
  // `undefined` is "the probe has not answered", which is not evidence of absence.
  const [opener, setOpener] = useState<Opener | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    void loadOpener().then((mod) => {
      if (live) setOpener(mod);
    });
    return () => {
      live = false;
    };
  }, []);

  // Read when the project changes and not otherwise: it is two `git config` subprocesses.
  // A name that could not be read is drawn as a name that is not set.
  useEffect(() => {
    let live = true;
    void api
      .gitIdentity()
      .then((found) => {
        if (live) setName(found.name ?? null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [root]);

  async function openExternal(url: string) {
    const mod = opener ?? (await loadOpener());
    if (mod === null) {
      s.pushNotice(t("menu.external.none"));
      return;
    }
    try {
      if (!(await api.webLinkOpen(url))) await mod.openUrl(url);
    } catch (e) {
      // Said rather than swallowed: a row that was pressed and did nothing is
      // indistinguishable from one that is merely slow.
      s.pushNotice(describeError(e));
    }
  }

  const project = projectName(root);
  return {
    links: LINKS.map(([key, url]) => ({ label: t(key), open: () => void openExternal(url) })),
    canOpen: opener !== null,
    version: s.environment?.version ? t("menu.version", { version: s.environment.version }) : null,
    identity: name ? `${name} · ${project}` : project,
    root,
  };
}
