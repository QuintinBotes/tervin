/**
 * What this build is: the version, what stays on this machine, the signature refusal, and
 * the handful of chords worth naming.
 *
 * It has no home among the design's eight sections, so it is drawn under Advanced. The
 * report that landed this surface says which control went where.
 */

import { useKeymap, useWorkspace } from "../../lib/store";
import { formatChord } from "../../lib/keymap";
import { t } from "../../lib/strings";
import { Kbd } from "@/components/ui/kbd";
import { Group, SettingRow } from "./controls";
import { NewerVersion } from "./newerversion";

/**
 * The handful of chords About names, by action id rather than by chord.
 *
 * The ids are the list; the keys and the labels come out of the keymap in force, so this
 * cannot disagree with the editor one section above it, and a binding renamed or removed
 * leaves a row out rather than printing a key that no longer does anything.
 */
const ABOUT_SHORTCUTS = [
  "palette.open",
  "tab.new",
  "pane.split.right",
  "pane.split.down",
  "inspector.toggle",
  "search.open",
  "settings.open",
];

export function AboutSection() {
  const s = useWorkspace();
  const keymap = useKeymap();
  return (
    <div className="tv flex min-w-0 flex-col gap-4">
      <div>
        <div className="text-[15px] font-semibold">Tervin</div>
        <div className="text-xs text-muted-foreground">The agent-native terminal workspace.</div>
        {/* Which build this is. A tree built from source has no installer receipt to
            read it off, so this line and the one in the application menu are the whole
            of the answer, and the question is asked whenever somebody is about to
            report something. */}
        {s.environment?.version && (
          <div className="text-xs text-muted-foreground" data-testid="about-version">
            Version {s.environment.version}
          </div>
        )}
      </div>
      <NewerVersion />
      {/* The one place in the interface that makes this claim, and it is held by a test
          rather than by care: `crates/tervin-app/tests/nothing_leaves_this_machine.rs`
          enumerates every outbound call in the Rust crates and asserts a real turn's body
          is exactly the prompt and its attachments. */}
      <Group label={t("settings.label.localFirst")} hint={t("settings.localFirst.hint")}>
        <div className="flex flex-col text-xs text-muted-foreground">
          <span>Workspace database, Blocks, events, and audit log are stored locally.</span>
          <span>No telemetry. No cloud sync. No account.</span>
          {/* The record, and not a count of it. An enumeration spelled out here is a
              second copy of the one in SECURITY.md, and two copies of one list is how the
              pair ends up disagreeing, which it already had; a number is the same defect
              in one word, and the one that stood here had been left behind by two specs
              that added a call site. What the Rust test above holds is the document's
              list and the document's own number, so the document is what this points at. */}
          <span>
            Tervin itself reaches the network only in the places SECURITY.md lists, each
            with what it carries. An agent you run is a separate program and connects to
            its own provider. For each HTTP MCP server you enable, Tervin gives a compatible
            ACP agent the URL and headers, including any bearer token. The agent connects
            to the server.
          </span>
          <span className="font-mono select-text">{s.environment?.home}/.local/share/tervin</span>
        </div>
      </Group>
      {/* Beside the version, which is where the question is asked: a reader who has just
          been told what build this is asks next what vouches for it. The macOS rows turn
          two capabilities down for this reason, but they say so about *those* rows, and
          this is the fact itself.

          `SECURITY.md` is the record and this is one sentence of it, not a summary: the
          checksum defends the wire and the mirror and does not defend against this
          repository being compromised, which is a distinction a settings row cannot
          carry and the document must not lose. */}
      <SettingRow
        testId="signature-refused"
        label={t("settings.label.signature")}
        // A refusal's reason, so what it loses is words and not facts: what is published
        // instead, that the install routes enforce it, and the pointer to where the limit
        // of that is written down. The caveat in the last clause is the load-bearing half,
        // because a checksum defends the wire and the mirror and nothing else, and a row
        // that stated the substitute without it would be selling a checksum as a
        // signature. "on an open-source project" went and the cost stayed: the $99 is the
        // fact, and who is paying it is an argument the row does not have to make.
        why={t("settings.signature.why")}
        refused={t("settings.signature.refused")}
      />
      <Group label={t("settings.label.keyboard")} hint={t("settings.aboutKeyboard.hint")}>
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {ABOUT_SHORTCUTS.map((id) => {
            const binding = keymap.all().find((b) => b.id === id);
            // Absent when the action has been unbound, and the row goes with it. This
            // list was seven literals until the editor landed, and three of them were
            // already wrong: the inspector was named as one chord and bound to another,
            // the activity rail the same, and search the same. A short list of shortcuts
            // is worth having and is not worth maintaining twice.
            if (!binding) return null;
            return (
              <div key={id} className="contents">
                <Kbd>{formatChord(binding.keys)}</Kbd>
                <span>{binding.label}</span>
              </div>
            );
          })}
        </div>
      </Group>
    </div>
  );
}
