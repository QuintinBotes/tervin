/**
 * The composer under the well: two rows, two explicit routes, and one primary button.
 *
 * JSX and nothing else. The route, the label on the button, the sentence above it and
 * every refusal come from `useComposer()`.
 *
 * **Two rows, and the second is a band that holds one row.** `Tervin.dc.html:254-261`
 * draws the whole composer as 64px and one row — a text input and a send button — where
 * ours was four rows and about two hundred. The gap is not drift: the design's composer is
 * a message box and ours is a launcher, and an agent profile, a model and an isolation
 * switch are what start a Thread in a product that actually starts them. Matching 64px by
 * deleting those would be deleting capability to match a picture.
 *
 * So the shape is the prompt at its three-line floor, then the band, then the launch line.
 * **The band was photographed wrapping and the fix was arrangement rather than
 * arithmetic.** The previous pass sized this row against a 576px centre column and never
 * rendered it; measured at 1440x900 with the Threads column and the dock open the
 * column is 708 wide, the band is 696, and the items in it came to 828. Three of those
 * pixels counts were things the design solves by putting them somewhere else, and each one
 * moved rather than shrank: the isolation switch and its 142px of words are on the launch
 * line beside the sentence that states their consequence; the literal runtime id is gone
 * because the picker's own rows already carry it; and neither picker draws a 22px tile at
 * the band rung, which is `Tervin.dc.html:259`'s own chip. The row now measures 481.
 *
 * What the band still cannot hold — a sentence — takes a line of its own, and only when
 * there is a sentence: a permanently reserved empty row is the thing this replaced.
 *
 * **The text entry is a `<textarea>` and that is the one raw control this surface keeps.**
 * The `Input` is a single-line `<input>`, and a prompt is routinely a paragraph: the
 * composer opens at three lines and grows to twenty-four. Everything around the box is
 * composed from the stock components.
 *
 * **The route pair is always on screen with the box.** The design's own rule and
 * `docs/UNIVERSAL-INPUT.md`'s: a destination that has to be found is a destination
 * somebody sends to without reading. It reads *after* the box now rather than before it,
 * which is the order the press happens in — write, see where it goes, send — and it is
 * still one tab stop from the box in either direction.
 */

import { useId, useState } from "react";
import { Kbd } from "@/components/ui/kbd";
import { useKeymap, useWorkspace } from "../../lib/store";
import { DefaultAgentChip } from "./DefaultAgentChip";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { LivePill } from "../../design/tervin/LivePill";
import { RoleTile } from "../../design/tervin/roles";
import { AgentLetters } from "../../components/AgentLetters";
import { PathComplete } from "../../components/PathComplete";
import { StagedAttachment, StagedNotes } from "../../components/PromptMenus";
import { isOff, useExtras } from "../../lib/extras";
import { t } from "../../lib/strings";
import { DictateButton } from "./DictateButton";
import { useComposer, type PickerGroup } from "./useComposer";

/**
 * A picker over the groups a hook describes: the trigger names the chosen row, and a row
 * that cannot be chosen says why beside its name instead of going quiet.
 */
function Picker({
  label,
  groups,
  value,
  onChange,
  placeholder,
  title,
}: {
  label: string;
  groups: PickerGroup[];
  value: string | null;
  onChange: (id: string) => void;
  placeholder: string;
  title?: string;
}) {
  const items = groups.flatMap((group) => group.rows.map((row) => ({ value: row.id, label: row.label })));
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next);
      }}
    >
      <SelectTrigger size="sm" aria-label={label} title={title} className="max-w-56 min-w-0 text-xs">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      {/* As wide as its rows: at the trigger's width a note ran under the tick. */}
      <SelectContent className="w-auto min-w-56">
        {groups.map((group) => (
          <SelectGroup key={group.label}>
            <SelectLabel>{group.label}</SelectLabel>
            {group.rows.map((row) => (
              <SelectItem
                key={row.id}
                value={row.id}
                label={row.label}
                {...(row.unavailable !== undefined ? { disabled: true } : {})}
                title={row.unavailable}
              >
                {row.label}
                {row.note ? <span className="ml-auto max-w-64 text-right text-xs whitespace-normal text-muted-foreground">{row.note}</span> : null}
                {row.unavailable ? (
                  <span className="ml-auto max-w-64 text-right text-xs whitespace-normal text-muted-foreground">{row.unavailable}</span>
                ) : null}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Whether focus leaving the composer went somewhere that is still the composer's: a picker's
 * popup or the agent menu, which are portalled outside it.
 */
function stillComposing(next: EventTarget | null, box: HTMLElement): boolean {
  if (!(next instanceof Element)) return false;
  return (
    box.contains(next) ||
    next.closest('[role="listbox"], [role="dialog"], [role="menu"], [data-slot="select-content"]') !== null
  );
}

export function Composer() {
  const composer = useComposer();
  const keymap = useKeymap();
  const profileMenuOpen = useWorkspace((s) => s.profileMenuOpen);
  const activeThreadId = useWorkspace((s) => s.activeThreadId);
  const reasonId = useId();
  const reason = composer.primary.reason;
  const stopNoteId = useId();
  const [focused, setFocused] = useState(false);
  const boxOff = useExtras((e) => isOff("screen:messageBox", e.now));

  /**
   * One line at rest, the whole launcher while it is in use (`design/screens/Main.html`
   * draws `❯ Message claude-1` and nothing else). Open while it has the keyboard, while
   * anything is typed, staged, held or refused, and while ⇧⌘P's agent menu is up; nothing
   * the expanded composer can do is lost, only folded until the box is focused.
   */
  const expanded =
    focused ||
    composer.prompt !== "" ||
    Boolean(composer.pathQuery) ||
    Boolean(composer.attachmentsLead) ||
    Boolean(composer.heldLine) ||
    Boolean(composer.note) ||
    Boolean(composer.stopNote) ||
    profileMenuOpen;
  const sendChord = keymap.keysFor("composer.send");
  const interruptKeys = composer.interruptChord ? keymap.keysFor(composer.interruptChord) : null;
  const interruptHint = interruptKeys ? (
    <span className="flex flex-none items-center gap-1.5 text-xs text-muted-foreground" data-testid="composer-interrupt-hint">
      <Kbd>{interruptKeys}</Kbd> {t("thread.composer.interrupts")}
    </span>
  ) : null;

  const held = composer.heldLine && (
    <div className="flex min-w-0 flex-col gap-1" data-testid="composer-queue">
      {/* Not "queued by the agent". The runtime has never been told these exist, which
          is exactly why each one can still be cancelled. */}
      <div className="text-xs text-muted-foreground">{composer.heldLine}</div>
      {composer.held.map((entry) => (
        <div key={entry.id} className="flex min-w-0 items-center gap-2">
          <div className="flex min-w-0 flex-1 flex-col">
            {/* One that was not sent is drawn whole, so it can be read and copied. */}
            <span
              className={
                entry.unsent
                  ? "max-h-40 overflow-y-auto whitespace-pre-wrap select-text [overflow-wrap:anywhere]"
                  : "overflow-hidden text-ellipsis whitespace-nowrap"
              }
              data-testid="composer-queued-prompt"
              title={entry.unsent ? undefined : (entry.why ?? undefined)}
            >
              {entry.text}
            </span>
            {entry.unsent && (
              <span className="text-xs text-destructive [overflow-wrap:anywhere]">{entry.unsent}</span>
            )}
          </div>
          {entry.attachments > 0 && (
            <Badge variant="outline" data-testid="composer-queued-attachments">
              {entry.attachmentsLabel}
            </Badge>
          )}
          {entry.onAgain && (
            <Button variant="outline" size="xs" onClick={entry.onAgain}>
              {entry.again}
            </Button>
          )}
          <Button
            variant="ghost"
            size="xs"
            data-testid="composer-queued-cancel"
            title={entry.cancelWhy}
            onClick={entry.onCancel}
          >
            {entry.cancel}
          </Button>
        </div>
      ))}
    </div>
  );

  // Switched off for this project (#1070), and so not drawn unless it holds something that a person
  // could not see or reach otherwise. What else lives here goes on: letters from other agents, and
  // prompts held for the end of a turn, which the hook above releases.
  if (boxOff && !focused && !profileMenuOpen && composer.prompt === "" && !composer.attachmentsLead) {
    return (
      <>
        <AgentLetters threadId={activeThreadId} />
        {held && <div className="tv flex flex-none flex-col gap-2 border-t bg-card p-2">{held}</div>}
      </>
    );
  }

  return (
    <>
    {/* A sibling, so a press on one of these does not unfold the box under it. */}
    <AgentLetters threadId={activeThreadId} />
    <div
      className={`tv flex flex-none flex-col gap-2 border-t ${expanded ? "bg-card p-2" : "bg-background px-3 py-1.5"}`}
      data-testid="composer"
      data-expanded={expanded || undefined}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!stillComposing(event.relatedTarget, event.currentTarget)) setFocused(false);
      }}
    >
      {/* Row one: the prompt. */}
      <div className={expanded ? "relative" : "relative flex min-w-0 items-center gap-2"}>
        {!expanded && (
          <span aria-hidden className="flex-none font-mono text-sm text-primary">
            ❯
          </span>
        )}
        {composer.slashMenu && (
          <div className="absolute inset-x-0 bottom-[calc(100%+0.5rem)] z-40">{composer.slashMenu}</div>
        )}
        {/* Above the box so it never covers what is being typed. */}
        {composer.pathQuery && (
          <div className="absolute inset-x-0 bottom-[calc(100%+0.5rem)] z-40 flex flex-col gap-2">
            {/* The design's mention list, `Tervin.dc.html:242-252`: a panel above the
                composer headed ADDRESS A LIVE THREAD, one row per Thread, the handle in
                mono and the role and state at the right.

                **Above the file list rather than instead of it**, because `@` means both
                things on this route: it addresses a Thread, which is ruling R2's overturned
                half, and it attaches a file, which is what `attachmentsFor` has always
                harvested out of the prompt. R2 recorded that the completer runs on both
                routes and it never has — it is agent-only and always was — so "the Terminal
                route keeps the file picker it has" cannot be met by moving it there without
                deleting file completion from the one route that has it. Both lists answer
                the one token, so typing a path empties this one and typing a name empties
                the other.

                Drawn only where it has rows. An empty panel headed *address a live Thread*
                would be a control offering something the product cannot do right now, and
                there is no sentence to draw in its place: the file list underneath is
                already saying what this `@` can still complete. */}
            {composer.mentions.length > 0 && (
              <div
                className="overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md"
                data-testid="composer-mentions"
              >
                <div className="border-b px-3 py-2 text-xs font-medium text-muted-foreground">
                  {composer.mentionLead}
                </div>
                <div role="listbox" aria-label={t("thread.mention.label")}>
                  {composer.mentions.map((mention) => (
                    <button
                      key={mention.id}
                      role="option"
                      aria-selected={mention.selected}
                      className="flex h-9 w-full items-center gap-2 px-3 text-sm text-muted-foreground aria-selected:bg-accent aria-selected:text-foreground"
                      data-testid="composer-mention"
                      // The Thread's own name in full, which the handle is a capped slug
                      // of and the row has no width to draw beside the state.
                      title={mention.name}
                      // `mousedown` rather than `click`: click fires after blur, which
                      // would already have closed the picker.
                      onMouseDown={(event) => {
                        event.preventDefault();
                        mention.onAccept();
                      }}
                    >
                      {/* Ruling R5: the tile is drawn where the Thread's record names a Role
                          with a glyph (spec 005), and the detail then reads "<Role>, <state>";
                          a Thread with none draws no tile and no role word. Not a neutral grey
                          tile in its place: that is a mark with nothing to mark.

                          The library's 24px tile rather than the design's 18: `RoleTile` is
                          the one role tile the product has and its size is the design's own
                          figure for the Threads card. */}
                      {mention.role !== null && <RoleTile role={mention.role.glyph} colour={mention.role.colour} />}
                      <span
                        data-slot="composer-mention-handle"
                        className="min-w-0 flex-1 overflow-hidden text-left font-mono text-ellipsis whitespace-nowrap"
                      >
                        {mention.handle}
                      </span>
                      <span data-slot="composer-mention-detail" className="ml-auto flex-none text-xs">
                        {mention.detail}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {composer.atSources}

            <PathComplete
              query={composer.pathQuery.query}
              relativeTo={composer.relativeTo}
              selected={composer.pathSelected}
              onCount={composer.onPathCount}
              onAccept={composer.onPathAccept}
            />
          </div>
        )}

        <textarea
          ref={composer.inputRef}
          value={composer.prompt}
          rows={expanded ? composer.rows : 1}
          aria-label={composer.label}
          data-testid="composer-box"
          placeholder={expanded ? composer.placeholder : composer.restingPlaceholder}
          className={
            expanded
              ? "w-full resize-y rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              : "min-w-0 flex-1 resize-none border-0 bg-transparent py-1 font-mono text-sm outline-none placeholder:text-muted-foreground"
          }
          onChange={(event) =>
            composer.onPrompt(event.target.value, event.target.selectionStart ?? 0)
          }
          onClick={(event) =>
            composer.onCaret(event.currentTarget.value, event.currentTarget.selectionStart ?? 0)
          }
          onBlur={composer.onBlur}
          onPaste={(event) => {
            if (composer.onPaste(event.clipboardData)) event.preventDefault();
          }}
          onKeyDown={(event) => {
            const answer = composer.onKey({
              key: event.key,
              shift: event.shiftKey,
              ctrl: event.ctrlKey,
              alt: event.altKey,
              meta: event.metaKey,
            });
            // Unhandled keys reach the platform untouched: swallowing them is how an
            // emulation breaks IME, dead keys and accessibility.
            if (answer === null) return;
            event.preventDefault();
            if (answer !== "picker-accept") return;
            // Accepting a completion, not sending the prompt. The row is pressed rather
            // than the path read out of it, so the picker stays the one place that knows
            // what it is offering — which is now two places, a Thread and a file, and the
            // index is across both: the Thread rows are options and they come first in the
            // DOM, so this is unchanged by the list above it existing.
            // Only this box's own rows: another list can be open elsewhere in the window.
            event.currentTarget.parentElement
              ?.querySelectorAll<HTMLElement>('[role="option"]')
              [composer.pickerSelected]?.dispatchEvent(
                new MouseEvent("mousedown", { bubbles: true }),
              );
          }}
        />
        {/* The design's `esc to interrupt`, drawn only where the runtime says a turn can be
            stopped; Stop beside it is the same act for a pointer. Otherwise the line names
            the chord that sends. */}
        {!expanded && interruptHint}
        {!expanded &&
          (composer.primary.stops ? (
            <Button variant="ghost" size="xs" data-testid="composer-rest-stop" onClick={composer.primary.onPress}>
              {composer.primary.label}
            </Button>
          ) : sendChord && !interruptHint ? (
            <span className="flex flex-none items-center gap-1.5 text-xs text-muted-foreground">
              <Kbd>{sendChord}</Kbd>
              {t("thread.composer.sends")}
            </span>
          ) : null)}
      </div>

      {expanded && (
      <>
      {/* Row two: the band, and it is one row at the width the surface actually draws it.
          `Tervin.dc.html:254`'s own arrangement: the route at the left, the model chip at
          the right against the primary, and everything the design's prototype does not
          have to carry moved off the row rather than shrunk on it. `terminal.css` carries
          the measurement and the one rule that lets a sentence out of the row onto a line
          of its own. */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2" data-testid="composer-band">
        <span role="group" aria-label={composer.routeLabel} data-testid="composer-route">
          <ToggleGroup
            value={[composer.route]}
            onValueChange={(next) => {
              // A press on the chosen route would empty the group; a choice of one stays chosen.
              const picked = next[0];
              if (picked !== undefined && picked !== composer.route) composer.onRoute(picked);
            }}
            spacing={0}
            className="rounded-lg border bg-muted p-0.5"
          >
            {composer.routeOptions.map((option) => (
              <ToggleGroupItem
                key={option.id}
                value={option.id}
                size="sm"
                className="rounded-md px-3 text-xs data-[pressed]:bg-background data-[pressed]:text-foreground"
              >
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </span>

        {/* The picker where there is something to pick, and the absence in its place where
            there is not. A chooser over an empty list is the silent disabled control the
            design system rejects, and the sentence is the honest form of the same fact.

            **It stays in the band, and that is a measurement rather than a preference.**
            The design has no profiles at all, so its band has no picker; ours does, and
            with the isolation switch on the line below and the runtime literal gone the
            row measures 481 of 696 at 1440 with both side columns open. Which agent runs
            this prompt is the most consequential thing the composer decides, and a choice
            that is per-launch does not belong in window chrome that governs every pane. */}
        {composer.hasProfiles && (
          <span data-testid="composer-profile" className="min-w-0">
            <Picker
              label={composer.profileLabel}
              groups={composer.profileGroups}
              value={composer.profileValue}
              onChange={composer.onProfile}
              placeholder={composer.profileLabel}
              title={composer.profileWhy}
            />
          </span>
        )}
        {/* ⇧⌘P's menu, anchored here since the tab band stopped carrying the chip. The
            picker beside it is the pointer's route to the same choice, so the chip is drawn
            only while its menu is open. */}
        {profileMenuOpen && <DefaultAgentChip keymap={keymap} />}
        {composer.profileAbsence !== null && (
          <span className="text-xs text-muted-foreground" data-testid="composer-profile-absence">
            {composer.profileAbsence}
          </span>
        )}

        {/* An element rather than `margin-left: auto` on the button, because the pill
            beside it travels with it and is not always drawn: the rule would otherwise
            have to move between two elements depending on which of them came first. */}
        <span className="min-w-0 flex-1 basis-0" aria-hidden="true" />

        {/* Only where the adapter offers models *and* the running runtime lets one be
            chosen. Where it reported that it cannot, the reason takes the control's place:
            that is the capability model doing the job it exists for, rather than a picker
            whose choice the next Thread would silently ignore.

            At the right of the band against the primary, which is where `:259` draws it —
            the model is the one launch flag a reader changes between two sends, so it sits
            where the press is rather than at the far end from it. */}
        {composer.hasModels && composer.modelUnsupported === null && (
          <span data-testid="composer-model" title={composer.modelWhy} className="min-w-0">
            <Picker
              label={composer.modelLabel}
              groups={composer.modelGroups}
              value={composer.modelValue}
              onChange={composer.onModel}
              placeholder={composer.modelPlaceholder}
            />
          </span>
        )}
        {composer.modelUnsupported !== null && (
          <span
            className="order-1 basis-full text-xs text-muted-foreground select-text"
            data-testid="composer-model-unsupported"
          >
            {composer.modelUnsupported}
          </span>
        )}
        {composer.modelAbsent !== null && (
          <span
            className="order-1 basis-full text-xs text-muted-foreground select-text"
            data-testid="composer-model-absent"
          >
            {composer.modelAbsent}
          </span>
        )}

        {/* The one live element on an idle composer is absent: this pill is drawn only
            while the runtime says a turn is in flight, which is what the Stop beside it
            is about. */}
        {composer.primary.stops && <LivePill label={t("composer.turnInFlight")} active />}
        {expanded && interruptHint}
        <DictateButton />
        <Button
          // `stops` and not the label: the label is localised, so a string comparison
          // would have left the button primary-coloured while it stopped a turn in any
          // other locale. The condition itself stays `useComposer`'s: a Stop is offered
          // where the runtime declares `interrupt` supported or partial, never on silence.
          variant={composer.primary.stops ? "destructive" : "default"}
          // The word stays: an icon-only primary is the silent control the design system
          // rejects, and this label is a claim about what the press does.
          data-testid="composer-send"
          onClick={composer.primary.onPress}
          // The reason and the refusal move together: a disabled primary with a sentence
          // is joined to it by `aria-describedby`, and the sentence takes a line of its own
          // under the band below.
          {...(reason !== null || composer.primary.disabled ? { disabled: true } : {})}
          aria-describedby={reason ? reasonId : composer.stopNote ? stopNoteId : undefined}
        >
          {composer.primary.label}
        </Button>
        {/* A partial interrupt's caveat, as text on the line under the band rather than a
            title: Stop is offered and this is what the runtime said it amounts to. */}
        {composer.stopNote ? (
          <span
            id={stopNoteId}
            data-slot="composer-stop-note"
            className="order-1 basis-full text-xs text-muted-foreground"
          >
            {composer.stopNote}
          </span>
        ) : null}
        {/* An empty reason is not a line: the primary is disabled for the whole time the
            prompt is empty, with no sentence, because "type something first" is the box's
            own placeholder rather than a refusal. */}
        {reason ? (
          <span
            id={reasonId}
            data-slot="composer-reason"
            className="order-1 basis-full text-xs text-muted-foreground"
          >
            {reason}
          </span>
        ) : null}
      </div>

      {/* Under the band, and each drawn only where it has something to say. A row that is
          always there and usually empty is the reserved space this composition removed;
          a sentence that only exists in a tooltip is the other way of losing it. */}

      {/* What will leave the machine with this prompt, before it does. `attachmentsFor`
          sends every staged item with the next send, and a staging area the reader cannot
          see is the honesty rule's last clause failing one step back: they are not code
          paths that send what nobody attached, but they are attachments nobody was shown.
          Each is removable, because a list that can only be added to accumulates. */}
      {composer.attachmentsLead && (
        <div className="flex min-w-0 flex-col gap-1" data-testid="composer-attachments">
          <span className="text-xs text-muted-foreground">{composer.attachmentsLead}</span>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {composer.attachments.map((attachment) => (
              <span key={attachment.key} className="flex min-w-0 items-center gap-1">
                {/* `key` and not a filter: an attachment is a label in machine
                    vocabulary rather than something to press, and the chip type is what
                    keeps it out of the tab order. The control beside it is the removal. */}
                <StagedAttachment attachment={attachment.attachment} />
                <Button
                  variant="ghost"
                  size="xs"
                  data-testid="composer-attachment-remove"
                  aria-label={`${attachment.remove} ${attachment.label}`}
                  onClick={attachment.onRemove}
                >
                  {attachment.remove}
                </Button>
              </span>
            ))}
            <Button
              variant="ghost"
              size="xs"
              data-testid="composer-attachments-clear"
              onClick={composer.onAttachmentsClear}
            >
              {composer.attachmentsClear}
            </Button>
          </div>
          {composer.stagedFor && <StagedNotes image={composer.stagedFor.image} />}
        </div>
      )}

      {/* The refusal is shown beside the control it applies to, before the control is
          reached. A disabled button on its own is a silent no. */}
      {composer.note && (
        <div className="text-xs text-foreground" data-testid="composer-turn-limit">
          {composer.note}
        </div>
      )}

      {held}

      {/* The launch line: the isolation switch and the directory it decides, on one line
          under the band.

          **The switch used to be in the band and this is where it belongs.** It was the
          longest item in the row — a 40px `Toggle` and 142px of words — and what those
          words mean is written out in full one line down, because the directory a send
          lands in and whether the agent edits it or a copy of it is one sentence, not two
          facts in two places. The design does not have to solve this: its status strip
          carries a `Worktree` field as a *readout* of the running Thread's isolation
          (`Tervin.dc.html:638`, `activeIso`), and a readout is not a control. Until the
          strip grows the field, the control is here, beside its own consequence, and the
          band is one row.

          The whole line is drawn only where there is a destination, which is the agent
          route: on the terminal route this send fills a pane, there is no launch, and a
          switch that changes nothing about the press beside it is a silent control.

          The path is `wordBreak: break-word` and on its own element, because the band
          centres and elides and a path with its end cut off is the half that says which
          of two checkouts this is. */}
      {composer.destination && (
        <div className="flex items-start gap-2" data-testid="composer-launch">
          <span className="flex flex-none items-center gap-2" title={composer.shareWhy}>
            <Switch
              size="sm"
              checked={composer.shareWorktree}
              onCheckedChange={composer.onShareWorktree}
              aria-label={composer.shareLabel}
            />
            {/* The switch draws no text of its own, so the words and the control are one
                wrapper: separated, it is announced as "switch, on" with nothing saying of
                what. */}
            <span className="text-xs text-muted-foreground">{composer.shareLabel}</span>
          </span>
          <span
            className="min-w-0 flex-1 text-xs break-words text-muted-foreground select-text"
            data-testid="composer-destination"
          >
            {composer.destination}
          </span>
        </div>
      )}

      {composer.routeNote && (
        <div className="text-xs text-muted-foreground" data-testid="composer-route-note">
          {composer.routeNote}
        </div>
      )}
      </>
      )}
    </div>
    </>
  );
}
