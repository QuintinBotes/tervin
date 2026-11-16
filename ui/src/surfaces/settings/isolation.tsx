/**
 * Settings, Isolation defaults (spec 008): what docker answered, the tier and image a launch in
 * this project starts from, and a check that starts containers only when pressed.
 *
 * JSX only: every sentence is `useSettings.ts`'s and every level is the host's. Opening the
 * section sends `read`, which starts no container; only the Check button sends `check_image`.
 *
 * Drawn with the setting row this branch has, and only what choosing the tier needs. The
 * design's four rows (D:1432-1437), the mounts row, extra mounts, Dockerfile consent and the
 * Build image line arrive with the redesign; a saved row's extra mounts and consent are kept
 * as they are by a save from here.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { Button } from "../../design/glow/Button";
import { Field } from "../../design/glow/Field";
import { Segmented } from "../../design/glow/Segmented";
import { Select } from "../../design/glow/Select";
import { SettingRow } from "./controls";
import { dockerLines, imageLine, observationLine, savedLine } from "./useSettings";

const TIERS = [
  { id: "worktree", label: "Worktree" },
  { id: "container", label: "Container" },
  { id: "gvisor", label: "gVisor" },
];

export function IsolationSection() {
  const [status, setStatus] = useState<api.IsolationStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tier, setTier] = useState<api.Isolation>("worktree");
  const [image, setImage] = useState("");
  const [profiles, setProfiles] = useState<api.AgentProfile[]>([]);
  const [profileId, setProfileId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const saved = status?.defaults.state === "read" ? status.defaults.defaults : null;
  const fill = (answer: api.IsolationStatus) => {
    setStatus(answer);
    const d = answer.defaults.state === "read" ? answer.defaults.defaults : null;
    setTier(d?.default_tier ?? "worktree");
    setImage(d?.image ?? "");
  };

  useEffect(() => {
    let live = true;
    void api
      .isolationProbe({ kind: "read" })
      .then((answer) => live && fill(answer))
      .catch((error: unknown) => live && setProblem(describeError(error)));
    void api
      .agentsOverview()
      .then((overview) => live && setProfiles(overview.profiles))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const run = async (what: string, act: () => Promise<void>) => {
    setBusy(what);
    setProblem(null);
    try {
      await act();
    } catch (error: unknown) {
      setProblem(describeError(error));
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    run("Saving: the image's id is read from docker.", async () => {
      const tag = image.trim() || null;
      const same = tag !== null && tag === saved?.image;
      await api.isolationDefaultsSave({
        defaultTier: tier,
        image: tag,
        imageSource: tag ? (same ? saved!.image_source : "settings") : null,
        extraMounts: saved?.extra_mounts ?? [],
        consentedDigest: same ? (saved?.consented_digest ?? null) : null,
      });
      fill(await api.isolationProbe({ kind: "read" }));
    });

  const check = () =>
    run("Checking: short containers start and are removed, within 75 seconds.", async () => {
      setStatus(await api.isolationProbe({ kind: "check_image", profile_id: profileId }));
    });

  return (
    <div className="col" data-testid="isolation-section" style={{ gap: "var(--sp-2)" }}>
      {problem && (
        <p className="glow-reason" role="alert">
          {problem}
        </p>
      )}
      {busy && <p role="status">{busy}</p>}
      {status === null ? (
        !problem && <p role="status">Reading docker. No container is started.</p>
      ) : (
        <>
          <SettingRow
            label="docker and runsc"
            why={dockerLines(status.probe).join(" ")}
            testId="isolation-docker"
          />
          <SettingRow label="Default tier" why={savedLine(status.defaults)} testId="isolation-tier">
            <Segmented
              value={tier}
              options={TIERS}
              onChange={(next) => setTier(next as api.Isolation)}
            />
          </SettingRow>
          <SettingRow label="Container image" why={imageLine(status.defaults)} testId="isolation-image">
            <Field
              kind="text"
              label="Image tag"
              value={image}
              onChange={setImage}
              placeholder="tervin/project"
              spellCheck={false}
            />
          </SettingRow>
          <SettingRow label="Save" why="Saved for this project in isolation.toml." testId="isolation-save">
            {busy ? (
              <Button variant="ghost" onClick={() => {}} disabled disabledReason={busy}>
                Save
              </Button>
            ) : (
              <Button variant="ghost" testId="isolation-save-button" onClick={() => void save()}>
                Save
              </Button>
            )}
          </SettingRow>
          <SettingRow
            label="Check the image"
            why="Runs the chosen profile's agent with --version, then one observation container, each under a launch's own flags. Nothing is pulled."
            testId="isolation-check"
          >
            <Select
              label="Profile to check"
              placeholder="Select a profile"
              value={profileId}
              groups={[
                {
                  label: "Profiles",
                  rows: profiles.map((p) => ({
                    id: p.id,
                    label: p.name,
                    initial: p.name.slice(0, 1),
                    colour: "var(--tervin-muted)",
                  })),
                },
              ]}
              onChange={setProfileId}
            />
            {busy || !profileId ? (
              <Button
                variant="ghost"
                onClick={() => {}}
                disabled
                disabledReason={busy ?? "Select a profile to check its agent in the image."}
              >
                Check
              </Button>
            ) : (
              <Button variant="ghost" testId="isolation-check-button" onClick={() => void check()}>
                Check
              </Button>
            )}
          </SettingRow>
          {status.observed.map((o) => (
            <p className="meta" key={`${o.tier}${o.agent}${o.image_id}${o.destination.daemon_id}`}>
              {observationLine(o)}
            </p>
          ))}
          {status.unconfirmed.map((u) => (
            <p className="glow-reason" key={u.record}>
              {u.said}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
