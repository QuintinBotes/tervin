/**
 * Launch configurations: a named pane arrangement you can open on purpose.
 *
 * A saved session answers "what was I doing when I quit". A launch configuration
 * answers "set me up to work on this" — the same three panes, in the same shape, in
 * the same directories, with the same terminal profiles, every time. Warp calls them
 * launch configurations; iTerm2 calls them window arrangements; the structure is the
 * same one either way.
 *
 * ## Why this is `session.ts` plus two fields and not a second model
 *
 * `SavedTab` and `SavedPane` already describe a pane arrangement with a program,
 * arguments, an environment and a directory per pane. `buildSnapshot` already prunes
 * the tree to the panes it kept, so a layout can never name a pane it does not carry.
 * `planRestore` already remaps every id through a factory, because processes cannot be
 * revived and a launch has none to revive in the first place. Writing a parallel model
 * would mean a second parser for the same bytes, and a second parser is a second chance
 * to disagree about what a pane is.
 *
 * So a launch configuration *is* a `SessionSnapshot`, with an id, a name, and an
 * optional command per pane. `SESSION_VERSION` governs both for the same reason: a
 * change that would misread one file would misread the other.
 *
 * ## The command is typed, never sent
 *
 * A stored command line is shown before it runs — in the row that offers the layout,
 * and then on the pane's own prompt with the cursor after it. Nothing here submits it.
 * That is not caution about `rm -rf`; it is that the command was written at save time
 * and read at launch time, and spec 06 turns the same document into a file that arrives
 * with a cloned repository. The model has to carry the intent now so the consent has
 * something to attach to later.
 *
 * Everything in this file is a plain function over plain values, for the reason
 * `session.ts` gives about itself: the awkward cases — a layout naming a profile that
 * has been deleted, a tree whose panes are half missing — are tested directly rather
 * than by driving a renderer.
 */

import {
  buildSnapshot,
  parseSnapshot,
  planRestore,
  type RestorePlan,
  type SavedPane,
  type SessionSnapshot,
  type SnapshotSource,
} from "./session";

/**
 * The prefix every launch configuration's workspace id carries.
 *
 * Launch configurations live in the same `workspaces` table as the saved session, so
 * the two must be separable by inspection alone — a listing has only ids and names to
 * go on. The prefix is what reserves `session.ts`'s `SESSION_ID` rather than a list of
 * names to exclude, which would need updating every time another kind of row is stored
 * here.
 */
export const LAYOUT_PREFIX = "layout:";

/** Whether a workspace row is a launch configuration rather than the saved session. */
export function isLayoutId(id: string): boolean {
  return id.startsWith(LAYOUT_PREFIX);
}

/** A fresh id for a configuration about to be saved. */
export function newLayoutId(): string {
  return `${LAYOUT_PREFIX}${crypto.randomUUID()}`;
}

/**
 * A named arrangement, as it is stored and as it is opened.
 *
 * `id` and `name` are the two columns the workspace table already has beside the JSON,
 * so they are carried here rather than serialised twice — a name edited in one place
 * and stale in the other is the failure that costs.
 */
export interface LaunchConfiguration extends SessionSnapshot {
  id: string;
  name: string;
}

/** Every stored configuration, and every row that could not be read as one. */
export interface SavedLayouts {
  configurations: LaunchConfiguration[];
  /**
   * One sentence per row that is stored as a layout and did not parse as one.
   *
   * Named and kept rather than skipped, on the same principle as
   * `SavedConnections.unreadable`: a list that quietly drops what it cannot read is a
   * list that says the user never saved the thing they are looking for.
   */
  unreadable: string[];
}

/** What {@link toTabs} hands the workspace, with the caveats it could not resolve. */
export interface LaunchPlan extends RestorePlan {
  /**
   * One sentence per terminal profile this configuration names that is not configured
   * any more. Empty when everything it names is present.
   */
  missingProfiles: string[];
}

/**
 * Build a configuration from the workspace as it stands.
 *
 * `commands` is keyed by the *current* pane ids, which are the ids `buildSnapshot`
 * writes, so the form that collects them can key its inputs off the panes it displayed.
 * A command that is only whitespace is dropped rather than stored, because an empty
 * command line typed at a prompt is indistinguishable from Tervin having done nothing
 * and would be a feature that appears not to work.
 *
 * `savedAt` and `id` are passed in rather than generated here for the reason
 * `buildSnapshot` takes its timestamp: a test can then assert the whole value.
 */
export function fromWorkspace(
  source: SnapshotSource,
  meta: { id: string; name: string; savedAt: string; commands?: Record<string, string> },
): LaunchConfiguration {
  const snapshot = buildSnapshot(source, meta.savedAt);
  return {
    ...snapshot,
    id: meta.id,
    name: meta.name,
    panes: snapshot.panes.map((pane) => {
      const command = meta.commands?.[pane.id]?.trim();
      return command ? { ...pane, command } : pane;
    }),
  };
}

/**
 * Read a stored row back, or null when it is not a usable configuration.
 *
 * The id and the name come from their own columns rather than out of the JSON: they are
 * what the row is found and renamed by, and reading them from two places is how the two
 * copies drift. A row whose name column is empty falls back to its id — unusable to
 * click on, but visible, which is what makes it possible to forget it.
 */
export function parseLayout(
  id: string,
  name: string,
  json: string | null | undefined,
): LaunchConfiguration | null {
  const snapshot = parseSnapshot(json);
  if (!snapshot) return null;
  return { ...snapshot, id, name: name.trim() || id };
}

/**
 * Every terminal profile this configuration names that is no longer configured, said
 * in full.
 *
 * Grouped by profile and naming the panes, because three panes opened from one profile
 * is the ordinary case and three identical sentences is noise that gets ignored.
 *
 * What the sentence must not do is imply the panes are broken. A layout carries each
 * pane's program, arguments, directory and environment itself — they were saved with
 * it — so a deleted profile costs the theme and the font and nothing else. Saying more
 * than that would send someone looking for a problem that is not there; saying nothing
 * would let a pane come back in the wrong colours with no explanation anywhere.
 *
 * `null` for `knownProfileIds` means `terminals.toml` has not been read — at first
 * render, or after a read that failed — and produces no sentences at all. Treating an
 * unread set as an empty one would announce that every profile in the file had been
 * deleted, which is a claim about a file nothing has looked at.
 */
export function unavailableProfiles(
  config: LaunchConfiguration,
  knownProfileIds: string[] | null,
): string[] {
  if (!knownProfileIds) return [];
  const known = new Set(knownProfileIds);
  const byProfile = new Map<string, string[]>();

  for (const pane of config.panes) {
    if (!pane.profileId || known.has(pane.profileId)) continue;
    byProfile.set(pane.profileId, [...(byProfile.get(pane.profileId) ?? []), pane.title]);
  }

  return [...byProfile].map(
    ([profileId, titles]) =>
      `The terminal profile ${profileId} is no longer in terminals.toml, so ` +
      `${listSentence(titles)} in “${config.name}” open without its theme and font. What ` +
      `they run is unaffected: the command, directory and environment were saved with ` +
      `the configuration.`,
  );
}

/**
 * Turn a configuration into the tabs and panes to create.
 *
 * `planRestore` does the whole structural half already, and this adds the one thing a
 * launch has that a restore does not: a configuration is opened against a machine that
 * may have changed since it was written, and what it names and cannot find has to
 * arrive with the plan rather than being discovered pane by pane afterwards.
 */
export function toTabs(
  config: LaunchConfiguration,
  knownProfileIds: string[] | null,
  freshId: (saved: SavedPane) => string,
): LaunchPlan {
  return {
    ...planRestore(config, freshId),
    missingProfiles: unavailableProfiles(config, knownProfileIds),
  };
}

/** "a", "a and b", "a, b and c" — panes named in a sentence rather than a list. */
function listSentence(names: string[]): string {
  const quoted = names.map((name) => `“${name}”`);
  if (quoted.length <= 1) return quoted[0] ?? "";
  return `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`;
}
