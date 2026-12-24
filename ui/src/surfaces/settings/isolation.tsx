/**
 * Settings, Isolation defaults (spec 008): what docker answered, the tier and image a launch in
 * this project starts from, and a check that starts containers only when pressed.
 *
 * JSX only: every sentence is `useSettings.ts`'s and every level is the host's. Opening the
 * section sends `read`, which starts no container; only the Check button sends `check_image`.
 *
 * Drawn with Settings' own rows (`controls.tsx`): the design's four (D:1432-1437), then the
 * project's `.tervin/Dockerfile` where there is one, Save, and the check. Extra mounts are
 * listed and not edited; a save from here keeps them.
 *
 * Build image types its line into the focused pane and presses nothing (`writeToPane`). Use
 * this file is the consent: Save records the digest of the text shown, and the host refuses
 * it when the file is no longer those bytes.
 *
 * Every field belongs to the project it was read for. A project switch empties the section and
 * reads again, a reply that arrives for an earlier project is dropped, and a save names the
 * project its fields were read for, which the host refuses when it is no longer the open one.
 */

import { useEffect, useRef, useState } from "react";
import { paneWriteRefusal, writeToPane } from "../../components/TerminalPane";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { GroupedSelect, NOTE } from "./bodyparts";
import { ChoiceRow, SettingRow, SettingsButton as Button, TextField } from "./controls";
import {
  buildLine,
  dockerLines,
  imageLine,
  imageTag,
  mountedLine,
  mountsLine,
  observationLine,
  plainText,
  tierLine,
} from "./useSettings";

const TIERS: { id: api.Isolation; label: string }[] = [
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
  const [mounted, setMounted] = useState<string | null>(null);
  /** The digest of the Dockerfile text on screen when Use this file was pressed. */
  const [consent, setConsent] = useState<string | null>(null);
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
    setMounted(null);
    setConsent(null);
  }

  const saved = status?.defaults.state === "read" ? status.defaults.defaults : null;
  const fill = (answer: api.IsolationStatus) => {
    setStatus(answer);
    const d = answer.defaults.state === "read" ? answer.defaults.defaults : null;
    setTier(d?.default_tier ?? "worktree");
    setImage(d?.image ?? "");
    setConsent(null);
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
    if (project !== null) {
      // Unread is the row without the sentence: what will be mounted is still said.
      void api
        .ledgerRecent()
        .then((runs) => live && setMounted(mountedLine(runs, project)))
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
    // `scope` names the project.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      // Consent is to this project's own tag: another typed over it is a tag from Settings.
      const consented = tag === imageTag(expectedProject) ? consent : null;
      await api.isolationDefaultsSave(expectedProject, {
        defaultTier: tier,
        image: tag,
        imageSource: !tag ? null : consented ? "dockerfile" : same ? saved!.image_source : "settings",
        extraMounts: saved?.extra_mounts ?? [],
        consentedDigest: consented ?? (same ? (saved?.consented_digest ?? null) : null),
      });
      const answer = await api.isolationProbe({ kind: "read" });
      if (mine()) fill(answer);
    });

  const check = () =>
    run("Checking: short containers start and are removed, within 75 seconds.", async (mine) => {
      const answer = await api.isolationProbe({ kind: "check_image", profile_id: profileId });
      if (mine()) setStatus(answer);
    });

  const build = (root: string, digest: string) => {
    const s = useWorkspace.getState();
    const paneId = s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId ?? null;
    const pane = paneId === null ? undefined : s.panes[paneId];
    if (!pane) return setProblem("No terminal pane is open to type the build line into.");
    if (pane.remote) {
      return setProblem("The focused pane is on another machine, and this project's file is not there.");
    }
    const line = buildLine(root, digest);
    if (line === null) {
      return setProblem("This project's path holds a quote or a backslash, which shells quote differently, so no line is typed.");
    }
    const wrote = writeToPane(pane.id, line);
    if (wrote !== "written") {
      return setProblem(paneWriteRefusal(wrote, "The focused pane has no shell to type into."));
    }
    // Where the line is read before anything runs it.
    s.setSurface("terminal");
  };

  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="isolation-section">
      {problem && (
        <p className="text-xs text-foreground" role="alert">
          {problem}
        </p>
      )}
      {busy && <p role="status">{busy}</p>}
      {status === null ? (
        !problem && <p role="status">Reading docker. No container is started.</p>
      ) : (
        <>
          <SettingRow label="Default tier" why={tierLine(status)} testId="isolation-tier">
            <ChoiceRow label="Default tier" value={tier} options={TIERS} onChange={setTier} />
          </SettingRow>
          <SettingRow label="Container image" why={imageLine(status)} testId="isolation-image">
            <TextField
              label="Image tag"
              value={image}
              onChange={setImage}
              placeholder="tervin/project"
              spellCheck={false}
            />
          </SettingRow>
          <SettingRow
            label="Mounts"
            why={[mountsLine(status.defaults), mounted].filter(Boolean).join(" ")}
            testId="isolation-mounts"
          />
          <SettingRow
            label="docker and runsc"
            why={dockerLines(status.probe).join(" ")}
            testId="isolation-docker"
          />
          {project !== null && status.dockerfile && (
            <ProjectDockerfile
              file={status.dockerfile}
              consent={image.trim() === imageTag(project) ? consent : null}
              tag={imageTag(project)}
              onBuild={(digest) => build(project, digest)}
              onUse={(digest) => {
                setImage(imageTag(project));
                setConsent(digest);
              }}
            />
          )}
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
            <GroupedSelect
              label="Profile to check"
              placeholder="Select a profile"
              value={profileId}
              groups={[{ label: "Profiles", rows: profiles.map((p) => ({ id: p.id, label: p.name })) }]}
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
            <p className={NOTE} key={`${o.tier}${o.agent}${o.image_id}${o.destination.daemon_id}`}>
              {observationLine(o)}
            </p>
          ))}
          {status.unconfirmed.map((u) => (
            <p className="text-xs text-foreground" key={u.record}>
              {u.said}
            </p>
          ))}
        </>
      )}
    </div>
  );
}

/** `.tervin/Dockerfile` as it was read: its text, whole, and what can be done with it. */
function ProjectDockerfile({
  file,
  consent,
  tag,
  onBuild,
  onUse,
}: {
  file: NonNullable<api.IsolationStatus["dockerfile"]>;
  /** The digest consented to and not yet saved, if any. */
  consent: string | null;
  tag: string;
  onBuild: (digest: string) => void;
  onUse: (digest: string) => void;
}) {
  if (file.state === "unusable") {
    return <SettingRow label=".tervin/Dockerfile" why={file.reason} testId="isolation-dockerfile" />;
  }
  // Another read may have replaced the text since the press: that text was not consented to.
  const using = consent === file.digest;
  return (
    <>
      <SettingRow
        label=".tervin/Dockerfile"
        why={
          using
            ? `Save records your consent to exactly the text below, SHA-256 ${file.digest}, and pins the image ${tag}.`
            : `This project's own file, SHA-256 ${file.digest}. Read it, build it, then use it. Build image types the docker line into your terminal and does not press Return.`
        }
        testId="isolation-dockerfile"
      >
        <Button variant="ghost" testId="isolation-build" onClick={() => onBuild(file.digest)}>
          Build image
        </Button>
        {!using && (
          <Button variant="ghost" testId="isolation-use" onClick={() => onUse(file.digest)}>
            Use this file
          </Button>
        )}
      </SettingRow>
      <pre
        className="m-0 max-h-64 overflow-auto rounded-md border p-3 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]"
        tabIndex={0}
        aria-label="The text of .tervin/Dockerfile"
        data-testid="isolation-dockerfile-text"
      >
        {plainText(file.text)}
      </pre>
    </>
  );
}
