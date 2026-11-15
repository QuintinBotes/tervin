/**
 * The folders the redesign (spec 048) has drawn so far.
 *
 * **Every phase that redraws a folder adds it here.** `tailwind-usage.test.ts` and
 * `motion.test.ts` hold the brief's rules over exactly these, so a folder left out is a
 * folder neither of them reads. Paths are relative to `ui/src`.
 */
export const REDRAWN_FOLDERS = ["components/ui", "design/tervin", "shell"] as const;

/**
 * Single files redrawn where they stand (phase 7).
 *
 * A folder joins only once nothing in it uses an old class name, because Tailwind emits a
 * utility for every word in what it reads. Phase 7 redraws components one file at a time
 * inside folders that still hold old ones, so each converted file is named here and has its
 * own `@source` line in `tailwind.css`; the two lists are held equal like the folders are.
 */
export const REDRAWN_FILES: readonly string[] = [
  "surfaces/runs/RunsSurface.tsx",
  "surfaces/ledger/LedgerSurface.tsx",
  "surfaces/history/PromptsAbout.tsx",
  "surfaces/history/HistorySurface.tsx",
  "surfaces/diagnostics/DebugSurface.tsx",
  "surfaces/board/BoardSurface.tsx",
  "surfaces/agents/AgentsSurface.tsx",
  "main.tsx",
  "surfaces/terminal/ThreadsColumn.tsx",
  "surfaces/terminal/Dock.tsx",
  "surfaces/terminal/Composer.tsx",
  "surfaces/terminal/DefaultAgentChip.tsx",
  "surfaces/terminal/Readouts.tsx",
  "surfaces/terminal/TerminalSurface.tsx",
  "surfaces/terminal/useComposer.ts",
  "surfaces/terminal/useFleet.ts",
  "surfaces/terminal/useThreads.ts",
  "components/TokenSparkline.tsx",
  "quick.tsx",
  "components/Mark.tsx",
  "components/UnbuiltSurface.tsx",
  "components/PaneTree.tsx",
  "components/ApprovalSheet.tsx",
  "components/LaunchModal.tsx",
  "surfaces/review/VerdictBar.tsx",
  "surfaces/review/ReviewSurface.tsx",
  "surfaces/review/useChanges.ts",
  "surfaces/review/useVerdict.ts",
  "components/ContextInspector.tsx",
  "components/ThreadPanel.tsx",
  "components/CommandHistory.tsx",
  "components/DirectoryJump.tsx",
  "components/PasteHistory.tsx",
  "components/PromptHistory.tsx",
  "components/PathComplete.tsx",
  "components/CompletionMenu.tsx",
  "components/SearchOverlay.tsx",
  "components/KeyReference.tsx",
  "components/SavedCommands.tsx",
  "components/FileExplorer.tsx",
  "components/FileView.tsx",
  "components/FileCompare.tsx",
  "components/CodeEditor.tsx",
  "components/GitPanel.tsx",
  "components/ThemeEditor.tsx",
  "lib/pathlabel.tsx",
  "components/BlocksPanel.tsx",
  "components/Workflows.tsx",
  "components/Notebook.tsx",
  "components/Triggers.tsx",
  "surfaces/settings/controls.tsx",
  "surfaces/settings/about.tsx",
  "surfaces/settings/ledger.tsx",
  "surfaces/settings/rules.tsx",
  "surfaces/settings/macos.tsx",
  "surfaces/settings/roles.tsx",
  "surfaces/settings/appearance.tsx",
  "surfaces/settings/bodyparts.tsx",
  "surfaces/settings/agents.tsx",
  "surfaces/settings/keyboard.tsx",
  "surfaces/settings/terminal.tsx",
  "components/UniversalSearch.tsx",
  "components/WorkspaceDirectory.tsx",
  "components/ProjectInstructions.tsx",
  "components/MarkdownView.tsx",
  "components/ConnectionsPanel.tsx",
  "surfaces/specs/SpecsSurface.tsx",
  "surfaces/specs/SpecFiles.tsx",
];

/** Whether a path relative to `ui/src` is one the redesign has drawn. */
export function isRedrawn(name: string): boolean {
  return (
    REDRAWN_FILES.includes(name) ||
    REDRAWN_FOLDERS.some((folder) => name.startsWith(`${folder}/`))
  );
}

/**
 * The redesign's own stylesheets.
 *
 * The tests written for the old system (`chrome`, `geometry`, `motion`, `tokens`) walk
 * every `.css` under `ui/src` and hold `base.css`'s rules over what they find. These two
 * are not written to those rules and are not theirs to read: `theme.test.ts` and
 * `tailwind-usage.test.ts` hold them. `app.css` and `tervin/app.css` replaced `legacy.css`
 * in phase 8: what the page loads, written on theme tokens, so they are the new system's.
 */
export const REDESIGN_SHEETS: readonly string[] = [
  "design/tailwind.css",
  "design/theme.css",
  "design/app.css",
  "design/tervin/app.css",
  "design/tervin/terminal.css",
  "design/tervin/cards.css",
];
