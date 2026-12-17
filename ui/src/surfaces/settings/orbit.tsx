import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { SettingsNote } from "@/design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { BusyButton, SettingRow } from "./controls";

export function OrbitDoctorRows() {
  const [doctor, setDoctor] = useState<api.OrbitDoctorView | null>(null);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function check() {
    setChecking(true);
    setProblem(null);
    setDoctor(null);
    try {
      setDoctor(await api.orbitDoctor());
    } catch (error) {
      setProblem(describeError(error));
    } finally {
      setChecking(false);
    }
  }

  return (
    <div data-testid="orbit-doctor">
      <SettingRow label={doctor?.version ? t("orbit.version", { version: doctor.version }) : t("orbit.name")}
        why={t("orbit.check.why")}>
        <BusyButton variant="ghost" busy={checking} busyReason={t("orbit.checking")} onClick={() => void check()}>
          {t("orbit.check")}
        </BusyButton>
      </SettingRow>
      {(problem || doctor?.problem) && <SettingsNote>{problem ?? doctor?.problem}</SettingsNote>}
      {doctor?.checks.map((row) => (
        <SettingRow key={row.id} testId="orbit-doctor-row" label={row.summary} why={row.fix ?? undefined}>
          <Badge variant="outline">{row.status}</Badge>
        </SettingRow>
      ))}
    </div>
  );
}
