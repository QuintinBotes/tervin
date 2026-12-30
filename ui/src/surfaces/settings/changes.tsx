/**
 * The settings history (#926): what changed, from what to what and when, and one press to
 * put it back.
 *
 * Putting back goes through the setter the setting's own control uses, so it is stored,
 * written to `settings.toml` and recorded as a change like any other. What the list covers
 * is `lib/settingshistory.ts`'s.
 */

import { useRef, useState } from "react";
import { DISCLOSURE_NAMES, type DisclosureLevel } from "../../lib/disclosure";
import { DEFAULT_BINDINGS, formatChord } from "../../lib/keymap";
import {
  APPEARANCE_NAMES,
  READOUT_NAMES,
  SETTINGS_HISTORY_CAP,
  ordinarySettings,
  type SettingChange,
  type SettingValue,
} from "../../lib/settingshistory";
import type { GhosttyField } from "../../lib/ghostty";
import { applySettings } from "../../lib/settingssets";
import { useWorkspace } from "../../lib/store";
import { listed, t } from "../../lib/strings";
import { resolvePalette } from "../../design/themes";
import { ITEM, LIST, NOTE } from "./bodyparts";
import { SettingsButton } from "./controls";
import { collidingWith, labelFor } from "./useSettings";

/** `appearance.fontSize` as its record and its field; an action's id keeps its own dots. */
function split(setting: string): [string, string] {
  const at = setting.indexOf(".");
  return at < 0 ? [setting, ""] : [setting.slice(0, at), setting.slice(at + 1)];
}

function nameOf(setting: string): string {
  const [record, field] = split(setting);
  if (record === "keybindings") return t("settings.changes.chord", { name: labelFor(field, []) });
  if (record === "disclosure") return t("settings.label.howMuchTervinExplains");
  return t(
    record === "readouts"
      ? READOUT_NAMES[field as keyof typeof READOUT_NAMES]
      : APPEARANCE_NAMES[field as keyof typeof APPEARANCE_NAMES],
  );
}

const defaultChord = (id: string) => DEFAULT_BINDINGS.find((b) => b.id === id)?.keys;

function valueOf(setting: string, value: SettingValue): string {
  const [record, field] = split(setting);
  if (record === "keybindings") {
    if (typeof value === "string") return formatChord(value);
    const stock = defaultChord(field);
    return value === undefined && stock
      ? t("settings.changes.chord.default", { value: formatChord(stock) })
      : t("settings.changes.chord.none");
  }
  if (record === "disclosure") return DISCLOSURE_NAMES[value as DisclosureLevel];
  if (value === undefined) return t("settings.changes.unset");
  if (typeof value === "boolean") return value ? t("settings.on") : t("settings.off");
  if (field === "themeId") {
    const { palette, matched } = resolvePalette(String(value));
    return matched ? palette.name : String(value);
  }
  return String(value) || t("settings.changes.empty");
}

/** Put one change back and say so, or say why not. Reads the store again: the row on screen may be old. */
function putBack({ setting, before, after }: SettingChange): string {
  const s = useWorkspace.getState();
  const [record, field] = split(setting);
  const name = nameOf(setting);
  const value = valueOf(setting, before);
  const now = ordinarySettings(s).get(setting);
  if (now !== after) {
    return t("settings.changes.refused.movedOn", { name, value: valueOf(setting, now) });
  }
  if (record === "keybindings") {
    // The recorder's own check: a chord given to something else since is not taken from it.
    const chord = before === undefined ? defaultChord(field) : before;
    const rivals =
      typeof chord === "string"
        ? collidingWith(field, chord, s.keybindings, s.customKeybindings)
        : [];
    if (typeof chord === "string" && rivals.length > 0) {
      return t("settings.changes.refused.chord", {
        value: formatChord(chord),
        rivals: listed(rivals.map((id) => labelFor(id, s.customKeybindings))),
      });
    }
    if (before === undefined) s.resetKeybinding(field);
    else s.setKeybinding(field, before as string | null);
  } else if (record === "disclosure") {
    s.setDisclosure(before as DisclosureLevel);
  } else if (record === "readouts") {
    s.setAppearance({ readouts: { ...s.appearance.readouts, [field]: before } });
  } else if (before === undefined) {
    s.takeFromGhostty(field as GhosttyField);
  } else {
    if (field === "themeId" && !resolvePalette(String(before)).matched) {
      return t("settings.changes.refused.palette", { value });
    }
    s.setAppearance({ [field]: before });
  }
  return t("settings.changes.done", { name, value });
}

/** Put back all of one press that still stands. Together, because two actions can have exchanged keys. */
function putBackPress(press: number): string {
  const s = useWorkspace.getState();
  const now = ordinarySettings(s);
  const rows = (s.settingsHistory ?? []).filter((c) => c.press === press && now.get(c.setting) === c.after);
  const refused = applySettings(rows.map((c) => [c.setting, c.before]));
  return [t("settings.changes.press.done", { n: rows.length }), ...refused].join(" ");
}

export function ChangesSection() {
  const s = useWorkspace();
  const [said, setSaid] = useState("");
  const status = useRef<HTMLParagraphElement>(null);
  const history = s.settingsHistory;
  const now = ordinarySettings(s);
  return (
    <div className="flex min-w-0 flex-col gap-3 py-3">
      <p className={`${NOTE} m-0 max-w-[68ch]`}>
        {t("settings.changes.covers", { n: SETTINGS_HISTORY_CAP })}
      </p>
      <p data-testid="settings-changes-left-out" className={`${NOTE} m-0 max-w-[68ch]`}>
        {t("settings.changes.leftOut")}
      </p>
      {/* Takes the keyboard after a press, because the button pressed is gone from its row
          by then and the focus would fall to the page. */}
      <p
        ref={status}
        role="status"
        tabIndex={-1}
        data-testid="settings-changes-status"
        className="m-0 text-xs"
      >
        {said}
      </p>
      {history === null || history.length === 0 ? (
        <p data-testid="settings-changes-none" className={`${NOTE} m-0`}>
          {t(history === null ? "settings.changes.unread" : "settings.changes.none")}
        </p>
      ) : (
        <ul aria-label={t("settings.changes.list")} className={`${LIST} m-0 list-none p-0`}>
          {history.map((change, index) => {
            const { setting, before, after, at, press } = change;
            const together =
              press !== undefined && history[index - 1]?.press !== press
                ? history.filter((c) => c.press === press && now.get(c.setting) === c.after).length
                : 0;
            const name = nameOf(setting);
            const current = now.get(setting);
            return (
              <li key={`${at}.${setting}`} data-testid="settings-change" className={ITEM}>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium">{name}</span>
                  <span className="break-words">
                    {t("settings.changes.fromTo", {
                      before: valueOf(setting, before),
                      after: valueOf(setting, after),
                    })}
                  </span>
                  <time dateTime={new Date(at).toISOString()} className={NOTE}>
                    {new Date(at).toLocaleString()}
                  </time>
                  {together > 1 && (
                    <span>
                      <SettingsButton
                        variant="ghost"
                        size="inline"
                        testId="settings-change-press"
                        onClick={() => {
                          setSaid(putBackPress(press!));
                          status.current?.focus();
                        }}
                      >
                        {t("settings.changes.press", { n: together })}
                      </SettingsButton>
                    </span>
                  )}
                </div>
                {current === after ? (
                  <SettingsButton
                    variant="ghost"
                    size="band"
                    label={t("settings.changes.putBackNamed", {
                      name,
                      value: valueOf(setting, before),
                    })}
                    onClick={() => {
                      setSaid(putBack(change));
                      status.current?.focus();
                    }}
                  >
                    {t("settings.changes.putBack")}
                  </SettingsButton>
                ) : (
                  <span className={`${NOTE} max-w-[200px] text-right text-pretty`}>
                    {t("settings.changes.movedOn", { value: valueOf(setting, current) })}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
