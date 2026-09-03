/**
 * The 56px band across the top: the mark, the tab row, the palette pill, and the cluster.
 *
 * The design's own order, left to right, and this file is the composition rather than the
 * band: `design/glow/TopBar` is the three slots and the rule that centres the middle one on
 * the *window* rather than between two clusters of different widths.
 *
 * **The traffic lights are a fact about the platform and they are paid for here.** The
 * window is `titleBarStyle: Overlay` with a hidden title, so macOS draws three buttons over
 * the top-left of the webview and the design's own 16px inset is where the lockup would
 * start in a window with no system buttons over it. The band's padding is that 16; the
 * spacer below is the three buttons. It carries `data-tauri-drag-region`, which is what
 * makes the window draggable at all: the webview covers the title bar, so the native drag
 * region is not reachable, and it is the *cluster* that carries it rather than the band,
 * because Tauri's handler reads the attribute off the element the press landed on: on the
 * band it would be everywhere the controls are not, which is the gaps, and on the cluster
 * it is the region beside the traffic lights where a person actually reaches for a window.
 *
 * **The pill is the one control in this bar that gives way.** The design draws it at 480 by
 * 44 and that is what it is at the standard width, but the bar also holds a tab row of five
 * and a cluster, and `design/columns.test.ts` measures the sum against the 1280 the window
 * config now permits: everything else here is rigid, each for a reason written beside its
 * rule, so the pill is where the difference is taken. What the measurement holds is that it
 * still says its own name and shows its chord at the narrowest window rather than eliding
 * to a glyph.
 *
 * **The right cluster is what the bar had before this task and is not the design's.** The
 * agent profile picker, the waiting chip, the repository chip and the application menu are
 * the controls that were in the bar already, moved rather than rebuilt; task 3 replaces them
 * with the default agent and model chip, the git chip, the token sparkline, the health dot,
 * the bell and the identity. Saying that here is cheaper than discovering it: this cluster
 * is a staging post and not a design decision.
 */

import { useEffect, useRef } from "react";
import { Tabs, TopBar as GlowTopBar, type TabItem } from "../design/glow";
// The derivations and the two live-region sentences are `App.tsx`'s, imported rather than
// copied: two components reading one store is one answer twice, and two components each
// deriving a sentence from a copy of the rule is one answer and a divergence waiting to
// happen.
import {
  finishedElsewhere,
  focusedPaneIsInProject,
  OFF_SCREEN,
  projectName,
  waitingPhrase,
  withChord,
  TAB_SURFACES,
} from "../App";
import { AppMenu } from "../components/AppMenu";
import { Mark, SearchGlyph } from "../components/Mark";
import { profileRows, shadowedProfileNote } from "../components/ThreadPanel";
import type { Keymap } from "../lib/keymap";
import { t } from "../lib/strings";
import { tierLabel, tierRung } from "../lib/threadstate";
import { useWorkspace, type Surface } from "../lib/store";

/**
 * How much of the band the three macOS window buttons take, past its own left inset.
 *
 * 84 is where the design's lockup starts in a window with the buttons over it: the 16px
 * inset the band already has, plus the three of them. So the spacer is the difference, and
 * it is a literal because it is a measurement of the platform rather than a decision this
 * design system makes.
 */
const TRAFFIC_LIGHTS = 68;

/**
 * The palette pill's natural width, which is the design's own 480.
 *
 * A flex basis rather than a width: at the standard 1440 the bar has room for it and this
 * is what it draws, and at the 1280 minimum the tab row and the cluster take the difference
 * out of it. Nothing else in this bar can give way, so a rigid pill would be drawn past the
 * window's right edge instead.
 */
const PALETTE_PILL = 480;

export function TopBar({ keymap, waitingCount }: { keymap: Keymap; waitingCount: number }) {
  const s = useWorkspace();
  // In the store rather than in this component, because ⇧⌘P opens it and `runAction` has
  // only the store to reach.
  const profileOpen = s.profileMenuOpen;
  const setProfileOpen = s.setProfileMenu;
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  // The branch, and only while the focused pane is somewhere it describes. `gitStatus` is
  // the *project's* status, so it is about a repository that is still open while the pane
  // may have walked out of it: `cd ~`, and the bar went on naming a branch over a shell in
  // a directory git has never heard of.
  const git = focusedPaneIsInProject(s) ? s.gitStatus : null;
  const profile = s.agents?.profiles.find((p) => p.id === s.activeProfileId);
  // The adapter's own id, `claude-code`, `acp`, `codex`, and not a prettier name: there is
  // no table of prettier names to read and inventing one here would be a second vocabulary
  // for the same thing.
  const profileRuntime = profile?.runtime_id ?? null;
  const changed = git?.files.filter((f) => f.stage !== "untracked").length ?? 0;
  // Null when the action has been unbound, and each cap below is drawn only when there is a
  // chord to draw: a key cap is a bordered box, and an empty one is a control that says
  // nothing while looking like it should.
  const profileChord = keymap.keysFor("agent.profile");
  const paletteChord = keymap.keysFor("palette.open");
  const agentsChord = keymap.keysFor("surface.agents");

  // Any click outside closes the profile menu.
  useEffect(() => {
    if (!profileOpen) return;
    const close = () => setProfileOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [profileOpen, setProfileOpen]);

  // Opened by ⇧⌘P, the keyboard is wherever it was, in a pane most likely. Focusing the
  // menu is what makes Tab walk its profiles rather than the document behind it, and it is
  // why the menu is in `overlayOpen`: without that the pane would take the keyboard back.
  useEffect(() => {
    if (profileOpen) profileMenuRef.current?.focus();
  }, [profileOpen]);

  // The five, from the one list. A badge here would be a count of what is *inside* a
  // surface, which is a different claim from the rail's amber "waiting on you", and there
  // is no such count in this tree yet: none is drawn rather than the rail's borrowed.
  const tabs: TabItem[] = TAB_SURFACES.map((surface) => ({
    id: surface.id,
    label: surface.label,
  }));

  return (
    <GlowTopBar
      // The rotor lists landmarks out of position, so "banner" alone is the least useful
      // entry in that list. Named for what it holds rather than for where it sits, which is
      // the rule the other two landmarks in this shell follow.
      label="Command bar"
      left={
        <div
          className="row"
          data-testid="zone-topbar-left"
          // The window's drag handle. On this element rather than on the band, because
          // Tauri reads the attribute off the element the press landed on and this is the
          // strip beside the traffic lights where a person reaches for a window.
          data-tauri-drag-region
          style={{ gap: "var(--sp-4)", paddingLeft: TRAFFIC_LIGHTS }}
        >
          {/* The mark and the product's name as text. The wordmark asset is task 5's, and
              until then this is the same lockup the bar has drawn since the redesign: a
              fact about the application, which cannot go stale, where the project name that
              was removed twice went on naming a project the focused pane had left. */}
          <button
            className="lockup"
            data-testid="identity"
            onClick={() => s.setPalette(true)}
            title={[
              s.environment?.project_root ?? "No project",
              // "No git status" rather than "not a repository": `refreshGit` answers null
              // for a directory that is not a repository *and* for a call that failed, and
              // the two are not distinguishable from here.
              git
                ? git.detached
                  ? "detached HEAD"
                  : (git.branch ?? "no branch")
                : "No git status",
              changed > 0 ? `${changed} changed file${changed === 1 ? "" : "s"}` : null,
              "Opens the command palette.",
            ]
              .filter(Boolean)
              .join("\n")}
            style={{ flex: "0 0 auto" }}
          >
            <Mark size={20} />
            <span className="wordmark">tervin</span>
          </button>

          {/* The second rendering of the one list. Five of the twelve, in the order
              `SURFACES` holds them, and the underline slides between them. */}
          <Tabs
            items={tabs}
            value={s.surface}
            onChange={(id) => s.setSurface(id as Surface)}
          />
        </div>
      }
      centre={
        // A button drawn as a field, which is the design's and is not a lie about what it
        // is: pressing it opens the palette, where the typing happens. An `<input>` here
        // would be a second place to type that forwards its first keystroke somewhere else.
        <button
          className="searchfield"
          data-testid="search-field"
          onClick={() => s.setPalette(true)}
          style={{ width: PALETTE_PILL, maxWidth: "100%", height: "var(--h-44)" }}
        >
          <SearchGlyph />
          <span className="grow truncate dim" style={{ textAlign: "left" }}>
            Search commands
          </span>
          {paletteChord && <kbd>{paletteChord}</kbd>}
        </button>
      }
      right={
        <>
          {/* The same sentence as the chip, and the only reason it is written twice: a chip
              that appears is a change nobody is told about. An agent stopping to ask a
              question is the one event in this product that has to reach someone who is not
              looking at the window.

              Polite rather than assertive: the answer is a decision, not an alarm. Empty
              while nothing is waiting, and present in the document either way, which is what
              makes the arrival of the sentence an announcement rather than a new node no
              screen reader was watching. */}
          <span
            data-testid="waiting-announcement"
            role="status"
            aria-live="polite"
            style={OFF_SCREEN}
          >
            {waitingCount > 0 ? waitingPhrase(waitingCount) : ""}
          </span>

          {/* A command that ended somewhere the user is not looking: the second thing in
              this product that happens out of sight and matters, and the one live region a
              screen reader user gets that no sighted user needs. The terminal's own region
              cannot cover it, because xterm clears that region on blur and the pane that
              just finished a build is precisely the pane not narrating it. */}
          <span
            data-testid="finished-announcement"
            role="status"
            aria-live="polite"
            style={OFF_SCREEN}
          >
            {finishedElsewhere(s.finishedBlocks)}
          </span>

          {git && (
            <button
              className="ctl"
              data-testid="identity-branch"
              onClick={() => s.setSurface("review")}
              title={[
                git.detached ? "detached HEAD" : (git.branch ?? "no branch"),
                changed > 0 ? `${changed} changed file${changed === 1 ? "" : "s"}` : null,
                "Opens Review.",
              ]
                .filter(Boolean)
                .join("\n")}
              // `flex` beside the `minWidth`, and without it the `minWidth` does nothing:
              // `.ctl` is `flex: 0 0 auto`, so this button never shrank whatever its
              // minimum was and the `.truncate` spans inside it could never fire. `0 1
              // auto` rather than `1 1 auto`: it gives way under pressure and does not grow
              // into space the bar would rather leave empty.
              style={{ minWidth: 0, flex: "0 1 auto" }}
            >
              <span className="mono truncate" style={{ maxWidth: 120 }}>
                {projectName(s.environment?.project_root)}
              </span>
              <span className="ctl-split" aria-hidden="true" />
              <span className="mono truncate dim" style={{ maxWidth: 130 }}>
                {git.detached ? "detached" : (git.branch ?? "no branch")}
              </span>
              {/* The dirty count, inside the git control rather than beside it: how many
                  files have changed is a fact about this branch. Amber because it is the
                  one part of this control that is a state rather than a name. */}
              {changed > 0 && (
                <span className="row" style={{ gap: 3 }}>
                  <span className="dot dot-amber" aria-hidden="true" />
                  <span className="mono tabular tone-amber">{changed}</span>
                </span>
              )}
            </button>
          )}

          {/* Rendered only while something is actually waiting: a chip that is present and
              empty teaches the eye to stop reading it. No dot inside it beyond the amber
              one that is the whole control's tone, and the dot does not pulse: a thing that
              moves forever in the corner of the eye is the interface asking to be noticed
              rather than saying something. */}
          {waitingCount > 0 && (
            <button
              className="chip-waiting"
              data-testid="waiting-chip"
              onClick={() => s.setSurface("agents")}
              title={t("app.waiting.title")}
            >
              <span className="dot dot-amber" aria-hidden="true" />
              {waitingPhrase(waitingCount)}
              {agentsChord && <kbd>{agentsChord}</kbd>}
            </button>
          )}

          {/* Agent profile: how multiple accounts and installs are switched. */}
          <div style={{ position: "relative" }} onClick={(e) => e.stopPropagation()}>
            <button
              className="ctl"
              data-testid="agent-profile-button"
              onClick={() => setProfileOpen(!profileOpen)}
              title={withChord(keymap, t("app.profile.label"), "agent.profile")}
            >
              {/* Whether this profile is one the user marked sensitive. Amber against teal
                  is the whole of it: the chip beside says the runtime and the profile's
                  name, and neither changes when the mark is set. */}
              <span
                className={`dot ${profile?.sensitive ? "dot-amber" : "dot-teal"}`}
                role="img"
                aria-label={profile?.sensitive ? "sensitive profile" : "ordinary profile"}
              />
              {profileRuntime && (
                <>
                  <span className="mono dim truncate" style={{ maxWidth: 96 }}>
                    {profileRuntime}
                  </span>
                  <span className="ctl-split" aria-hidden="true" />
                </>
              )}
              <span className="truncate" style={{ maxWidth: 130 }}>
                {profile?.name ?? "No agent"}
              </span>
              <span className="dim">▾</span>
            </button>

            {profileOpen && (
              <div
                ref={profileMenuRef}
                data-testid="agent-profile-menu"
                className="overlay-surface col"
                // A group rather than a `menu`: the ARIA menu pattern promises arrow-key
                // navigation and a roving tabindex, and this list is walked with Tab. A
                // role claiming keys that are not implemented is the interface equivalent
                // of a capability claimed on configuration.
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
                {/* `profileRows` and not the list itself, because `agents.toml` can hold
                    two profiles under one id and this menu is where React said so first.
                    Both rows are kept, because the file has two and hiding one would leave
                    nothing on screen saying so, and the second is refused, because every
                    lookup that resolves a profile takes the first match. */}
                {profileRows(s.agents?.profiles ?? []).map(({ profile: p, key, shadowed }) => {
                  // What the profile *is*, from the adapter it names rather than from the
                  // shape of its own fields. Absent when the profile names a runtime the
                  // registry has not got, which is a real state and reads as no claim
                  // rather than as a wrong one.
                  const tier = s.agents?.tiers?.[p.runtime_id];
                  return (
                    <button
                      key={key}
                      className="list-row"
                      disabled={shadowed}
                      title={shadowed ? shadowedProfileNote(p.id, s.agents?.profiles_path) : undefined}
                      // A shadowed row is never the selected one: the selection resolves to
                      // the first profile under this id, which is the row above.
                      aria-selected={!shadowed && p.id === s.activeProfileId}
                      onClick={() => {
                        s.setActiveProfile(p.id);
                        setProfileOpen(false);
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
                          {/* The address, for a profile that launches nothing: it is the
                              only thing an endpoint has to say which server a Thread would
                              reach, and two endpoints are otherwise told apart by their
                              names alone. */}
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
                      {/* The word beside the refusal, because a row that is only dimmer is
                          a row somebody reads as "not chosen" rather than "cannot be
                          chosen". */}
                      {shadowed && <span className="meta">duplicate id</span>}
                      {!shadowed && p.id === s.activeProfileId && (
                        <span className="tone-teal">✓</span>
                      )}
                    </button>
                  );
                })}
                <div className="row" style={{ padding: "var(--sp-2) var(--sp-6)" }}>
                  <span className="meta grow">{t("app.profile.default")}</span>
                  <button
                    className="btn btn-xs"
                    onClick={() => {
                      setProfileOpen(false);
                      s.setSurface("settings");
                    }}
                  >
                    Manage
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* The application menu, which is about Tervin rather than about what is in the
              window: which build this is, and where the keyboard, the log and the
              documentation are. It was in the footer dock, past a divider, and the dock is
              gone; task 3 folds these rows into the identity menu the design draws, and
              until then they are the last thing in the cluster. */}
          <AppMenu keymap={keymap} />
        </>
      }
    />
  );
}
