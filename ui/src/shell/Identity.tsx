/**
 * Who git would commit as, which project is open, and the menu of things about Tervin.
 *
 * Two halves that the design draws as one control, and they belong together for a reason
 * that is not layout: both answer "where am I", and neither is about what is in the window.
 *
 * ## The name is git's answer, not an account
 *
 * Tervin has no account, no login and no telemetry, so there is no profile to draw. What
 * there is instead is a fact the product can observe: `git config --get user.name` in the
 * open project, which is what a commit made here would be signed with. That is worth
 * drawing precisely because agents commit: a Thread's work lands under this name.
 *
 * **No name is drawn where git has none.** A clone on a machine with no global identity
 * answers nothing, and the honest rendering of that is the project alone with the project's
 * own initial in the disc. The alternative, a blank line where a name goes, reads as a
 * person whose name is nothing.
 *
 * ## The menu is the application menu, moved
 *
 * Settings, the keyboard reference, the log, and the three rows that leave the window. The
 * design has no application menu and these rows have nowhere else; the argument for each of
 * them, and for the four rows Warp has that this product refuses, is unchanged and is in
 * `identity.dom.test.tsx`, which is where `appmenu.dom.test.tsx`'s claims went. **The four
 * that are not here: Log out, Upgrade, Invite a friend, Join our Slack.** There is no
 * account, no paid tier and no hosted half, and a row implying one would be a capability
 * claimed by a menu item, which is the cheapest way there is to break the honesty rule.
 *
 * The build's version is the menu's footer, with the mark beside it. A tree built from
 * source has no installer receipt and no About box on the platform to read it out of, so
 * this and Settings are the two places the answer is written down, and this is the one
 * place in the product the mark is drawn: the top bar's lockup is the design's wordmark
 * image, which already has the T in it.
 *
 * The three outward rows are disabled together when the build has no opener, with the
 * reason at the foot of the sheet rather than only in a `title`: a browser dispatches no
 * pointer events to a disabled control, so the tooltip is the one indication the reader who
 * needs it cannot reach.
 */

import { useEffect, useState } from "react";
import { Kebab, type KebabItem } from "../design/glow";
import { projectName } from "../App";
import { Mark } from "../components/Mark";
import * as api from "../lib/api";
import type { Keymap } from "../lib/keymap";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

/**
 * Where the three outward rows point.
 *
 * Written out rather than composed from a base, because each was checked against the
 * repository as it stands: issues are enabled, the releases page has releases on it, and
 * `docs/` is a directory in the default branch. A row pointing at a feature somebody turned
 * off is the same defect as a capability claimed from configuration, one layer out, which
 * is also why there is no Discussions row: Discussions is switched off on this repository,
 * so the row would point at a 404. Turning it on is what would earn one.
 */
const DOCS_URL = "https://github.com/QuintinBotes/tervin/tree/main/docs";
const RELEASES_URL = "https://github.com/QuintinBotes/tervin/releases";
const ISSUES_URL = "https://github.com/QuintinBotes/tervin/issues";

/** What this component needs of the opener plugin, which is one call. */
interface Opener {
  openUrl(url: string): Promise<void>;
}

/**
 * The opener, or `null` for a build that has none.
 *
 * The same dynamic import `MarkdownView` and `TerminalPane` already use, and for the same
 * reason: it is a Tauri plugin, and a test that mounts this component has no host behind
 * it. `undefined` is the third state and is not collapsed into `null`: it means the probe
 * has not answered, which is not evidence of absence.
 */
async function loadOpener(): Promise<Opener | null> {
  const mod = await import("@tauri-apps/plugin-opener").catch(() => null);
  return mod === null ? null : { openUrl: (url: string) => mod.openUrl(url) };
}

/**
 * The letter in the disc.
 *
 * The name's, or the project's where there is no name. Upper-cased and one grapheme, taken
 * with the spread rather than by index so an initial outside the basic plane is not cut in
 * half. Empty is possible and draws an empty disc, which is what a project whose directory
 * name starts with punctuation looks like; there is nothing better to put there and a
 * placeholder glyph would be a letter nobody has.
 */
function initial(of: string): string {
  return ([...of.trim()][0] ?? "").toUpperCase();
}

export function Identity({ keymap }: { keymap: Keymap }) {
  const s = useWorkspace();
  const root = s.environment?.project_root ?? null;
  const [identity, setIdentity] = useState<api.GitIdentity | null>(null);
  const [opener, setOpener] = useState<Opener | null | undefined>(undefined);

  // Probed on mount rather than on first open, so the three link rows are already settled
  // by the time anybody is looking at them.
  useEffect(() => {
    let live = true;
    void loadOpener().then((mod) => {
      if (live) setOpener(mod);
    });
    return () => {
      live = false;
    };
  }, []);

  // Read when the project changes and not otherwise: this is two `git config` subprocesses,
  // and the answer moves when somebody edits a config file, which is not something to poll
  // for. Swallowed, and the swallow is the drawing: a name that could not be read is drawn
  // exactly as a name that is not set, because from here the two are the same absence.
  useEffect(() => {
    let live = true;
    void api
      .gitIdentity()
      .then((found) => {
        if (live) setIdentity(found);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [root]);

  const project = projectName(root);
  const name = identity?.name ?? null;

  async function openExternal(url: string) {
    const mod = opener ?? (await loadOpener());
    if (mod === null) {
      s.pushNotice(t("menu.external.none"));
      return;
    }
    try {
      await mod.openUrl(url);
    } catch (e) {
      // Said rather than swallowed: a row that was pressed and did nothing is
      // indistinguishable from one that is merely slow.
      s.pushNotice(describeError(e));
    }
  }

  const items: KebabItem[] = [
    {
      label: t("menu.settings"),
      key: keymap.keysFor("settings.open") ?? undefined,
      onSelect: () => s.setSurface("settings"),
    },
    {
      label: t("menu.keyboard"),
      key: keymap.keysFor("keybindings.reference") ?? undefined,
      onSelect: () => s.setReference(true),
    },
    {
      label: t("menu.log"),
      key: keymap.keysFor("surface.debug") ?? undefined,
      onSelect: () => s.setSurface("debug"),
    },
    ...(
      [
        [t("menu.docs"), DOCS_URL],
        [t("menu.releases"), RELEASES_URL],
        [t("menu.issues"), ISSUES_URL],
      ] as const
    ).map(([label, url]) => ({
      label,
      // Disabled with the reason at the foot, never omitted: a row that is not there says
      // nothing about why, and these three are the only rows here that leave the window.
      disabled: opener === null,
      onSelect: () => void openExternal(url),
    })),
  ];

  return (
    <Kebab
      items={items}
      disabledReason={opener === null ? t("menu.external.none") : undefined}
      triggerLabel={t("menu.title")}
      footer={
        // Absent until the environment has arrived, rather than drawn as a blank version.
        s.environment?.version ? (
          <span className="row" style={{ gap: "var(--sp-2)" }}>
            {/* The one place the mark is drawn in the product, and it is here rather than
                beside the wordmark because the wordmark image already contains it. This
                footer is where a person building from source reads which build they are
                running, so the mark and the version are one line: the glyph says which
                application, the number says which of it. 16px is the size section 15 of
                the specification says the mark has to survive, and a footer of metadata is
                where that claim is actually tested. `aria-hidden`, because the sentence
                beside it already says the product's name and a screen reader announcing a
                logo before a version number reads a picture as a fact. */}
            <Mark size={16} />
            <span className="mono" data-testid="identity-version">
              {t("menu.version", { version: s.environment.version })}
            </span>
          </span>
        ) : null
      }
      trigger={
        <span className="row" data-testid="identity-user" style={{ gap: "var(--sp-4)" }}>
          <span
            className="glow-topbar-identity-disc"
            data-testid="identity-initial"
            aria-hidden="true"
            style={{
              // The chrome's own raised surface and line rather than the design's violet
              // disc. There is no violet chrome token: the three violets in this product
              // are the agent roles, and borrowing one would make a person's initial read
              // as a role a Thread is running under.
              width: "var(--h-28)",
              height: "var(--h-28)",
              flex: "none",
              display: "grid",
              placeItems: "center",
              borderRadius: "50%",
              background: "var(--tervin-raised)",
              border: "1px solid var(--tervin-line)",
              color: "var(--tervin-ink)",
              fontSize: "var(--text-chip)",
              fontWeight: 600,
            }}
          >
            {initial(name ?? project)}
          </span>
          <span className="col">
            {name && (
              <span className="truncate glow-topbar-identity-name" style={{ fontSize: "var(--text-meta)" }}>
                {name}
              </span>
            )}
            {/* The leaf name on screen and the whole path in the tooltip: the leaf is
                what every other surface calls the project, and two projects with the same
                leaf are told apart only by where they are. */}
            <span
              className="mono meta glow-topbar-project"
              data-testid="identity-project"
              title={root ?? "No project"}
            >
              {/* A real initial survives even when an ellipsis would fill the whole slot.
                  The suffix keeps the original spelling and the path remains in title. */}
              <span>{[...project][0]}</span>
              <span className="truncate">{[...project].slice(1).join("")}</span>
            </span>
          </span>
        </span>
      }
    />
  );
}
