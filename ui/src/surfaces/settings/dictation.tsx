/** Settings, Appearance: dictation, and the language it listens for (#1037). */

import { useEffect, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsNote } from "../../design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { Group, SettingRow, SwitchRow } from "./controls";

/** The language's name, or the tag itself where settings.toml holds something that is none. */
function named(tag: string): string {
  try {
    return new Intl.DisplayNames(undefined, { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

export function Dictation() {
  const s = useWorkspace();
  const { dictation: on, dictationLanguage: chosen } = s.appearance;
  return (
    <Group label={t("dictation.settings")} hint={t("dictation.settings.hint")}>
      <SwitchRow
        on={on}
        onChange={(dictation) => s.setAppearance({ dictation })}
        label={t("dictation.settings.switch")}
        hint={t("dictation.settings.switch.hint")}
        testId="dictation"
      />
      <SettingsNote>{t("dictation.settings.programs")}</SettingsNote>
      {on && <Languages chosen={chosen} onChoose={(dictationLanguage) => s.setAppearance({ dictationLanguage })} />}
    </Group>
  );
}

function Languages({ chosen, onChoose }: { chosen: string; onChoose: (tag: string) => void }) {
  const [known, setKnown] = useState<api.DictationLanguage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.dictationLanguages().then(setKnown, (e) => setError(describeError(e)));
  }, []);
  const here = (known ?? []).filter((language) => language.onThisMac);
  const names: Record<string, string> = {
    "": t("dictation.settings.own"),
    // One from settings.toml that macOS does not have here is drawn as what it is.
    ...(chosen ? { [chosen]: known ? t("dictation.settings.absent", { language: named(chosen) }) : named(chosen) } : {}),
    ...Object.fromEntries(here.map(({ tag }) => [tag, named(tag)])),
  };
  return (
    <>
      <SettingRow testId="dictation-language" label={t("dictation.settings.language")} why={t("dictation.settings.language.why")}>
        <Select value={chosen} items={names} onValueChange={(tag) => typeof tag === "string" && onChoose(tag)}>
          <SelectTrigger aria-label={t("dictation.settings.language")} className="w-56">
            <SelectValue>{names[chosen]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Object.entries(names).map(([tag, name]) => (
              <SelectItem key={tag} value={tag}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingRow>
      {error && <SettingsNote>{error}</SettingsNote>}
      {known && known.length > here.length && (
        <SettingsNote>{t("dictation.settings.elsewhere", { n: known.length - here.length })}</SettingsNote>
      )}
    </>
  );
}
