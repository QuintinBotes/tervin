/** The interface's language (#1039), a row of the Appearance section under the theme. */

import { useWorkspace } from "../../lib/store";
import { LANGUAGES, languageFor, type LanguageChoice } from "../../lib/language";
import { t } from "../../lib/strings";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsRow } from "../../design/tervin/Settings";

export function LanguageRow() {
  const language = useWorkspace((s) => s.appearance.language);
  const setAppearance = useWorkspace((s) => s.setAppearance);
  // Each language by its own name for itself, so the row can be found by somebody who reads no other.
  const names: Record<string, string> = { en: "English", ...Object.fromEntries(Object.entries(LANGUAGES).map(([tag, { name }]) => [tag, name])) };
  const items = { system: t("settings.language.system.now", { name: names[languageFor("system")]! }), ...names };
  return (
    <SettingsRow label={t("settings.language")} description={t("settings.language.why")} testId="settings-language-row">
      <Select value={language} items={items} onValueChange={(choice) => choice && setAppearance({ language: choice as LanguageChoice })}>
        <SelectTrigger aria-label={t("settings.language")} data-testid="settings-language" className="w-60">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(items).map(([id, name]) => (
            <SelectItem key={id} value={id} lang={id === "system" ? undefined : id}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SettingsRow>
  );
}
