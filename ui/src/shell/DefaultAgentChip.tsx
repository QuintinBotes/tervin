/**
 * What a launch would use: which agent, and which model it names.
 *
 * The design calls this the default agent and model, and that is exactly what it says: it
 * is not a report of anything running. A Thread already started keeps whatever it was
 * started with, and the running agents are the Deck's; this chip answers the question a
 * person has *before* pressing anything, which is what the next launch will be.
 *
 * **The runtime is the adapter's own id and never a prettier name.** `claude-code`, `acp`,
 * `codex`: there is no table of prettier names in this tree, and inventing one here would
 * be a second vocabulary for the thing every other surface calls by its id.
 *
 * **The model is drawn only where the profile names one**, which is most of the difference
 * between this and the picker it replaces. A profile with no `model` leaves the choice to
 * the runtime's own default, and Tervin does not know what that is until a session reports
 * it, and the status bar draws *that*, out of `thread_info`, for a Thread that exists. A model
 * name guessed here would be the bar claiming to know what a launch has not decided yet.
 *
 * **Nor for a runtime that declared it cannot be told one.** The chip says what a launch would
 * use, and for a runtime whose adapter declares `model_selection: unsupported` nothing sends a
 * model: an ACP agent reads its own configuration, and a profile's `model` written for it is
 * never read. The declaration is the overview's, which arrives before any probe, so the chip
 * is right before discovery is; it is the adapter's own statement and not an observation, and
 * its reason goes into the title. `partial` still draws the model, because it is a choice with
 * a note and not a refusal, and a runtime the overview does not name has declared nothing.
 *
 * The menu under it is the agent profile picker moved rather than rebuilt: the same rows,
 * the same duplicate-id refusal, the same chord. It is in `overlayOpen` because ⇧⌘P opens
 * it and focusing it is what makes Tab walk the profiles rather than the document behind.
 */

import { useEffect, useRef } from "react";
import { Button } from "../design/glow";
import { withChord } from "../App";
import { profileRows, shadowedProfileNote } from "../lib/profiles";
import type { Keymap } from "../lib/keymap";
import { t } from "../lib/strings";
import { tierLabel, tierRung } from "../lib/threadstate";
import { useWorkspace } from "../lib/store";

export function DefaultAgentChip({ keymap }: { keymap: Keymap }) {
  const s = useWorkspace();
  // In the store rather than in this component, because ⇧⌘P opens it and `runAction` has
  // only the store to reach.
  const open = s.profileMenuOpen;
  const setOpen = s.setProfileMenu;
  const menuRef = useRef<HTMLDivElement | null>(null);

  const profile = s.agents?.profiles.find((p) => p.id === s.activeProfileId);
  const profileChord = keymap.keysFor("agent.profile");
  const selection = profile ? s.agents?.model_selection?.[profile.runtime_id] : undefined;
  const refused = selection?.level === "unsupported" ? selection.reason : null;
  const title = withChord(keymap, "Default agent and model for a new launch", "agent.profile");

  // Any click outside closes the menu.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [open, setOpen]);

  // Opened by ⇧⌘P, the keyboard is wherever it was, in a pane most likely. Focusing the
  // menu is what makes Tab walk its profiles rather than the document behind it, and it is
  // why the menu is in `overlayOpen`: without that the pane would take the keyboard back.
  useEffect(() => {
    if (open) menuRef.current?.focus();
  }, [open]);

  return (
    <div className="glow-topbar-agent" onClick={(e) => e.stopPropagation()}>
      <Button
        variant="ghost"
        size="band"
        // The runtime and optional model yield the room; the name retains its own cap.
        // glow.css supplies the intrinsic floor so the branch cannot take this room first.
        shrink
        testId="default-agent-chip"
        pressed={open}
        title={refused === null ? title : `${title}\nNo model is drawn, by the adapter's declaration: ${refused}`}
        onClick={() => setOpen(!open)}
      >
        {profile ? (
          <>
            {/* Whether this profile is one the user marked sensitive. The design draws no
                dot here and this is kept anyway: it is the only place in the chrome that
                says a launch would use a profile the user singled out, and it is a word to
                a screen reader rather than a colour, and `accessibility.dom.test.tsx` holds
                that claim and it predates the cluster. */}
            <span
              className={`dot ${profile.sensitive ? "dot-amber" : "dot-teal"}`}
              role="img"
              aria-label={profile.sensitive ? "sensitive profile" : "ordinary profile"}
            />
            {/* The adapter's id, in the chrome's mono at the chip rung: machine
                vocabulary, and `base.css` already argues that it should look like it. */}
            <span className="mono dim truncate glow-topbar-runtime" data-testid="default-agent-runtime">
              {profile.runtime_id}
            </span>
            <span className="ctl-split" aria-hidden="true" />
            <span className="truncate glow-topbar-agent-name" data-testid="default-agent-name">
              {profile.name}
            </span>
            {profile.model && refused === null && (
              <>
                <span className="ctl-split" aria-hidden="true" />
                <span className="mono dim truncate glow-topbar-model" data-testid="default-agent-model">
                  {profile.model}
                </span>
              </>
            )}
          </>
        ) : (
          // Not "No agent". There are agents on the machine, quite possibly several: what
          // is absent is a profile saying which one a launch should use, and Settings is
          // where one is written.
          <span className="truncate">No agent profile</span>
        )}
      </Button>

      {open && (
        <div
          ref={menuRef}
          data-testid="agent-profile-menu"
          className="overlay-surface col"
          // A group rather than a `menu`: the ARIA menu pattern promises arrow-key
          // navigation and a roving tabindex, and this list is walked with Tab. A role
          // claiming keys that are not implemented is the interface equivalent of a
          // capability claimed on configuration.
          role="group"
          aria-label={t("app.profile.label")}
          tabIndex={-1}
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            right: 0,
            width: 300,
            zIndex: 200,
          }}
        >
          <div
            className="row"
            style={{
              padding: "var(--sp-2) var(--sp-6)",
              borderBottom: "1px solid var(--tervin-line)",
            }}
          >
            <span className="label grow">{t("app.profile.label")}</span>
            {profileChord && <kbd>{profileChord}</kbd>}
          </div>
          {/* `profileRows` and not the list itself, because `agents.toml` can hold two
              profiles under one id and this menu is where React said so first. Both rows
              are kept, because the file has two and hiding one would leave nothing on
              screen saying so, and the second is refused, because every lookup that
              resolves a profile takes the first match. */}
          {profileRows(s.agents?.profiles ?? []).map(({ profile: p, key, shadowed }) => {
            // What the profile *is*, from the adapter it names rather than from the shape
            // of its own fields. Absent when the profile names a runtime the registry has
            // not got, which is a real state and reads as no claim rather than a wrong one.
            const tier = s.agents?.tiers?.[p.runtime_id];
            return (
              <button
                key={key}
                className="list-row"
                disabled={shadowed}
                title={shadowed ? shadowedProfileNote(p.id, s.agents?.profiles_path) : undefined}
                // A shadowed row is never the selected one: the selection resolves to the
                // first profile under this id, which is the row above.
                aria-selected={!shadowed && p.id === s.activeProfileId}
                onClick={() => {
                  s.setActiveProfile(p.id);
                  setOpen(false);
                }}
              >
                <span
                  className={`dot ${p.sensitive ? "dot-amber" : "dot-teal"}`}
                  role="img"
                  aria-label={p.sensitive ? "sensitive profile" : "ordinary profile"}
                />
                <span className="col grow" style={{ gap: "var(--sp-0)" }}>
                  <span className="truncate" style={{ fontSize: "var(--text-control)" }}>
                    {p.name}
                  </span>
                  <span className="mono meta truncate">
                    {/* The address, for a profile that launches nothing: it is the only
                        thing an endpoint has to say which server a Thread would reach, and
                        two endpoints are otherwise told apart by their names alone. */}
                    {Object.entries(p.env)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(" ") ||
                      p.binary ||
                      p.endpoint ||
                      ""}
                  </span>
                </span>
                {tier && (
                  <span className="chip" title={tierLabel(tier)}>
                    {tierRung(tier)}
                  </span>
                )}
                {/* The word beside the refusal, because a row that is only dimmer is a row
                    somebody reads as "not chosen" rather than "cannot be chosen". */}
                {shadowed && <span className="meta">duplicate id</span>}
                {!shadowed && p.id === s.activeProfileId && <span className="tone-teal">✓</span>}
              </button>
            );
          })}
          <div className="row" style={{ padding: "var(--sp-2) var(--sp-6)" }}>
            <span className="meta grow">{t("app.profile.default")}</span>
            <button
              className="btn btn-xs"
              onClick={() => {
                setOpen(false);
                s.setSurface("settings");
              }}
            >
              Manage
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
