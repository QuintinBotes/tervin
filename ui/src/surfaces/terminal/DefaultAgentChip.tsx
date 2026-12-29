/**
 * What a launch would use: which agent, and which model it names.
 *
 * The design calls this the default agent and model, and that is exactly what it says: it
 * is not a report of anything running. A Thread already started keeps whatever it was
 * started with, and the running agents are the Threads column's; this chip answers the question a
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
import { Check, Circle, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { withChord } from "../../App";
import { profileRows, shadowedProfileNote } from "../../lib/profiles";
import type { Keymap } from "../../lib/keymap";
import { t } from "../../lib/strings";
import { tierLabel, tierRung } from "../../lib/threadstate";
import { useWorkspace } from "../../lib/store";

/**
 * Whether a profile is one the user marked sensitive, as a glyph a screen reader gets a name
 * for. A lock is the sensitive one and a plain dot the ordinary one, so the marker is never
 * colour alone, and `accessibility.dom.test.tsx` holds the names.
 */
function ProfileMark({ sensitive }: { sensitive: boolean }) {
  const Icon = sensitive ? Lock : Circle;
  return (
    <Icon
      role="img"
      aria-label={sensitive ? t("defaultAgentChip.sensitiveProfile") : t("defaultAgentChip.ordinaryProfile")}
      className={sensitive ? "size-3 flex-none" : "size-2 flex-none fill-current text-muted-foreground"}
    />
  );
}

/** The hairline between two facts inside one control. */
const SPLIT = <span aria-hidden="true" className="h-3 w-px flex-none bg-border" />;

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
  const title = withChord(keymap, t("defaultAgentChip.defaultAgentAndModelFor"), "agent.profile");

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
    // The wrapper takes what the band leaves it and can shrink to its content's minimum: the
    // runtime and the model yield room first, and the name keeps its own cap.
    <div
      className="tv relative max-w-max min-w-min flex-[1_1_0px]"
      onClick={(e) => e.stopPropagation()}
    >
      <Button
        variant="ghost"
        size="xs"
        className="w-full min-w-0 justify-start font-normal"
        data-testid="default-agent-chip"
        aria-pressed={open}
        title={refused === null ? title : t("defaultAgentChip.noModelIsDrawnBy", { title, refused })}
        onClick={() => setOpen(!open)}
      >
        {profile ? (
          <>
            {/* Whether this profile is one the user marked sensitive. The design draws no
                marker here and this is kept anyway: it is the only place in the chrome that
                says a launch would use a profile the user singled out. */}
            <ProfileMark sensitive={profile.sensitive} />
            {/* The adapter's id, in mono: machine vocabulary should look like it. */}
            <span
              className="max-w-24 min-w-0 overflow-hidden font-mono text-ellipsis whitespace-nowrap text-muted-foreground"
              data-testid="default-agent-runtime"
            >
              {profile.runtime_id}
            </span>
            {SPLIT}
            <span
              className="max-w-[130px] min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"
              data-testid="default-agent-name"
            >
              {profile.name}
            </span>
            {profile.model && refused === null && (
              <>
                {SPLIT}
                <span
                  className="max-w-[130px] min-w-0 overflow-hidden font-mono text-ellipsis whitespace-nowrap text-muted-foreground"
                  data-testid="default-agent-model"
                >
                  {profile.model}
                </span>
              </>
            )}
          </>
        ) : (
          // Not "No agent". There are agents on the machine, quite possibly several: what
          // is absent is a profile saying which one a launch should use, and Settings is
          // where one is written.
          <span className="overflow-hidden text-ellipsis whitespace-nowrap">{t("defaultAgentChip.noAgentProfile")}</span>
        )}
      </Button>

      {open && (
        <div
          ref={menuRef}
          data-testid="agent-profile-menu"
          className="absolute bottom-[calc(100%+4px)] left-0 z-[200] flex w-[300px] flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md outline-none"
          // A group rather than a `menu`: the ARIA menu pattern promises arrow-key
          // navigation and a roving tabindex, and this list is walked with Tab. A role
          // claiming keys that are not implemented is the interface equivalent of a
          // capability claimed on configuration.
          role="group"
          aria-label={t("app.profile.label")}
          tabIndex={-1}
        >
          <div className="flex min-w-0 items-center gap-2 border-b px-4 py-2">
            <span className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">
              {t("app.profile.label")}
            </span>
            {profileChord && <Kbd>{profileChord}</Kbd>}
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
                className="flex w-full min-w-0 items-center gap-2 px-4 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted disabled:opacity-50 aria-selected:bg-accent"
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
                <ProfileMark sensitive={p.sensitive} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{p.name}</span>
                  <span className="min-w-0 overflow-hidden font-mono text-xs text-ellipsis whitespace-nowrap text-muted-foreground">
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
                  <Badge variant="outline" title={tierLabel(tier)}>
                    {tierRung(tier)}
                  </Badge>
                )}
                {/* The word beside the refusal, because a row that is only dimmer is a row
                    somebody reads as "not chosen" rather than "cannot be chosen". */}
                {shadowed && <span className="text-xs text-muted-foreground">{t("defaultAgentChip.duplicateId")}</span>}
                {!shadowed && p.id === s.activeProfileId && (
                  <Check role="img" aria-label={t("defaultAgentChip.selected")} className="size-3.5 flex-none text-primary" />
                )}
              </button>
            );
          })}
          <div className="flex min-w-0 items-center gap-2 px-4 py-2">
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">{t("app.profile.default")}</span>
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                setOpen(false);
                s.setSurface("settings");
              }}
            >{t("defaultAgentChip.manage")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
