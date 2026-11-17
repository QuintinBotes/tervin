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
 *
 * Every field belongs to the project it was read for. A project switch empties the section and
 * reads again, a reply that arrives for an earlier project is dropped, and a save names the
 * project its fields were read for, which the host refuses when it is no longer the open one.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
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
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  const switches = useWorkspace((s) => s.projectSwitches);
  const scope = `${switches}\u0000${project ?? ""}`;
  const [shownFor, setShownFor] = useState(scope);
  const [status, setStatus] = useState<api.IsolationStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tier, setTier] = useState<api.Isolation>("worktree");
  const [image, setImage] = useState("");
  const [profiles, setProfiles] = useState<api.AgentProfile[]>([]);
  const [profileId, setProfileId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  // The scope as of the latest render, so an answer can tell whether it is still this one's.
  const current = useRef(scope);
  current.current = scope;
  // Reset while rendering, so another project's fields are never painted, even for a frame.
  if (scope !== shownFor) {
    setShownFor(scope);
    setStatus(null);
    setProblem(null);
    setTier("worktree");
    setImage("");
    setBusy(null);
  }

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
  }, [scope]);

  // Everything an action changes is dropped once the project it was started in is gone.
  const run = async (what: string, act: (mine: () => boolean) => Promise<void>) => {
    const started = scope;
    const mine = () => current.current === started;
    setBusy(what);
    setProblem(null);
    try {
      await act(mine);
    } catch (error: unknown) {
      if (mine()) setProblem(describeError(error));
    } finally {
      if (mine()) setBusy(null);
    }
  };

  const save = (expectedProject: string) =>
    run("Saving: the image's id is read from docker.", async (mine) => {
      const tag = image.trim() || null;
      const same = tag !== null && tag === saved?.image;
      await api.isolationDefaultsSave(expectedProject, {
        defaultTier: tier,
        image: tag,
        imageSource: tag ? (same ? saved!.image_source : "settings") : null,
        extraMounts: saved?.extra_mounts ?? [],
        consentedDigest: same ? (saved?.consented_digest ?? null) : null,
      });
      const answer = await api.isolationProbe({ kind: "read" });
      if (mine()) fill(answer);
    });

  const check = () =>
    run("Checking: short containers start and are removed, within 75 seconds.", async (mine) => {
      const answer = await api.isolationProbe({ kind: "check_image", profile_id: profileId });
      if (mine()) setStatus(answer);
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
            {busy || project === null ? (
              <Button
                variant="ghost"
                onClick={() => {}}
                disabled
                disabledReason={busy ?? "The open project is not known yet, so there is nowhere to save."}
              >
                Save
              </Button>
            ) : (
              <Button
                variant="ghost"
                testId="isolation-save-button"
                onClick={() => void save(project)}
              >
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
