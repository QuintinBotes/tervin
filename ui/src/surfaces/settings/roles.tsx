/**
 * Roles: what a Task is launched as, defined per project.
 *
 * The first and only route in the product that creates one. Everything role-shaped in the
 * interface — the filled tile, the Block header's word, the launch picker, the graph's
 * Roles view — has been drawn and reachable since phase 3 and has had nothing to draw,
 * because `save_role` lived in the store with test callers only. This section is the
 * caller.
 *
 * ## What this section is careful about
 *
 * **The tile and the accent are two different facts**, which is why there are two controls
 * and not one. The tile is one of the design's five shapes and carries the design's own
 * colour, from `.glow-role-*`; the accent is the user's and is drawn as a swatch beside the
 * name. A Role saved before Tervin recorded a shape has no tile at all, and that is drawn
 * as an absence rather than as `Custom`: `Custom` is the shape somebody picked when none of
 * the other four fitted, and using it for "we could not say" is the one thing the five may
 * not be used for.
 *
 * **The count beside a Role is a prediction and the count after a delete is an
 * observation.** They are different questions asked of the host at different moments, and
 * the host keeps two methods for them for that reason. The confirmation states what the
 * delete *would* cost; the line afterwards states what it *did*, and says so when the two
 * differ because another window wrote to the board in between.
 *
 * **Instructions round-trip and change nothing yet**, and the sentence under the box says
 * so. An editable field that silently does nothing is fake parity, which this product
 * rejects by name; saving the text and admitting what reads it is the honest form.
 *
 * ## What is not here
 *
 * No derivation. The sentences are `useSettings.ts`'s, for the reason that module's header
 * gives: a sentence composed in a component is one no unit test can put a value into.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { Button } from "../../design/glow/Button";
import { Empty } from "../../design/glow/Empty";
import { Field } from "../../design/glow/Field";
import { RoleTile } from "../../design/glow/icons";
import { ChoiceRow, Group, NAME_COLUMN } from "./controls";
import {
  EMPTY_ROLE_FORM,
  roleDeleteQuestion,
  roleDeletedLine,
  roleFormOf,
  roleFromForm,
  roleHeldLine,
  type RoleForm,
} from "./useSettings";

/**
 * The row that is not a shape.
 *
 * Offered **only** for a Role that already has no tile, which is the whole of how a row
 * written before the column is renamed, recoloured or bound to a project without somebody
 * being made to invent a shape for it. The host refuses it anywhere else, so this is the
 * interface agreeing with a rule rather than a second copy of one.
 */
const NO_TILE = "no-tile";

/** What the tile control chooses between: the design's five, and the absence. */
type TileChoice = api.RoleGlyph | typeof NO_TILE;

/** The five, in the design's own order. */
const GLYPHS: { id: TileChoice; label: string }[] = [
  { id: "planner", label: "Planner" },
  { id: "coder", label: "Coder" },
  { id: "tester", label: "Tester" },
  { id: "reviewer", label: "Reviewer" },
  { id: "custom", label: "Custom" },
];

/** How a Role runs by default. The Task's own mode is what a launch actually uses. */
const MODES: { id: api.ExecutionMode; label: string }[] = [
  { id: "single_agent", label: "Single agent" },
  { id: "supervised_multi_agent", label: "Supervised" },
];

/** The accent, and the sentence for a Role that has none this build can draw. */
function Swatch({ colour }: { colour: string }) {
  return (
    <span
      aria-hidden="true"
      data-testid="role-swatch"
      // Inline because the value is the user's, which is the one place in this product a
      // colour is not a token: `design/tokens.test.ts` resolves interpolated `var()` and a
      // user string is not one. The border is the chrome's, so a swatch whose colour is
      // near the panel is still a swatch and not a gap.
      style={{
        width: 14,
        height: 14,
        borderRadius: "var(--tervin-radius-chip)",
        background: colour,
        border: "1px solid var(--tervin-line)",
        flex: "none",
      }}
    />
  );
}

export function RolesSection() {
  const [roles, setRoles] = useState<api.RoleView[] | null>(null);
  const [form, setForm] = useState<RoleForm | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The Role a confirmation is open for, with the prediction it was opened on. */
  const [confirming, setConfirming] = useState<{ id: string; usage: api.RoleUsage } | null>(null);
  /** What the last delete actually did, in words. Cleared when anything else happens. */
  const [outcome, setOutcome] = useState<string | null>(null);
  /**
   * A refusal the *list* has to draw, kept apart from the form's.
   *
   * They are two places on the page and one of them is often not on screen: a delete
   * refused while no form is open would otherwise set a message rendered inside the form
   * and be a refusal nobody is shown, which is worse than the delete having failed.
   */
  const [refusal, setRefusal] = useState<string | null>(null);
  /**
   * Why the list below is empty, when the reason is that it was never read.
   *
   * Kept apart from the empty state for `rules.tsx`'s reason: "No Roles are defined in this
   * project" is a claim about the project, and a read that failed is no evidence for it.
   */
  const [unread, setUnread] = useState<string | null>(null);

  function read() {
    return api
      .roleList()
      .then((rows) => {
        setRoles(rows);
        setUnread(null);
      })
      .catch((e) => setUnread(describeError(e)));
  }

  useEffect(() => {
    void read();
  }, []);

  async function save() {
    if (!form) return;
    setProblem(null);
    const built = roleFromForm(form);
    if ("problem" in built) {
      setProblem(built.problem);
      return;
    }
    try {
      await api.roleSave(built.draft);
    } catch (e) {
      // The host's refusals land here beside the form's own: a name another Role holds, a
      // colour the swatch cannot draw, a tile removed from a Role that has one. A reader
      // does not care which side said it.
      setProblem(describeError(e));
      return;
    }
    setForm(null);
    setOutcome(null);
    await read();
  }

  async function remove(view: api.RoleView) {
    setRefusal(null);
    try {
      const did = await api.roleDelete(view.role.id);
      // The prediction the confirmation was opened on, against what the delete counted
      // inside the transaction that did it. The second is what the sentence reports.
      setOutcome(roleDeletedLine(view.role.name, confirming?.usage ?? view.usage, did));
    } catch (e) {
      setRefusal(describeError(e));
    }
    setConfirming(null);
    await read();
  }

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      <Group label={t("settings.label.roles")} hint={t("settings.roles.hint")}>
        {unread && (
          <div className="meta tone-amber" data-testid="roles-unread">
            Tervin could not read this project's Roles, so none are listed. This says
            nothing about which Roles exist: the board's database has them. {unread}
          </div>
        )}

        {roles !== null && roles.length === 0 && !unread && (
          // A control route rather than a path one: unlike a Spec, which is a committed
          // file somebody writes in the repository, a Role is a row this section creates —
          // so the way out is a button on the same screen and not a specification to go
          // and read.
          <div data-testid="roles-empty">
            <Empty
              absent="No Roles are defined in this project"
              route={{
                kind: "control",
                label: "New role",
                onPress: () => {
                  setProblem(null);
                  setRefusal(null);
                  setOutcome(null);
                  setForm({ ...EMPTY_ROLE_FORM });
                },
              }}
            >
              A launch records the Role you pick on the Task, and every Role is this
              project's own.
            </Empty>
          </div>
        )}

        {roles !== null && roles.length > 0 && (
          <div className="field-list">
            {roles.map((view) => (
              <div
                key={view.role.id}
                data-testid={`role-${view.role.id}`}
                style={{ padding: "var(--sp-2)" }}
              >
                <div className="row" style={{ gap: "var(--sp-2)" }}>
                  {view.role.glyph ? (
                    <RoleTile role={view.role.glyph} />
                  ) : (
                    // Not a `Custom` tile, and not a blank space either. `Custom` is the
                    // shape somebody picked; nothing at all would be an absence a reader
                    // cannot tell from a tile that failed to draw. The words are the
                    // absence, and they are all there is to say about it.
                    <span className="meta" data-testid={`role-no-tile-${view.role.id}`}>
                      no tile
                    </span>
                  )}
                  <Swatch colour={view.role.colour} />
                  <span style={{ width: NAME_COLUMN }} className="truncate">
                    {view.role.name}
                  </span>
                  <span className="meta truncate grow">{roleHeldLine(view.usage)}</span>
                  <Button
                    variant="ghost"
                    size="band"
                    testId={`role-edit-${view.role.id}`}
                    onClick={() => {
                      setProblem(null);
                      setRefusal(null);
                      setOutcome(null);
                      setConfirming(null);
                      setForm(roleFormOf(view.role));
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="band"
                    testId={`role-delete-${view.role.id}`}
                    onClick={() => {
                      setOutcome(null);
                      setRefusal(null);
                      setConfirming({ id: view.role.id, usage: view.usage });
                    }}
                  >
                    Delete
                  </Button>
                </div>

                {view.role.project_root === "" && (
                  <div className="meta" data-testid={`role-unbound-${view.role.id}`}>
                    {t("settings.roles.unbound")}
                  </div>
                )}

                {/* The consent, in front of the delete rather than a refusal behind it.
                    `tasks.role_id` is `ON DELETE SET NULL`, so the Tasks keep everything
                    but the Role, and a refusal would often name archived cards nobody can
                    open to change. Both numbers, because one total would name cards that
                    are not on any screen the reader can open. */}
                {confirming?.id === view.role.id && (
                  <div
                    className="col"
                    data-testid={`role-confirm-${view.role.id}`}
                    style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)" }}
                  >
                    <span className="meta">{roleDeleteQuestion(confirming.usage)}</span>
                    <div className="row" style={{ gap: "var(--sp-2)" }}>
                      <Button
                        variant="primary"
                        size="band"
                        testId={`role-delete-confirm-${view.role.id}`}
                        onClick={() => void remove(view)}
                      >
                        Delete {view.role.name}
                      </Button>
                      <Button variant="ghost" size="band" onClick={() => setConfirming(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {roles === null && !unread && (
          <div className="meta" style={{ padding: "var(--sp-2)" }}>
            Reading this project's Roles…
          </div>
        )}

        {outcome && (
          <div className="meta" data-testid="role-deleted" style={{ marginTop: "var(--sp-2)" }}>
            {outcome}
          </div>
        )}

        {refusal && (
          <div className="row" data-testid="role-refusal" style={{ gap: "var(--sp-2)" }}>
            <span className="dot dot-amber" aria-hidden="true" />
            <span className="grow selectable">{refusal}</span>
          </div>
        )}

        <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)" }}>
          <Button
            variant="ghost"
            size="inline"
            testId="role-new"
            onClick={() => {
              setProblem(null);
              setRefusal(null);
              setOutcome(null);
              setConfirming(null);
              setForm({ ...EMPTY_ROLE_FORM });
            }}
          >
            New role
          </Button>
          <span className="meta">
            Kept in the board's database, per project. A Role written before Tervin scoped
            them is offered everywhere until it is saved from one project.
          </span>
        </div>
      </Group>

      {form && (
        <Group
          label={form.editing ? `Editing ${form.name || "this Role"}` : "New role"}
          hint={t("settings.roleForm.hint")}
        >
          <div className="col" style={{ gap: "var(--sp-3)", maxWidth: "68ch" }}>
            <div className="col" style={{ gap: "var(--sp-0)" }}>
              <Field
                label="Name"
                kind="text"
                testId="role-name"
                value={form.name}
                placeholder="Tester"
                onChange={(name) => setForm({ ...form, name })}
              />
            </div>

            <div className="col" style={{ gap: "var(--sp-0)" }} data-testid="role-glyph">
              <span className="meta">Tile</span>
              <ChoiceRow<TileChoice>
                options={
                  // The sixth option exists only where it is already true, so a Role cannot
                  // newly acquire "no tile" from this form. The host refuses it anyway; this
                  // is the control agreeing rather than a second rule.
                  form.editing !== null && form.glyph === null
                    ? [...GLYPHS, { id: NO_TILE, label: "No tile" }]
                    : GLYPHS
                }
                value={form.glyph ?? NO_TILE}
                onChange={(id) => setForm({ ...form, glyph: id === NO_TILE ? null : id })}
                why={
                  form.glyph === null
                    ? "This Role was written before Tervin kept a shape, and keeps having none unless you pick one. Custom is the shape for a Role the other four do not describe."
                    : "The shape and its colour are the design's. The accent below is yours."
                }
              />
              {form.glyph && (
                <div className="row" style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)" }}>
                  <RoleTile role={form.glyph} />
                  <span className="meta">What a Block header and a Thread card will draw.</span>
                </div>
              )}
            </div>

            <div className="col" style={{ gap: "var(--sp-0)" }}>
              <div className="row" style={{ gap: "var(--sp-2)", alignItems: "flex-end" }}>
                <div className="grow">
                  <Field
                    label="Accent · a hex colour, #7C5CFF"
                    kind="text"
                    testId="role-colour"
                    value={form.colour}
                    placeholder="#7C5CFF"
                    spellCheck={false}
                    onChange={(colour) => setForm({ ...form, colour })}
                  />
                </div>
                <Swatch colour={form.colour} />
              </div>
              <span className="meta">
                Drawn as the swatch beside the name. Hex, because the swatch sets the value
                directly, and a value it cannot read is a swatch that is simply not there.
                The host refuses those rather than storing one.
              </span>
            </div>

            <div className="col" style={{ gap: "var(--sp-0)" }} data-testid="role-mode">
              <span className="meta">Default mode</span>
              <ChoiceRow
                options={MODES}
                value={form.defaultMode}
                onChange={(defaultMode) => setForm({ ...form, defaultMode })}
                why="What this Role suggests. A launch uses the Task's own mode, and supervised multi-agent has a plan gate in front of it."
              />
            </div>

            <label className="col" style={{ gap: "var(--sp-0)" }}>
              <span className="meta">Instructions</span>
              <textarea
                value={form.instructions}
                data-testid="role-instructions"
                rows={4}
                onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                spellCheck={false}
              />
              {/* R14, in front of the reader rather than in a report. The whitelist is
                  section 7's: the launch prompt names a role *path* and nothing else, ever,
                  and a Role is a row rather than a file, so there is no path to name. */}
              <span className="meta" data-testid="role-instructions-note">
                Saved and restored, and read by nothing yet. A launch prompt names a role
                file path and nothing else, and a Role is a row in the board's database
                rather than a file, so the prompt says the path is unavailable. No phase in
                the plan changes that on its own: it needs a decision about whether a Role
                gets a file.
              </span>
            </label>

            <label className="col" style={{ gap: "var(--sp-0)" }}>
              <span className="meta">Handoff rules · one per line</span>
              <textarea
                value={form.handoffRules}
                data-testid="role-handoff"
                rows={2}
                onChange={(e) => setForm({ ...form, handoffRules: e.target.value })}
                spellCheck={false}
              />
              <span className="meta" data-testid="role-handoff-note">
                Kept and not enforced: nothing in this build reads them, so a rule here is a
                note to yourself. Phase 6's coordinator is what acts on them.
              </span>
            </label>

            <div className="col" style={{ gap: "var(--sp-0)" }}>
              <Field
                label="Subagent policy"
                kind="text"
                testId="role-subagent"
                value={form.subagentPolicy}
                placeholder="none"
                onChange={(subagentPolicy) => setForm({ ...form, subagentPolicy })}
              />
              <span className="meta">
                What this Role's Thread may start beneath it, in your own words. Kept with
                the handoff rules, and read by the same phase.
              </span>
            </div>

            {problem && (
              <div className="row" data-testid="role-problem" style={{ gap: "var(--sp-2)" }}>
                <span className="dot dot-amber" aria-hidden="true" />
                <span className="grow selectable">{problem}</span>
              </div>
            )}

            <div className="row" style={{ gap: "var(--sp-2)" }}>
              <Button variant="primary" size="form" testId="role-save" onClick={() => void save()}>
                Save role
              </Button>
              <Button variant="ghost" size="form" onClick={() => setForm(null)}>
                Cancel
              </Button>
            </div>
          </div>
        </Group>
      )}
    </div>
  );
}
