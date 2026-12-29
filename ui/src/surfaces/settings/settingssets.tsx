/** Named sets of settings (#1015): save, switch, rename and delete. `lib/settingssets.ts` says what is in one. */

import { useEffect, useRef, useState } from "react";
import {
  deleteSet,
  isInForce,
  loadSettingsSets,
  renameSet,
  saveSet,
  switchToSet,
  useSettingsSets,
} from "../../lib/settingssets";
import { useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { ITEM, LIST, LabelledInput, NOTE } from "./bodyparts";
import { SettingsButton } from "./controls";

export function SettingsSetsSection() {
  // Drawn again when a setting changes, because which set is in use is a comparison.
  useWorkspace();
  const sets = useSettingsSets();
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ name: string; to: string } | null>(null);
  const [said, setSaid] = useState("");
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(loadSettingsSets, []);

  /** Say it, and take the keyboard, because the button pressed can be gone from its row. */
  const answer = (sentence: string) => {
    setSaid(sentence);
    status.current?.focus();
  };
  const save = async () => {
    const before = name;
    answer(await saveSet(before));
    setName((now) => (now === before ? "" : now));
  };
  const rename = async () => {
    if (!renaming) return;
    const { name: from, to } = renaming;
    setRenaming(null);
    answer(await renameSet(from, to));
  };

  return (
    <div className="flex min-w-0 flex-col gap-3 py-3">
      <p className={`${NOTE} m-0 max-w-[68ch]`}>{t("settings.sets.hint")}</p>
      <div className="flex min-w-0 flex-wrap items-end gap-2">
        <LabelledInput
          label={t("settings.sets.name")}
          value={name}
          onChange={setName}
          testId="settings-set-name"
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
          }}
        />
        <SettingsButton variant="primary" testId="settings-set-save" onClick={() => void save()}>
          {t("settings.sets.save")}
        </SettingsButton>
      </div>
      <p ref={status} role="status" tabIndex={-1} data-testid="settings-sets-status" className="m-0 text-xs">
        {said}
      </p>
      {sets === null || sets.length === 0 ? (
        <p className={`${NOTE} m-0`}>{t(sets === null ? "settings.sets.unread" : "settings.sets.none")}</p>
      ) : (
        <ul aria-label={t("settings.sets.list")} className={`${LIST} m-0 list-none p-0`}>
          {sets.map((set) => (
            <li key={set.name} className={ITEM} data-testid="settings-set">
              {renaming?.name === set.name ? (
                <>
                  <span className="min-w-0 flex-1">
                    <LabelledInput
                      label={t("settings.sets.renameNamed", { name: set.name })}
                      value={renaming.to}
                      onChange={(to) => setRenaming({ name: set.name, to })}
                      testId="settings-set-rename"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void rename();
                      }}
                    />
                  </span>
                  <SettingsButton variant="ghost" size="inline" onClick={() => void rename()}>
                    {t("settings.sets.rename")}
                  </SettingsButton>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1 break-words">{set.name}</span>
                  {isInForce(set) ? (
                    <span className={NOTE}>{t("settings.sets.inUse")}</span>
                  ) : (
                    <SettingsButton
                      variant="ghost"
                      size="inline"
                      label={t("settings.sets.useNamed", { name: set.name })}
                      onClick={() => answer(switchToSet(set))}
                    >
                      {t("settings.sets.use")}
                    </SettingsButton>
                  )}
                  <SettingsButton
                    variant="ghost"
                    size="inline"
                    label={t("settings.sets.renameNamed", { name: set.name })}
                    onClick={() => setRenaming({ name: set.name, to: set.name })}
                  >
                    {t("settings.sets.rename")}
                  </SettingsButton>
                  <SettingsButton
                    variant="ghost"
                    size="inline"
                    label={t("settings.sets.deleteNamed", { name: set.name })}
                    onClick={() => void deleteSet(set.name).then(answer)}
                  >
                    {t("settings.sets.delete")}
                  </SettingsButton>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
