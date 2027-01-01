/** Settings, This project: which of Tervin's own screens it has (#1070). */
import { SURFACES } from "@/App";
import { switchExtra, useExtras } from "../../lib/extras";
import { folderName } from "../../lib/foldercolours";
import { t } from "../../lib/strings";
import { NOTE } from "./bodyparts";
import { Group, SwitchRow } from "./controls";

export function ExtrasSection() {
  const now = useExtras((s) => s.now);
  if (!now) return <span className={NOTE}>{t("extras.unanswered")}</span>;
  const { project, readable, screens } = now;
  if (project === null) return <span className={NOTE}>{t("extras.noProject")}</span>;
  const rows = [
    ...SURFACES.filter((surface) => surface.optional).map(({ id, label }) => ({ id: `screen:${id}`, label, hint: undefined })),
    { id: "screen:messageBox", label: t("extras.messageBox"), hint: t("extras.messageBox.line") },
  ];
  return (
    <Group label={t("extras.screens", { project: folderName(project) })} hint={t("extras.screens.line")}>
      <span className={NOTE}>{project}</span>
      {!readable && <span className={NOTE}>{t("extras.unreadable")}</span>}
      {rows.map(({ id, label, hint }) => (
        <SwitchRow
          key={id}
          testId={`extra-${id}`}
          label={label}
          hint={hint}
          on={screens.some((one) => one.id === id && one.on)}
          onChange={(on) => void switchExtra(project, id, on)}
        />
      ))}
    </Group>
  );
}
