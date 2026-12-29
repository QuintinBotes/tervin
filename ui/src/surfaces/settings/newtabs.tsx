/**
 * What New tab opens, and where a new window, tab and pane start (#982).
 *
 * A row's label is outside its control, so each select names itself.
 */

import { useEffect } from "react";
import { open as chooseFolder } from "@tauri-apps/plugin-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FOLDER_WORDS } from "../../lib/startfolder";
import { describeError, useWorkspace, type Appearance } from "../../lib/store";
import { t, type StringKey } from "../../lib/strings";
import { FOUND_LINE } from "@/design/tervin/Settings";
import { ChoiceRow, ROW_LABEL_COLUMN, SwitchRow } from "./controls";

const FOLDERS = [
  ["newWindowFolder", "settings.label.newWindowFolder"],
  ["newTabFolder", "settings.label.newTabFolder"],
  ["newPaneFolder", "settings.label.newPaneFolder"],
] as const;

/** A value no setting can hold, for the row that opens the folder picker. */
const CHOOSE = "choose";

/** The strip itself: whether it is drawn, and which end of a tab closes it (#1007). */
export function TabStripRows() {
  const a = useWorkspace((s) => s.appearance);
  const { setAppearance } = useWorkspace.getState();
  return (
    <>
      <SwitchRow
        on={a.tabStripHidden}
        onChange={(tabStripHidden) => setAppearance({ tabStripHidden })}
        label={t("settings.label.tabStripHidden")}
        hint={t("settings.tabStripHidden.hint")}
      />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground" style={{ minWidth: ROW_LABEL_COLUMN }}>
          {t("settings.label.tabCloseSide")}
        </span>
        <ChoiceRow
          label={t("settings.label.tabCloseSide")}
          options={(["left", "right"] as const).map((id) => ({ id, label: t(`settings.tabCloseSide.${id}`) }))}
          value={a.tabCloseSide}
          onChange={(tabCloseSide) => setAppearance({ tabCloseSide })}
        />
      </div>
    </>
  );
}

export function NewTabRows() {
  const a = useWorkspace((s) => s.appearance);
  const layouts = useWorkspace((s) => s.layouts);
  const { setAppearance, refreshLayouts, pushNotice } = useWorkspace.getState();
  useEffect(() => {
    if (!useWorkspace.getState().layouts) void refreshLayouts();
  }, [refreshLayouts]);

  const opens: [string, string][] = [
    ["terminal", t("settings.newTab.terminal")],
    ["worktree", t("settings.newTab.worktree")],
    ...(layouts?.configurations ?? []).map((config): [string, string] => [config.id, config.name]),
  ];
  // Said once the list was read: before that nobody knows whether it is gone.
  if (!opens.some(([id]) => id === a.newTabOpens)) {
    opens.push([a.newTabOpens, layouts ? t("settings.newTab.gone") : a.newTabOpens]);
  }

  async function pick(field: (typeof FOLDERS)[number][0]) {
    try {
      const folder = await chooseFolder({ directory: true, multiple: false });
      if (typeof folder === "string") setAppearance({ [field]: folder } as Partial<Appearance>);
    } catch (e) {
      pushNotice(describeError(e));
    }
  }

  return (
    <>
      <Row
        label="settings.label.newTabOpens"
        value={a.newTabOpens}
        options={opens}
        onChange={(newTabOpens) => setAppearance({ newTabOpens })}
      />
      <div {...FOUND_LINE} className="text-xs text-pretty text-muted-foreground">{t("settings.newTab.why")}</div>
      {FOLDERS.map(([field, label]) => {
        const value = a[field];
        const options: [string, string][] = FOLDER_WORDS.map((word) => [word, t(`settings.folder.${word}`)]);
        if (!options.some(([id]) => id === value)) options.push([value, value]);
        options.push([CHOOSE, t("settings.folder.choose")]);
        return (
          <Row
            key={field}
            label={label}
            value={value}
            options={options}
            onChange={(next) =>
              next === CHOOSE ? void pick(field) : setAppearance({ [field]: next } as Partial<Appearance>)
            }
          />
        );
      })}
      <div {...FOUND_LINE} className="text-xs text-pretty text-muted-foreground">{t("settings.folder.why")}</div>
    </>
  );
}

function Row({
  label,
  value,
  options,
  onChange,
}: {
  label: StringKey;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground" style={{ minWidth: ROW_LABEL_COLUMN }}>
        {t(label)}
      </span>
      <Select
        value={value}
        items={Object.fromEntries(options)}
        onValueChange={(next) => next !== null && next !== value && onChange(next)}
      >
        <SelectTrigger size="sm" aria-label={t(label)} className="max-w-full min-w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([id, text]) => (
            <SelectItem key={id} value={id}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
