/**
 * Agent profiles as a list can draw them, and the one sentence a shadowed row says.
 *
 * Here rather than in a component because four places draw this list: the composer's
 * picker, the top bar's default-agent menu, Settings' profile table, and the Thread panel
 * the first of those replaces. It lived in `components/ThreadPanel.tsx`, which made every
 * other reader import a component module to get a pure function, and made the Terminal
 * surface import the component it was written to replace.
 */

import type * as api from "./api";
import { t } from "./strings";

/**
 * One profile list row, with the two facts a list of profiles cannot get from `id` alone.
 *
 * **`agents.toml` can hold two profiles under one id.** Nothing on the Rust side prevents
 * it: every writer there de-duplicates, but the file is hand-editable and watched, and a
 * file written by two Tervins or edited by a person can arrive with `[[profile]]` twice
 * under `codex`. React reported it before anybody else did, as *"Encountered two children
 * with the same key, `codex`"*, from the profile menu in the top bar. A duplicate key is
 * not a warning about tidiness: React reconciles by key, so one of the two rows is the one
 * it draws and the other is a row the user can see in their file and not on screen.
 *
 * So the list keeps **both** rows and this says which is which:
 *
 * - `key` is the id with its position appended, which is unique whatever the file holds.
 *   Nothing else in the product may use it as an identifier. It is a React key and nothing
 *   more.
 * - `shadowed` is true for the second and later rows sharing an id. Every lookup that
 *   resolves a profile, meaning `ProfileConfig::profile`, `setActiveProfile` and
 *   `thread_start`, takes the *first* match, so a shadowed row names a profile that cannot
 *   be selected, started, or told apart from the one above it. The caller draws it disabled
 *   with the reason, because a control that cannot act is disabled and says why rather than
 *   being hidden: the row is the only evidence on screen that the file has a problem in it.
 */
export interface ProfileRow {
  profile: api.AgentProfile;
  key: string;
  shadowed: boolean;
}

export function profileRows(profiles: readonly api.AgentProfile[]): ProfileRow[] {
  const seen = new Set<string>();
  return profiles.map((profile, index) => {
    const shadowed = seen.has(profile.id);
    seen.add(profile.id);
    // The index and not a counter of duplicates: two rows at the same position is the one
    // thing a list cannot have, so position alone makes the key unique without having to
    // be right about anything else.
    return { profile, key: `${profile.id}#${index}`, shadowed };
  });
}

/** The runner a program is, by its file name: its `--version` is its own and not the agent's. */
export function runnerName(program: string | null | undefined): "npx" | "uvx" | null {
  const name = program?.split("/").pop();
  return name === "npx" || name === "uvx" ? name : null;
}

/**
 * The runner discovery looked for in place of the agent, found or not. Read from the profile
 * where the row has no path, because an `npx` that is missing is still not a missing agent.
 */
export function runnerOf(d: api.Discovery, profiles: readonly api.AgentProfile[]): "npx" | "uvx" | null {
  return runnerName(d.path ?? profiles.find((p) => p.runtime_id === d.runtime_id)?.binary);
}

/** The id Add mints from a name: `slug(name)` and `-acp` in `commands.rs`, which replaces by it. */
export function addedProfileId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "agent"}-acp`;
}

/**
 * What a shadowed row says when the pointer rests on it.
 *
 * One sentence, written once, because it is drawn in four places, and four copies of an
 * explanation of a config problem is how one of them ends up naming the wrong file.
 */
export function shadowedProfileNote(id: string, path: string | undefined): string {
  // Two whole sentences in the catalogue rather than a stem and two endings. A translation
  // that has to reorder the clause naming the file cannot do it to a concatenation, and the
  // difference between the two is one word of English.
  return path ? t("thread.profile.shadowedIn", { id, path }) : t("thread.profile.shadowed", { id });
}
