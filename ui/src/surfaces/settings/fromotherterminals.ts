/**
 * What iTerm2, Terminal or Alacritty is set to, as lines a person can tick (#1015).
 *
 * The host reads the file and answers in Tervin's words (`crates/tervin-app/src/other_terminals.rs`).
 * This compares that with what is in force: each line is one that can be taken, one that is the
 * same already, or one left out with the reason. `takeOffers` takes the ticked ones through the
 * setters the controls use, so the settings history holds what each setting and key was before.
 */

import * as api from "../../lib/api";
import {
  DEFAULT_BINDINGS,
  GHOSTTY_ROW,
  TMUX_ROW,
  customBindingLabel,
  formatChord,
  parseSequence,
  reservedByTerminal,
  type BindingOverrides,
} from "../../lib/keymap";
import { keymapInForce, overlap } from "../../lib/ghostty";
import { canPutBack } from "../../lib/settingssets";
import { APPEARANCE_NAMES, inOnePress } from "../../lib/settingshistory";
import { CUSTOM_THEMES_KEY, DEFAULT_APPEARANCE, useWorkspace, type Appearance } from "../../lib/store";
import { t } from "../../lib/strings";
import { relativeLuminance } from "../../design/contrast";
import { themeIdFromName } from "../../design/theme-file";
import {
  ANSI_REQUIRED,
  DEFAULT_PALETTE_ID,
  allPalettes,
  findPalette,
  type TerminalPalette,
} from "../../design/themes";
import { idFromName } from "./useSettings";

/** What a ticked line does. */
type Taking =
  | { kind: "appearance"; patch: Partial<Appearance> }
  | { kind: "palette"; palette: TerminalPalette }
  | { kind: "key"; action: string; patch: BindingOverrides }
  | { kind: "profile"; profile: api.TerminalProfile; palette: TerminalPalette | null }
  /** On top of the profile it names, and nothing without it. */
  | { kind: "command"; profile: string; program: string; args: string[] };

export interface Offer {
  id: string;
  /** What the other application calls it. */
  from: string;
  /** What it becomes here. */
  to: string;
  value: string;
  note: string;
  /** Ticked before anybody touched it. */
  ticked: boolean;
  /** Null where it is that already. */
  take: Taking | null;
}

export interface Offers {
  settings: Offer[];
  keys: Offer[];
  profiles: Offer[];
  left: api.OtherTerminalFound["left"];
}

/** The six-to-two rule `theme-file.ts` reads a foreign theme by. */
const LIGHT_BACKGROUND = 0.5;
/** `MIN_FONT_SIZE` and `MAX_FONT_SIZE` in `terminal_profile.rs`. */
const PROFILE_FONT = [9, 24] as const;

const say = (...notes: (string | false)[]) => notes.filter(Boolean).join(" ");
const fontList = (name: string) => `"${name}", ${DEFAULT_APPEARANCE.fontFamily}`;

/** A profile's colours as a palette. `made` is the ones this file gave already, which are not saved yet. */
function paletteFrom(
  colours: api.OtherTerminalColours | null,
  app: string,
  profile: string,
  made: TerminalPalette[],
): { palette: TerminalPalette; note: string } | null {
  const base = findPalette(DEFAULT_PALETTE_ID);
  const given = colours?.ansi.filter((c) => c !== null).length ?? 0;
  if (!colours || (given === 0 && !colours.foreground && !colours.cursor)) return null;
  const name = `${profile} (${app})`;
  const ansi = { ...base.ansi };
  // `ANSI_REQUIRED` is in the terminal's own order, 0 to 15.
  ANSI_REQUIRED.forEach((slot, at) => (ansi[slot] = colours.ansi[at] ?? ansi[slot]));
  const light = colours.background !== null && relativeLuminance(colours.background) > LIGHT_BACKGROUND;
  const palette: TerminalPalette = {
    id: themeIdFromName(name) || "other-terminal",
    name,
    note: t("settings.other.colours.note", { app }),
    drawnFor: light ? "light" : "dark",
    foreground: colours.foreground ?? base.foreground,
    cursor: colours.cursor ?? base.cursor,
    ansi,
  };
  const free = withFreeId(palette, made);
  made.push(free);
  return {
    palette: free,
    note: say(
      given < 16 && t("settings.other.colours.some", { n: given }),
      colours.other_space && t("settings.other.colours.space"),
      colours.background !== null && t("settings.other.colours.background"),
    ),
  };
}

const samePalette = (a: TerminalPalette, b: TerminalPalette) =>
  a.name === b.name &&
  a.foreground === b.foreground &&
  a.cursor === b.cursor &&
  a.drawnFor === b.drawnFor &&
  ANSI_REQUIRED.every((slot) => a.ansi[slot] === b.ansi[slot]);

/** One that is there already where it is the same, and never the id of another. */
function withFreeId(palette: TerminalPalette, made: TerminalPalette[]): TerminalPalette {
  const there = [...allPalettes(), ...made];
  const same = there.find((p) => samePalette(p, palette));
  if (same) return same;
  // Short of the 64 an id may have, for the number behind it.
  const stem = palette.id.slice(0, 58);
  let id = palette.id;
  for (let n = 2; there.some((p) => p.id === id); n++) id = `${stem}-${n}`;
  return { ...palette, id };
}

type Now = Pick<
  ReturnType<typeof useWorkspace.getState>,
  "appearance" | "keybindings" | "customKeybindings" | "terminalProfiles" | "ghostty"
>;

const labelOf = (id: string) => DEFAULT_BINDINGS.find((b) => b.id === id)?.label ?? id;

/** A key as an override of an action's chord, or why it is not one. */
function keyOffer(key: api.OtherTerminalFound["keys"][number], s: Now, earlier: Offer[]): Offer | { why: string } {
  const chords = parseSequence(key.keys);
  const stock = DEFAULT_BINDINGS.find((b) => b.id === key.action);
  if (!chords || !stock) return { why: t("settings.other.key.unread") };
  const offer: Offer = {
    id: `key:${key.action}`,
    from: key.name,
    to: stock.label,
    value: formatChord(key.keys),
    note: key.note,
    ticked: false,
    take: null,
  };
  if (earlier.some((o) => o.id === offer.id)) return { why: t("settings.other.key.second") };
  const now = s.keybindings[key.action] === undefined ? stock.keys : s.keybindings[key.action];
  const mine = now ? parseSequence(now) : null;
  if (mine?.length === chords.length && overlap(chords, mine)) return offer;
  if (key.action in s.keybindings) return { why: t("settings.other.key.chosen") };
  const reserved = reservedByTerminal(chords[0]!, stock.when);
  if (reserved && "refused" in reserved) return { why: reserved.refused };

  const taken = (keys: string | null | undefined) => {
    const theirs = keys ? parseSequence(keys) : null;
    return theirs !== null && overlap(theirs, chords);
  };
  const chosen = [
    ...Object.entries(s.keybindings).map(([id, keys]) => ({ keys, label: labelOf(id) })),
    ...s.customKeybindings.map((row) => ({ keys: row.keys, label: customBindingLabel(row) })),
  ].find((mine) => taken(mine.keys));
  if (chosen) return { why: t("settings.other.key.yours", { name: chosen.label }) };
  if (earlier.some((o) => o.value === offer.value)) return { why: t("settings.other.key.twice") };

  // An overlay, the composer and a waiting request read their own keys first and keep them.
  const rivals = DEFAULT_BINDINGS.filter(
    (b) =>
      b.id !== key.action &&
      !(b.id in s.keybindings) &&
      (b.when === "global" || b.when === "terminal") &&
      taken(b.keys),
  );
  // The keys of a Ghostty config and tmux's, which lie under the person's own and so would give way.
  const layers = keymapInForce(s).all().flatMap((b) => {
    if (!taken(b.keys)) return [];
    if (b.id.startsWith(TMUX_ROW)) return [t("settings.other.key.tmux")];
    return b.id.startsWith(GHOSTTY_ROW) ? [`Ghostty, ${b.label}`] : [];
  });
  const warning = reserved && "warning" in reserved ? reserved.warning : "";
  const patch: BindingOverrides = Object.fromEntries(rivals.map((b) => [b.id, null]));
  return {
    ...offer,
    note: say(
      key.note,
      rivals.length > 0 && t("settings.other.key.took", { names: rivals.map((b) => b.label).join(", ") }),
      layers.length > 0 && t("settings.other.key.layer", { names: [...new Set(layers)].join(", ") }),
      warning,
    ),
    // Taking a key away from something is asked for and never assumed.
    ticked: rivals.length === 0 && layers.length === 0 && !warning,
    take: { kind: "key", action: key.action, patch: { ...patch, [key.action]: key.keys } },
  };
}

/** Every line of what was found, against what is in force now. */
export function offersOf(app: string, found: api.OtherTerminalFound, s: Now): Offers {
  const out: Offers = { settings: [], keys: [], profiles: [], left: [...found.left] };
  const same = t("settings.other.same");
  const leave = (name: string, why: string) => {
    const group = out.left.find((l) => l.at === "" && l.why === why);
    if (group) group.names = [...group.names, name];
    else out.left.push({ at: "", names: [name], why });
  };

  for (const { name, field, value, note } of found.settings) {
    const id = `setting:${field}`;
    if (out.settings.some((o) => o.id === id)) {
      leave(name, t("settings.other.twice"));
      continue;
    }
    const mine = field === "fontFamily" ? fontList(String(value)) : value;
    const isNow = s.appearance[field as keyof Appearance] === mine;
    const shown = typeof value === "boolean" ? t(value ? "settings.on" : "settings.off") : String(value);
    out.settings.push({
      id,
      from: name,
      to: t(APPEARANCE_NAMES[field as keyof typeof APPEARANCE_NAMES]),
      value: shown,
      note: isNow ? same : note,
      ticked: true,
      take: isNow ? null : { kind: "appearance", patch: { [field]: mine } },
    });
  }

  const made: TerminalPalette[] = [];
  found.profiles.forEach((profile, at) => {
    const named = profile.name || t("settings.other.unnamed");
    const colours = paletteFrom(profile.colours, app, named, made);
    if (colours && profile.main) {
      const isNow = s.appearance.themeId === colours.palette.id;
      out.settings.push({
        id: "palette",
        from: t("settings.other.colours"),
        to: t(APPEARANCE_NAMES.themeId),
        value: colours.palette.name,
        note: isNow ? same : colours.note,
        ticked: true,
        take: isNow ? null : { kind: "palette", palette: colours.palette },
      });
    }
    if (!profile.opens) return;
    const id = `profile:${at}`;
    const size =
      profile.font_size === null
        ? null
        : Math.min(PROFILE_FONT[1], Math.max(PROFILE_FONT[0], Math.round(profile.font_size)));
    const mine: api.TerminalProfile = {
      id: "",
      name: named,
      program: null,
      args: [],
      cwd: profile.cwd,
      env: {},
      theme_id: colours?.palette.id ?? null,
      font_family: profile.font_family && fontList(profile.font_family),
      font_size: size,
    };
    const { command } = profile;
    const opens = (p: api.TerminalProfile) =>
      JSON.stringify([
        p.name, p.cwd ?? null, p.theme_id ?? null, p.font_family ?? null, p.font_size ?? null,
        p.program ?? null, p.args ?? [],
      ]);
    // With its command where that can be taken: one that opens the shell instead is another profile.
    const whole = command?.program ? { ...mine, program: command.program, args: command.args } : mine;
    const isThere = (s.terminalProfiles?.profiles ?? []).some((p) => opens(p) === opens(whole));
    out.profiles.push({
      id,
      from: named,
      to: t("settings.other.profile"),
      value: [profile.font_family, size && `${size}px`, profile.cwd, colours && t("settings.other.itsColours")]
        .filter(Boolean)
        .join(", "),
      note: isThere
        ? t("settings.other.profile.there")
        : say(
            size !== profile.font_size && t("settings.other.profile.size", { size: String(profile.font_size) }),
            colours?.note ?? "",
          ),
      ticked: false,
      take: isThere ? null : { kind: "profile", profile: mine, palette: colours?.palette ?? null },
    });
    if (!command) return;
    if (command.program === null || isThere) {
      out.profiles.push({
        id: `command:${at}`,
        from: named,
        to: t("settings.other.command"),
        value: command.shown,
        note: command.why ?? t("settings.other.command.there"),
        ticked: false,
        take: null,
      });
      return;
    }
    out.profiles.push({
      id: `command:${at}`,
      from: named,
      to: t("settings.other.command"),
      value: command.shown,
      note: t("settings.other.command.note"),
      ticked: false,
      take: { kind: "command", profile: id, program: command.program, args: command.args },
    });
  });

  for (const key of found.keys) {
    const offer = keyOffer(key, s, out.keys);
    if ("why" in offer) leave(`${key.name} on ${formatChord(key.keys)}`, offer.why);
    else out.keys.push(offer.take ? offer : { ...offer, note: same });
  }
  return out;
}

/** Palettes saved in another window since this one read them. The row is written whole, without them. */
async function palettesOfOtherWindows(): Promise<void> {
  try {
    const stored: unknown = JSON.parse((await api.settingsGet(CUSTOM_THEMES_KEY)) ?? "[]");
    const { customPalettes, saveCustomPalette } = useWorkspace.getState();
    for (const palette of Array.isArray(stored) ? (stored as TerminalPalette[]) : []) {
      if (!customPalettes.some((p) => p.id === palette?.id)) saveCustomPalette(palette);
    }
  } catch {
    // Not a list this build reads, so there is nothing in it to keep.
  }
}

/** Take the ticked lines and say what was done, and what was not. */
export async function takeOffers(ticked: Offer[]): Promise<string> {
  const store = useWorkspace.getState;
  const takes = ticked.flatMap((o) => (o.take ? [o.take] : []));
  const said: string[] = [];
  const add = (palette: TerminalPalette): string | null => {
    if (allPalettes().some((p) => p.id === palette.id)) return palette.id;
    const refused = store().saveCustomPalette(palette);
    if (refused) said.push(refused);
    return refused ? null : palette.id;
  };

  if (takes.some((take) => "palette" in take && take.palette)) await palettesOfOtherWindows();
  const look: Partial<Appearance> = {};
  const keys: BindingOverrides = {};
  const chords: BindingOverrides = {};
  const profiles: api.TerminalProfile[] = [];
  for (const take of takes) {
    if (take.kind === "appearance") Object.assign(look, take.patch);
    else if (take.kind === "palette") {
      const themeId = add(take.palette);
      if (themeId) look.themeId = themeId;
    } else if (take.kind === "key") {
      Object.assign(keys, take.patch);
      // After every chord taken away, so an action that lost its own keeps the one it was given.
      chords[take.action] = take.patch[take.action]!;
    }
  }
  let set = Object.keys(look).length + Object.keys(chords).length;
  inOnePress(() => {
    if (Object.keys(look).length > 0) store().setAppearance(look);
    if (Object.keys(chords).length > 0) store().setKeybindings({ ...keys, ...chords });
  });

  const wanted = ticked.filter((o) => o.take?.kind === "profile");
  // Read again each time: the list is saved whole, and another window or an editor may have added to it.
  const now = wanted.length > 0 && (await store().refreshTerminalProfiles()) ? store().terminalProfiles : null;
  if (wanted.length > 0 && now === null) said.push(t("settings.other.profiles.unread"));
  else if (now && wanted.length > 0) {
    const ids = new Set(now.profiles.map((p) => p.id));
    for (const { id: offer, take } of wanted) {
      if (take?.kind !== "profile") continue;
      const stem = idFromName(take.profile.name);
      let id = stem;
      for (let n = 2; ids.has(id); n++) id = `${stem}-${n}`;
      ids.add(id);
      const command = takes.find((c) => c.kind === "command" && c.profile === offer);
      profiles.push({
        ...take.profile,
        id,
        theme_id: take.palette && add(take.palette),
        ...(command?.kind === "command" ? { program: command.program, args: command.args } : {}),
      });
    }
    const saved = await store().saveTerminalProfiles([...now.profiles, ...profiles], now.default_profile ?? null);
    if (saved === null) said.push(t("settings.other.profiles.refused"));
    else set += profiles.length;
  }
  return say(t("settings.other.done", { n: set }), Object.keys({ ...look, ...chords }).length > 0 && canPutBack(), ...said);
}
