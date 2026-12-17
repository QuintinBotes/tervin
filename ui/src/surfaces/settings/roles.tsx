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
 * and not one. The tile is one of the design's five shapes and the accent is the Role's one
 * colour, which the tile is drawn in. A Role saved before Tervin recorded a shape has no tile at all, and that is drawn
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
 * **A Role's tools are switches that change nothing yet**, and the sentence under them says
 * so: spec 012 deferred the check that would hold a Thread to them (plan.md D17), and a
 * switch that read as a gate would present a stored word as an enforced one.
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

import { useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { levelWord } from "../../lib/rolelevel";
import { t } from "../../lib/strings";
import { CircleAlert } from "lucide-react";
import { Empty } from "@/design/tervin/Empty";
import { RoleTile } from "@/design/tervin/roles";
import { ChoiceRow, Group, NAME_COLUMN, SettingsButton, SwitchRow, TextField } from "./controls";
import {
  EMPTY_ROLE_FORM,
  ROLE_LEVELS,
  ROLE_READ_HELD,
  ROLE_SUBAGENT_NOTE,
  ROLE_TOOL_KINDS,
  ROLE_TOOLS_NOTE,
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

/** The shape and its word, so a Role's kind is never a glyph alone. */
function RoleMark({ role, colour }: { role: api.RoleGlyph; colour: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <RoleTile role={role} colour={colour} />
      {role[0]!.toUpperCase() + role.slice(1)}
    </span>
  );
}

/** The example shown in the field: text the reader sees, not a colour this file draws. */
const EXAMPLE_HEX = `#${"7C5CFF"}`;

/** The input's own look, for the two boxes that hold a paragraph. */
const TEXTAREA =
  "w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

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
      className="size-3.5 flex-none rounded-sm border"
      style={{ background: colour }}
    />
  );
}

function RoleSkills({ names, onChange }: { names: string[]; onChange: (names: string[]) => void }) {
  const [found, setFound] = useState<string[] | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  // Discovery reads the files in each folder, so even under StrictMode ask once per form.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    async function read() {
      try {
        const { discovered } = await api.skillsList();
        const yours = discovered.skills.filter((s) => s.scope === "user").map((s) => s.name);
        setFound([...new Set(yours)].sort());
      } catch (e) {
        setUnread(describeError(e));
      }
    }
    void read();
  }, []);

  const offered = found?.filter((name) => !names.includes(name)) ?? [];
  return (
    <div className="flex flex-col gap-1" data-testid="role-skills" role="group" aria-label="Skills">
      <span className="text-xs font-medium text-muted-foreground">Skills</span>
      {names.map((name) => (
        <div key={name} data-testid={`role-skill-${name}`} className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 font-mono break-all">{name}</span>
          {found && !found.includes(name) && (
            <span className="text-xs text-muted-foreground">not found</span>
          )}
          <SettingsButton
            variant="ghost"
            size="band"
            label={`Remove ${name}`}
            onClick={() => onChange(names.filter((n) => n !== name))}
          >
            Remove
          </SettingsButton>
        </div>
      ))}
      {offered.length > 0 ? (
        <select
          className="h-8 rounded-lg border border-border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          aria-label="Add a skill"
          value=""
          onChange={(e) => onChange([...names, e.target.value])}
        >
          <option value="" disabled>Add a skill</option>
          {offered.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
      ) : (
        found !== null && (
          <span className="text-xs text-muted-foreground">{t("settings.roleForm.skillsNoneLeft")}</span>
        )
      )}
      {unread !== null && (
        <span className="text-xs text-foreground">{t("settings.agentSkills.unread", { reason: unread })}</span>
      )}
      <span className="text-xs text-muted-foreground">
        {t("settings.roleForm.skillsProject")} {t("settings.roleForm.skillsLaunch")}
      </span>
    </div>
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
      // The form keeps what was typed; the list is read again so Edit opens the Role as
      // another window left it rather than the copy that was just refused (#292).
      if ((e as { code?: string } | null)?.code === "role_changed") await read();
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
    <div className="tv flex min-w-0 flex-col">
      {/* No label of its own: the Advanced row that opens this is named Roles already. */}
      <div className="flex min-w-0 flex-col gap-2 border-t py-3">
        <div className="max-w-[68ch] text-xs text-muted-foreground">{t("settings.roles.hint")}</div>
        {unread && (
          <div className="text-xs text-foreground" data-testid="roles-unread">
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
          <div className="overflow-hidden rounded-lg border divide-y">
            {roles.map((view) => (
              <div
                key={view.role.id}
                data-testid={`role-${view.role.id}`}
                className="p-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {view.role.glyph ? (
                    <RoleMark role={view.role.glyph} colour={view.role.colour} />
                  ) : (
                    <>
                    <Swatch colour={view.role.colour} />
                    // Not a `Custom` tile, and not a blank space either. `Custom` is the
                    // shape somebody picked; nothing at all would be an absence a reader
                    // cannot tell from a tile that failed to draw. The words are the
                    // absence, and they are all there is to say about it.
                    <span className="text-xs text-muted-foreground" data-testid={`role-no-tile-${view.role.id}`}>
                      no tile
                    </span>
                    </>
                  )}
                  <span
                    style={{ width: NAME_COLUMN }}
                    className="flex-none overflow-hidden text-ellipsis whitespace-nowrap"
                  >
                    {view.role.name}
                  </span>
                  <span className="min-h-0 min-w-0 flex-1 overflow-hidden text-xs text-ellipsis whitespace-nowrap text-muted-foreground">
                    {[levelWord(view.role.permission), roleHeldLine(view.usage)].filter(Boolean).join(" · ")}
                  </span>
                  <SettingsButton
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
                  </SettingsButton>
                  <SettingsButton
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
                  </SettingsButton>
                </div>

                {view.role.project_root === "" && (
                  <div className="text-xs text-muted-foreground" data-testid={`role-unbound-${view.role.id}`}>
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
                    className="mt-2 flex min-w-0 flex-col gap-2"
                    data-testid={`role-confirm-${view.role.id}`}
                  >
                    <span className="text-xs text-muted-foreground">{roleDeleteQuestion(confirming.usage)}</span>
                    <div className="flex min-w-0 items-center gap-2">
                      <SettingsButton
                        variant="primary"
                        size="band"
                        testId={`role-delete-confirm-${view.role.id}`}
                        onClick={() => void remove(view)}
                      >
                        Delete {view.role.name}
                      </SettingsButton>
                      <SettingsButton variant="ghost" size="band" onClick={() => setConfirming(null)}>
                        Cancel
                      </SettingsButton>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {roles === null && !unread && (
          <div className="p-2 text-xs text-muted-foreground">
            Reading this project's Roles…
          </div>
        )}

        {outcome && (
          <div className="mt-2 text-xs text-muted-foreground" data-testid="role-deleted">
            {outcome}
          </div>
        )}

        {refusal && (
          <div className="flex min-w-0 items-center gap-2" data-testid="role-refusal">
            <CircleAlert aria-hidden className="size-3.5 flex-none text-muted-foreground" />
            <span className="min-h-0 min-w-0 flex-1 select-text">{refusal}</span>
          </div>
        )}

        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
          {/* The empty state carries the one New role control while the list is empty. */}
          {!(roles !== null && roles.length === 0 && !unread) && (
          <SettingsButton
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
          </SettingsButton>
          )}
          <span className="text-xs text-muted-foreground">
            Kept in the board's database, per project. A Role written before Tervin scoped
            them is offered everywhere until it is saved from one project.
          </span>
        </div>
      </div>

      {form && (
        <Group
          label={form.editing ? `Editing ${form.name || "this Role"}` : "New role"}
          hint={t("settings.roleForm.hint")}
        >
          <div className="flex max-w-[68ch] min-w-0 flex-col gap-3">
            <div className="flex flex-col">
              <TextField
                label="Name"
                testId="role-name"
                value={form.name}
                placeholder="Tester"
                onChange={(name) => setForm({ ...form, name })}
              />
            </div>

            <div className="flex flex-col gap-1" data-testid="role-glyph">
              <span className="text-xs font-medium text-muted-foreground">Tile</span>
              <ChoiceRow<TileChoice>
                label="Tile"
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
                  // Only a Role being edited can be without a shape and saved: the form never
                  // offers "no tile" to a new one.
                  form.editing !== null && form.glyph === null
                    ? "This Role was written before Tervin kept a shape, and keeps having none unless you pick one. Custom is the shape for a Role the other four do not describe."
                    : "The shape is the design's. The accent below is the colour it is drawn in."
                }
              />
              {form.glyph && (
                <div className="mt-2 flex min-w-0 items-center gap-2">
                  <RoleMark role={form.glyph} colour={form.colour} />
                  <span className="text-xs text-muted-foreground">What a Block header and a Thread card will draw.</span>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex min-w-0 items-end gap-2">
                <div className="min-h-0 min-w-0 flex-1">
                  <TextField
                    label={`Accent · a hex colour, ${EXAMPLE_HEX}`}
                    testId="role-colour"
                    value={form.colour}
                    placeholder={EXAMPLE_HEX}
                    spellCheck={false}
                    onChange={(colour) => setForm({ ...form, colour })}
                  />
                </div>
                <Swatch colour={form.colour} />
              </div>
              <span className="text-xs text-muted-foreground">
                The colour the tile is drawn in, and a swatch where there is no tile. Hex,
                because the drawing sets the value directly and one it cannot read would not
                be there. The host refuses those rather than storing one.
              </span>
            </div>

            <div className="flex flex-col gap-1" data-testid="role-mode">
              <span className="text-xs font-medium text-muted-foreground">Default mode</span>
              <ChoiceRow
                label="Default mode"
                options={MODES}
                value={form.defaultMode}
                onChange={(defaultMode) => setForm({ ...form, defaultMode })}
                why="What this Role suggests. A launch uses the Task's own mode, and supervised multi-agent has a plan gate in front of it."
              />
            </div>

            <div className="flex flex-col gap-1" data-testid="role-level">
              <span className="text-xs font-medium text-muted-foreground">Permission level</span>
              <ChoiceRow
                label="Permission level"
                options={ROLE_LEVELS}
                value={form.permission}
                onChange={(permission) => setForm({ ...form, permission })}
                why={`${ROLE_LEVELS.find((level) => level.id === form.permission)?.why} Fixed for a Thread when it is launched.`}
              />
            </div>

            <div className="flex flex-col gap-1" data-testid="role-tools" role="group" aria-label="Tools">
              <span className="text-xs font-medium text-muted-foreground">Tools</span>
              {ROLE_TOOL_KINDS.map((kind) =>
                kind === "read" ? (
                  <SwitchRow
                    key={kind}
                    testId={`role-tool-${kind}`}
                    label={kind}
                    on
                    onChange={() => {}}
                    disabled
                    disabledReason={ROLE_READ_HELD}
                  />
                ) : (
                  <SwitchRow
                    key={kind}
                    testId={`role-tool-${kind}`}
                    label={kind}
                    on={form.tools.includes(kind)}
                    onChange={(on) =>
                      setForm({
                        ...form,
                        tools: ROLE_TOOL_KINDS.filter((k) => (k === kind ? on : form.tools.includes(k))),
                      })
                    }
                  />
                ),
              )}
              <span className="text-xs text-muted-foreground" data-testid="role-tools-note">
                {ROLE_TOOLS_NOTE}
              </span>
            </div>

            <RoleSkills
              key={form.editing?.id}
              names={form.skills}
              onChange={(skills) => setForm({ ...form, skills })}
            />

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground">Instructions</span>
              <textarea
                className={TEXTAREA}
                value={form.instructions}
                data-testid="role-instructions"
                rows={4}
                onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                spellCheck={false}
              />
              <span className="text-xs text-muted-foreground" data-testid="role-instructions-note">
                {t("settings.roleForm.instructions")}
              </span>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground">Handoff rules · one per line</span>
              <textarea
                className={TEXTAREA}
                value={form.handoffRules}
                data-testid="role-handoff"
                rows={2}
                onChange={(e) => setForm({ ...form, handoffRules: e.target.value })}
                spellCheck={false}
              />
              {(() => {
                // The host's words for the saved lines it cannot read, while they are still
                // in the box: the editor keeps no grammar of its own (spec 012 T014).
                const lines = form.handoffRules.split("\n").map((line) => line.trim());
                const unread = (roles?.find((v) => v.role.id === form.editing?.id)?.unreadable_rules ?? [])
                  .filter((text) => lines.includes(text));
                return unread.length > 0 ? (
                  <span className="text-xs text-muted-foreground" data-testid="role-handoff-unreadable">
                    {`${unread.length} ${unread.length === 1 ? "rule" : "rules"} not understood: ${unread.map((text) => `'${text}'`).join(", ")}`}
                  </span>
                ) : null;
              })()}
              <span className="text-xs text-muted-foreground" data-testid="role-handoff-note">
                Kept and not enforced: the launch preview reads them to say which pattern a
                launch runs under, and nothing in this build proposes or launches a handoff.
              </span>
            </label>

            <div className="flex flex-col gap-1">
              <TextField
                label="Subagent policy"
                testId="role-subagent"
                value={form.subagentPolicy}
                placeholder="none"
                onChange={(subagentPolicy) => setForm({ ...form, subagentPolicy })}
              />
              <span className="text-xs text-muted-foreground" data-testid="role-subagent-note">
                {ROLE_SUBAGENT_NOTE}
              </span>
            </div>

            {problem && (
              <div className="flex min-w-0 items-center gap-2" data-testid="role-problem">
                <CircleAlert aria-hidden className="size-3.5 flex-none text-muted-foreground" />
                <span className="min-h-0 min-w-0 flex-1 select-text">{problem}</span>
              </div>
            )}

            <div className="flex min-w-0 items-center gap-2">
              <SettingsButton variant="primary" size="form" testId="role-save" onClick={() => void save()}>
                Save role
              </SettingsButton>
              <SettingsButton variant="ghost" size="form" onClick={() => setForm(null)}>
                Cancel
              </SettingsButton>
            </div>
          </div>
        </Group>
      )}
    </div>
  );
}
