Survey taken 2026-09-02 against the tree while Task 1 was in progress; line numbers drift. Locate by symbol.

# The existing surfaces, for the phase 2 plan

## 1. `AgentDeck.tsx` (1333 lines): the Agents surface

Exports: `BackgroundWork` (293), `agentsHeading` (454), `AgentsHeader` (486), `AgentDeck` (558). "Mission Control" is a `LayoutMode` in store.ts (about 174 to 180) that calls `setSurface("agents")` with the inspector closed; there is no component.

Reads: `st.tasks` (BackgroundWork); `s.threads`, `s.threadsLoaded`, `s.activeThreadId`, `s.pendingApprovals`, `s.agents?.profiles`; `useKeymap().keysFor("thread.new")`; selector `pendingDecisions(s)`; `deckGroup`, `threadStatus` (lib/threadstate), `placementNote` (lib/placement). Actions: `startNewThread`, `setSurface("agents"|"plan")`, `forgetAllThreads`, `openStoredThread`, `setActiveThread`, `renameThread`, `forgetThread`. No `api.*`.

Rows: `AgentsHeader` (`SurfaceHeader` + "New Thread" `.btn`); `.col role="region" aria-label="Deck"`; list bar (`.input` filter, `.meta` count, `.btn.btn-xs.btn-ghost` Clear, Forget-all); `.empty`; filter-empty `.empty` (`deck-filter-empty`); group heading `.label.tabular` (deck-group-{id}, `role="heading"`) + `.chip.tone-amber`; per-Thread `.row.deck-row` (`.dot.dot-{tone}`, title, `.meta.dim.truncate` runtime/path, `.meta.dim.tabular` age, interrupted-or-summary, `.chip.meta` provider-gated; right: `.meta.tone-{tone}` state, gate word, cost; `.btn.btn-xs.btn-ghost.tree-row-action` Plan/Rename/Forget); `BackgroundWork` (`.label.tabular`, per-task `.row` with dot, title, state, progress, elapsed, detail).

Rules to move: `formatElapsed(ms)` (216, duplicated in TasksSurface and BlocksPanel), `observedCost(thread)` (244, walks events for `cost.updated`), `agentsHeading` (454), the `age` IIFE (944), `thirdLine` (960), `providerGated` (957), `TASK_TONE` (84), `GROUPS` order (55: waiting, working, failed, done, idle).

Tests: `app.threadstate.dom.test.tsx` (6), `agentdeck.rename.dom.test.tsx` (5), `empty.dom.test.tsx` (29 shared), `agentdeck.chrome.dom.test.tsx` (4), `surfaces.dom.test.tsx` (119 shared), `agents.dom.test.tsx` (10), `deck.tasks.dom.test.tsx` (13), `agentdeck.surface.dom.test.tsx` (10).

Empty: "No agent Threads yet." (chord `thread.new`); "No Thread matches …" (control Clear).

## 2. `LedgerSurface.tsx` (951 lines)

Exports `LedgerSurface({narrow})` (367), `sealState` (914, shared with Settings). Reads `s.tabs`, `s.activeTabId`, `s.pushNotice`, `s.setSurface`, `s.revealThread`; `api.ledgerRecent(LIMIT)` (379), `api.ledgerVerify()` (395); `gateWasEnforceable`, `OUTCOME_LABEL`, `SealedRun`, `LedgerActor`, `LedgerVerification` from api; `writeToPane`; `Cell, DataRow, DataTable, FilterChip, SurfaceHeader`.

Rows: header (`SurfaceHeader` + seal column: `.mono` state, `.mono.dim` detail, `.btn` Check, disabled Export, `.meta` caveat); controls (`.input`, `FilterChip` x7, `.meta` count); `.meta.tone-green|amber` result; `.empty` "Nothing has run yet."; `DataTable` of runs (who + `.label.dim` role + open-thread, `Cell.mono` command, gate word, outcome, when); no-match state without `.empty` (comment at 848).

Rules: `whoRan(actor)` (118) with `AGENT_NAMES` (96); `stoppable(run)` (171: yes/no/not asked); `duration` (205); `happened` (229: "no result reported" vs "failed"); `when` (260); `FILTERS` (287); `countLine` (895); `sealState` (914).

Tests: `ledger.dom.test.tsx` (36). Empty: chord `pane.new`.

## 3. `ReviewPanel.tsx` (1581 lines)

Exports `ReviewPanel({narrow})` (137), `MARKER_COLUMN` (1258), `PathLabel` (1292), `markerFor` (1569). Reads `s.diffSideBySide`, `s.reviewFile`, `s.setReviewFile`, `s.setDiffSideBySide`, `s.pushNotice`, tabs/panes, `s.environment?.project_root`; `api.gitDiff(mode, path?, root?)` (187, 198), `api.reviewAttribution(root?)` (224), `api.threadWorktrees()` (233), `api.gitApplyHunks(path, mode, [index], reverse, cached, root?)` (1095).

Rows: rail head (`SurfaceHeader`, scope `FilterChip` x3, view/refresh `.btn.btn-ghost`, checkout `<select>`); leftovers band; pane-elsewhere band; file list `.list-row` per `FileRow` (2px seam, marker, `.mono` name, counts, directory, "reviewed"); attribution footer; diff header (`PathLabel`, changed-by, Mark reviewed); diff body (`.empty` states; per-hunk `.row.meta` with stage/unstage/revert; `Unified`/`SideBySide` `.mono.selectable` with gutter and sign).

Rules: `changedFilesTitle` (487), `surfaceLine` (499), `changedBy` (513: null vs none), `emptyStateFor` (844), `scopeWord` (1037), `apply(action)` (1089: stage/unstage/revert to reverse/cached), `bgFor` (1541), `signFor` (1552), `markerFor` (1569; a duplicate in GitPanel collides untracked/unmerged on U; a third copy in ContextInspector at 980: unify into `lib/changekind.ts`).

Tests: `review.dom.test.tsx` (10), `review.attribution.dom.test.tsx` (5), `review.layout.dom.test.tsx` (17), `review.worktree.dom.test.tsx` (7). Empty: path route "the worktree chooser above"; "Select a file to see its diff." (prompt); binary file (unavailable).

## 4. `DebugSurface.tsx` (1464 lines)

Exports `TEXT_FILTER_WAIT_MS` (169), `DebugSurface` (216). Reads `s.logLines`, `s.logAppended`, `s.panes`, `s.blockDiagnostics`, `s.setActiveThread`, `s.setReviewFile`, `s.setSurface`, `readBlockDiagnostics` (1057); `api.blocksQuery({limit: DOCK_BLOCKS})` (1017), `api.on("block://finished")` (1036); `lib/logfeed` (`filterLines`, `hiddenCount`, `sourcesPresent`, `MAX_LOG_LINES`, `NO_LOG_FILTER`), `lib/viewport` (`atLiveEnd`, `describeBehind`), `progressLabel/progressTitle` (BlocksPanel), `PathLabel`, `FilterChip/SurfaceHeader`.

Rows: header + `Chips`; frame (`MatchStrip`, `StatedProgress` per pane); log lines (`.empty` or `Line` rows: time, `EventName`, severity, message, "raw kept"); behind strip + Jump; `DiagnosticsDock` (strip, `GroupHeader` `.list-row` with dot and count, `DiagnosticLine` `.list-row` with `.file-link`, message, source, route word; `.empty` fallbacks).

Rules: `nameAndMessage` (826), `timeOf` (843), `dockRows`/`dockGroups`/`severityRank` (905 to 946), `describeScope` (1241), `ROUTE_WORD` (1308), `SEVERITY_COUNT_WORD` (859).

Tests: `debug.log.dom.test.tsx` (20). Empty: "No log lines yet." (chord `thread.new`); "No line matches this filter." (no-match); "No command in this list reported..." (chord `surface.terminal`); two unavailable states.

## 5. `HistorySurface.tsx` (1016 lines)

Exports `HistorySurface({narrow})` (212), `currentProject()` (1011). Reads `s.historyHost`, `s.setHistoryHost`, `s.blocks`, `s.runningBlocks`, `refreshBlocks(filter)` (293), `historyDetailPlace(s)` (343), `s.historyBlockId`, `s.setHistoryBlock`; `api.blockTagsAll()` (261), `api.blockHostsAll()` (271). Composes `BlocksPanel`, `PromptHistory`; imports `formatBytes/formatDuration/toneForStatus` from BlocksPanel.

Rows: header + `ViewSwitch` (`.segmented` tablist); prompts view (`PromptHistory` + `PromptsAbout`); controls (`.input`, `FilterChip` All/Failed/Slow/Noted/Bookmarked/This project/tags, host `<select>`, count line, detail-elsewhere note); `BlocksPanel` grouped via `SessionHeader` `.panel-header`; `HistoryDetail` disclosure (`.list-row`, `.fact-list`, slowest list, retention prose).

Rules: `countLine` (584), `sessionOf` (627), `SessionHeader` derivation (649), `dayLabel` (704), `clock` (687), `NARROWINGS` (181), `countFor` (318), `currentProject` (1011).

Tests: `blocks-note.dom.test.tsx` (9), `history.detail.dom.test.tsx` (20), `history.host.dom.test.tsx` (8), `connections.forwards.dom.test.tsx` (6), `history.groups.dom.test.tsx` (9), `plan-history.dom.test.tsx` (16), `history.chips.dom.test.tsx` (11). Empty: "Nothing to summarise yet." (kind derived, the one site).

## 6. `PlanSurface.tsx` (1728 lines): folds into Specs in phase 3

Exports `forgetPlanRevisions()` (224), `PlanSurface({narrow})` (228). Reads `s.activeThreadId`, `s.threads`, `s.agents`, `s.pendingApprovals`, `s.tabs`, `s.setMarkdownFile`, `s.revealThreadPane`, `s.prepareHandoff`, `s.setSurface`, `s.pushNotice`; `api.threadSend` (935, 948, 983), `api.planRead` (502), `api.planSave` (861), `api.settingsGet/Set` `plan.view.{threadId}` (466, 486); `deckGroup, threadStatus`, `beginReorderDrag`, `applyStepsToMarkdown, stepsFromMarkdown` (lib/plansteps), `containsPane`; `RunRow, SurfaceHeader`.

Rows: header; status row (`.chip.chip-amber|teal`, revision, `planControls`); document textarea; steps `role="list"` of `.run-row` with skip toggles and touched paths; drag hint; steps-derived textarea; refusals (`.label` + `RunRow`s with `gateWords(authority)`); footer (Approve `.btn.btn-primary`, Send revision, Run in new Thread, guidance).

Rules (a `usePlan` hook): `gateWords` (172), `documentPlan` (532), `planText`/`baseText` (542, 551), `planForNewThread` (584), `availableSteps` (626), `edited` (915), `sendRevision` (927), `approve` (978), `awaitingDecision` (999), `working` (1014), `guidance` (1021), `provenance` (1061), `reorder` (895), two co-dependent effects (665, 710), module-level `revisions` Map (212).

Tests: `plansurface.document.dom.test.tsx` (40), `surfaces.saywhat.dom.test.tsx` (6), `plan-history.dom.test.tsx` (16). Empty: "No Thread selected." (chord `surface.agents`); "This Thread has not proposed a plan." (chord `thread.new`).

## 7. `TasksSurface.tsx` (1712 lines): retired

Exports `TasksSurface({narrow})` (231). Reads `s.tasks`, `s.workflowRuns`, `s.triggerFires`, `s.pendingApprovals`, tabs/panes, `s.setWorkspaceDirOpen`, `s.setWorkflowsOpen`, `s.stepRun`, `s.pushNotice`; `api.workflows()` (302), `api.triggersList()` (314), `api.workflowPlan` (349), `api.commandInspect` (407), `api.pathIndexRebuild()` (1603); `describeLastRun, originKey` (lib/runrecord), `describeStepRun, livePorts, startStepRun, stepStateWord` (lib/steprunner), `triggerSentence, triggerStanding` (lib/triggers); `paneObservability, stepPaneAccess` (TerminalPane).

Three groups: "Runnable sequences" (`SequenceBlock` `.run-row` with `StepLine`s, Run/Cancel), "Triggers" (`TriggerRow`), "Background work" (`TaskRow`, Rebuild index). Rules: `sequenceStanding` (580), `consentLine` (1168, eight branches), `formatElapsed` (206), `recordFor` (534), `TASK_TONE`/`TRIGGER_TONE` (137, 192), `RiskWord` (1336). `BackgroundWork` duplicates AgentDeck's.

Tests: none import it directly; `tasks.surface.dom.test.tsx` (28) via `mountApp()`, `tasks.triggers.dom.test.tsx`, `empty.dom.test.tsx`, `accessibility.dom.test.tsx`. Empty: three path/control routes.

Note `startStepRun` has four callers (Workflows.tsx, Notebook.tsx, TasksSurface.tsx, lib/triggers.ts) and `every_sequence_a_person_did_not_start_names_who_did` asserts set equality with the callers on disk; retiring TasksSurface edits that table.

## 8. `SettingsPanel.tsx` (6156 lines), section list only

`Section` (90 to 102), `SECTIONS` (127), `PAGE_OF` (199), `PAGES` (226), `SECTION_LINES` (257), `sectionName` (279), `InsidePage` (296), `SectionHead` (314), `SettingsPanel` (509), `PageContent` (640), `SectionGroup` (683), `SectionContent` (744); primitives `SettingRow` (6022: `.row.setting-row`, label + `.meta` why + 200px control column), `Field` (6078: `.col`, `.title` label, `.meta` hint, children), `Toggle` (6102: label + checkbox + `.meta` hint via `aria-describedby`). Three parallel `Record<Section,...>` tables want a `sections.ts` config module.

Tests: 29 files import it directly (`settings.*.dom.test.tsx`, `overlays.dom.test.tsx` 7, `surfaces.dom.test.tsx` 119, `indication.dom.test.tsx` 23, `components.dom.test.tsx` 8, `terminal-supervisor-lost.dom.test.tsx` 14, `appearance.ligatures`, `app.renderer`). The rail/page shell is cheap to re-test; a shape change ripples through 29 files.

## 9. `TerminalPane.tsx` (6126 lines), the chrome around the well only

Pane header (`pane-head`, about 4838 to 5027), `BroadcastStrip` (5046), `SecureInputStrip` (5104), `SECURE_INPUT_LABEL` (5138), sticky-command marker (4409 to 4457), `ScrollbackStrip` (5161), `AltScreenStrip` (5322), `BehindStrip` (5391), `ConnectionStrip` (5432). No composer lives here (it is ThreadPanel's; `universal-input.dom.test.tsx` mounts the app).

Rows: header `.row[data-testid=pane-head]` (name, rename input, path, "focused", facts); the strips are `.well-strip.well-mark` bars (broadcast, secure input, sticky command, scrollback with search input, alt-screen two bars, behind + Jump, connection with dot and Reconnect).

Rules: `connectingDetail`/`disconnectedDetail`; strip stacking arithmetic (`BROADCAST_STRIP_H`, z-order secure > broadcast > sticky) wants a declarative status stack.

Tests in scope: `app.panehead.dom.test.tsx` (13), `terminal-altscreen` (7), `terminal-broadcast` (11), `terminal-secureinput` (9), `terminal-scroll` (7), `terminal-scrollback-vi` (18), `terminal-reconnect` (9), `terminal-reattach` (9), `terminal-supervisor-lost` (14), `terminal-restore-copy` (9), `terminal-links` (5); about 25 more files exercise xterm plumbing.

## 10. `ThreadPanel.tsx` (3090 lines), the composer

Exports `ComposerRoute` (46), `ThreadZone` (74), `ProfileRow` (99), `profileRows` (105), `shadowedProfileNote` (124), `ThreadPanel` (131), `abbreviatePath` (1956), `REFUSED_BY` (2368). Composer: route state (176), `chooseRoute` (233), @path completion (206 to 225), composer JSX (about 1130 to 1687), `LaunchPickers` (1707: model/effort/mode selects), Interrupt in the Thread header (951 to 971), `EndThreadButton` (2237).

Reads: `s.activeThreadId`, `s.threads`, `s.composerDrafts`, `s.setComposerDraft`, `s.appearance.composerMode`, `s.agents`, `s.setActiveProfile`, `s.stagedAttachments`, `s.clearAttachments`, `s.returnPlace`, `s.returnFromReveal`, tabs/panes, `s.pushNotice`, `s.cancelQueuedPrompt`, `s.preparedHandoff`, `s.prepareHandoff`, `s.setSurface`; `api.atPathQuery` (220), `api.threadInterrupt` (961), `api.threadStop` (2265), `api.threadSend`; `writeToPane`; `borderForKind, deckGroup, threadStatus`; `SEVERITY_TONE, severityLabel, severityOf`; `placementNote`; `applyEmacs, applyVimNormal, isSubmit`; `containsPane`; `registerFileDropTarget, shellLineForPaths`; `PathComplete`.

Composer rows: `PreparedBriefing`; controls row (Agent|Terminal `.btn.btn-xs` pair with `aria-pressed`, `composer-route-agent|terminal`; profile `<select>`; `.chip.tone-amber` sensitive; `LaunchPickers`; `ModePicker`; share-worktree checkbox; vim chip; reasoning toggle); `PathComplete` popover (agent route only); `<textarea data-testid="thread-composer">` (cmd+enter submits, cmd+i flips route); staged attachments `.chip.chip-teal`; turn-limit `.meta.tone-amber`; queue `thread-queue`; destination `thread-destination`; send row (`thread-route-note|thread-profile-line`, `.btn.btn-primary` `thread-send` with a five-way label: Type into pane / Working… / Hold / Send / Start Thread).

Rules: `profileRows` (105), `shadowedProfileNote` (124), `syncPathQuery` (218), the send-label machine (1658 to 1680), `describe(choices, value)` (1723), `abbreviatePath` (1956), `REFUSED_BY` (2368), `describeOutcome` (2290).

Tests: `app.threadstate` (6), `threadpanel.severity`, `threadpanel.queue`, `threadpanel.turnactive`, `threadpanel.attached`, `threadpanel.continue`, `threadpanel.endthread`, `threadpanel.bypassmode`, `threadpanel.destination`, `threadpanel.reasoning`, `threadpanel.briefing`, `threadpane.route`, `empty` (29), `surfaces` (119), `indication` (23), `agents` (10). Empty: "Describe a task in the composer below..." (chord `composer.send`); "Nothing has happened on this Thread yet" (pending).

## 11. `ContextInspector.tsx` (993 lines)

Reads selectors `inspectorBlockId`, `inspectorRequest`, `inspectorSubjectId`; `api.blockOutput` via `outputFor` cache (221 to 234); `borderForKind, threadStatus, tierRung`; `countOf, formatBytes, formatDuration, OUTPUT_BOX, toneForStatus, truncationReason` (BlocksPanel). Actions `resolveApproval`, `setInspectorOpen`, `setInspectorPin`, `deferApproval`, `setHistoryBlock`, `setReviewFile`, `setSurface`.

Rows: `BlockCard` (dot, `.label`, `command-echo`, outcome/location `.row.meta`, chips, note, output `<pre>` in `OUTPUT_BOX`); `ThreadCard` (dot, name, pin, tier row, title, `PermissionCard` xor settled sentence); `PermissionCard` (`.permission-card` risk-toned border, chips, command, reason, Deny/Approve, "All decisions"); `ActivityCard` (`.label`, `.event-row[data-event-kind]`); `ChangedFiles` (`.file-link` rows).

Rules: `useBlockOutput`/`outputFor` (8-entry LRU, `OUTPUT_SETTLE_MS` 200), `settledSentence` (950, nine branches), `agentName` (928), `markerFor` (980, third copy).

Tests: `app.threadstate` (6), `empty` (29), `history.detail` (20), `indication` (23), `agents` (10), `components.dom` (8). Empty: "No Thread in focus..." (chord `surface.agents`).

## 12. `PaneTree.tsx` (345 lines)

`PaneTree({node, activePaneId, zoomedPaneId, onFocus, onResize, onMoveDivider})` (50). Reads `s.panes[paneId]?.exited|remote`, `clampPaneDim(s.appearance.inactivePaneDim)`, `keysFor("pane.close")`; `beginAxisDrag`. Pure geometry: `div[data-split]` flex, `Divider` (`.handle-col`/`.handle-row`, `role="separator"`), `PaneLeaf` (`.col[data-pane][data-focused]`, remote `.pane-bar`, `TerminalPane`, exited `.pane-bar`, `.pane-dim`). Zoom hides siblings with `display:none` to keep PTYs alive. Tests: `panetree.divider` (4), `terminal-surfaces` (4).

## 13. `BlocksPanel.tsx` (1536 lines)

Exports `BlocksPanel` (324), `truncationReason` (1049), `OUTPUT_BOX` (1061), `countOf` (1448), `progressLabel` (1462), `progressTitle` (1476), `toneForStatus` (1493), `formatDuration` (1508), `formatBytes` (1532); private `formatElapsed` (1524). Reads `s.blocks`, `s.runningBlocks`, `s.panes`, `s.disclosure`, `s.pushNotice`, `s.refreshBlocks`, tabs, `s.setSurface`; `api.commandInspect` (140, `explanationFor` 512-entry LRU), `api.blockOutput` (379), `api.blockSetBookmark` (790), `api.blockSetNote` (967), `api.annotationList/Add/Remove` (1111, 1172, 1185); `writeToPane`.

Rows: `.panel-header` Running + `RunningRow`s; `.empty`; `BlockRow` (`.block-row[.block-row-open][.block-row-selected]`, `.row.block-line` with dot, `.mono` command, chips, host, timing, Bookmark; `.block-explain`; `.block-detail`; expanded: metadata, `NoteField`, `OutputRegion` with numbered gutter and `AnnotationLine`s, actions Copy command/Copy output/Re-run).

Rules: `useGuidedExplanation` (206), `explanationFor` (123 to 149), `recordedHere`/`hostLabel` (163, 182), roving selection (396 to 457), `truncationReason` (1049), `progressLabel`/`progressTitle` (1462, 1476), `toneForStatus` (1493), `countOf` (1448), annotation logic (1087 to 1354, `ANNOTATABLE_LINES` 2000).

Tests: `app.progress`, `empty` (29), `surfaces` (119), `indication` (23), `blocks-capture`, `blocks.guided`, `blocks-annotation`. Empty: "No Blocks match this filter" (no-match); "No Blocks yet." (chord `pane.new`).

## 14. `ApprovalInbox.tsx` (453 lines)

Reads `s.agents?.profiles`, `s.pendingApprovals`, `s.resolveApproval`, `s.deferApproval`; selectors `answerStillReaches`, `pendingDecisions`; `leavesTheWorktree, REACH_LABEL, riskTone`. Rows: header (`.label.tone-teal`, `<h2 class="meta">` count, ordering note); `.empty` or per-request `.row` (who/held/gate `.label`, risk `.chip`, `.mono` action, reach `.meta`, observed/too-late caveats; controls Detail, Allow/Acknowledge, Deny/Record refusal). Rules: `widestReach`/`reachRank`/`REACH_ORDER` (77 to 107: sort by reach), `heldFor` (126), `whoAsked` (152). Tests: `approvals.dom` (12), `approvalinbox.dom` (17). Empty: chord `surface.ledger`.

## 15. `ApprovalSheet.tsx` (855 lines)

Reads `s.pendingApprovals[0]`, `s.resolveApproval`, `lastApprovalAnswer`; `answerStillReaches`, `deferralTarget`; `BlastRadius, leavesTheWorktree, REACH_LABEL, riskTone, wideningSentence`. Rows: `.overlay-scrim[role=dialog]` > `.overlay-surface.col` with a risk-toned border; kicker (dot, risk `.label`, gate word, actor, queue position); body (`.title`, held/observed, editable `command-echo` textarea, `.fact-list`s, Why, Affects chips, Side effects, Where this is pointed, too-late, honesty box, matched rule, not-confirmed alert); footer (`.btn.btn-lg.btn-primary` Don't run, defer, Edit and run, Allow once/task/workspace). Rules: `NOT_CONFIRMED` (59), `WHERE` (74), `reachSentence` (830), `resolve` (143). Tests: `overlays.dom` (7), `approvals.dom` (12), `approval.blast` (13), `disclosure.safety` (3), `indication` (23), `approval.touchid` (5), `components.dom` (8).

## 16. `CommandPalette.tsx` (1872 lines), overlay shape

`.overlay-scrim[role=dialog][data-testid=palette-dialog]` (paddingTop 12vh) > `.overlay-surface.col` (`min(680px,92vw)`, maxHeight 70vh) > header row (`❯` glyph, `<input>`, `esc` cap). Exports `Entry` (117), `Ask` (187), `SINGLE_WINDOW` (253), `CATEGORY_COLUMN` (288), `CONTEXT_BOOST` (304), `CommandPalette({onNewPane})` (306), `rank` (1731), `commitHint` (1844). Tests: `overlays.dom` (7), `palette.ranking` (8), `palette.sources` (12), `components.dom` (8), `palette.workflows` (6), `palette.git` (5). Empty: no-match; `Ask.prompt` rows (kind prompt).

## 17. `Surface.tsx` (365 lines): the six primitives

`SurfaceHeader({kicker,title,line})` (53: `header.surface-head` > `.label`, `h2.surface-title`, `p.surface-line`; `line` is `string`, one sentence by type); `FilterChip({label,selected,onSelect,why})` (93: `button.filter-chip[aria-pressed]`); `DataTable({columns,labels,children})` (129: `.data-table` with `--data-columns`, `.data-head`; no `role="table"` by design); `DataRow({children,onSelect,does})` (178: button when `onSelect`, else div); `Cell({text,why,numeric,className})` (209: `.data-cell[.tabular]` with `title`); `RunRow({command,actor,gate,state,stateTone,meta,percent,seal,running,children})` (259: `.run-row`, `.run-seam`, `.run-glyph`, `.run-head`, `.run-cmd`, `.run-state`, `.run-word`, `.run-meta`, `.run-sub`, `.run-detail`; state, gate, actor required by type); `NoticeStrip({notice,onDismiss})` (351). No test imports it by name; consumers' tests cover it. The contract to preserve in Glow: no invented denominator, state as a word, control-vs-div honesty, no fake table semantics.

## Libraries

`lib/threadstate.ts`: `Tone`, `ThreadStatus {tone,label,enforceable,note}`, `ThreadLike`, `threadStatus(thread, pendingApprovals)` (the one state-word derivation), `enforceableFor` (pending `.interceptable` > session `.permissions.tervin_can_intercept` > true), `TIERS`, `tierRung`, `tierLabel`, `borderForKind`, `DeckGroup`, `GROUP_FOR_STATE` (cross-checked with `crates/tervin-core/src/thread.rs` by `threadstate.grouping.test.ts`), `deckGroup`, `toneForState`.

`lib/severity.ts`: `EventSeverity`, `SEVERITY_TONE`, `severityLabel`, `severityOf(event)` (structured fields only).

`lib/runrecord.ts`: `StepOrigin`, `originKey`, `LastRun`, `lastRunOf`, `describeLastRun` (nine outcomes), `formatRunDuration` (a completed measurement, distinct from elapsed clocks), `runRecordsFromStored`, `withRunRecord`.

`lib/drag.ts`: `beginAxisDrag({event, handle, container, axis, onMove(position, extent), onEnd})` returning cancel; absolute positions, pointer capture plus window listeners.

`lib/reorder.ts`: `REORDER_THRESHOLD_PX = 4`, `ReorderPoint {id, before}`, `itemUnderPointer(container, attribute, clientX, clientY, vertical)`, `beginReorderDrag({origin, handle, container, attribute, vertical, onStart, onOver, onDrop, onCancel})`; pointer-based because HTML5 drag is dead under `dragDropEnabled: true`. Used by PlanSurface steps (`data-step`) and the tab strip. The Board's drag and the Threads reorder reuse it.

`api.ts` shapes: `ThreadView` is in `store.ts:2750`: `{id, profileId, runtimeId, title, state, events, capabilities, permissions, info, paneId?, windowPaneId?, storedOnly?, hasPlan?, interruptedByRestart?, placement?}`; no cost, tokens, lineage or task fields (cost derived from events). `ThreadState` (api.ts:853) has seventeen values. `SealedRun` (api.ts:1549): `{id, parent_id, actor, intent, cwd, repo_root, worktree, branch, started_at, ended_at, exit_code, outcome, gate, thread_id, block_id, cost_json, seq, prev_hash, hash}`; `LedgerVerification` intact|broken. `ParsedDiagnostic` (api.ts:106) `{severity, message, path, line, column, source}`; `BlockDiagnostics` (store.ts:705) `{blockId, command, threadId, diagnostics, onDisk, ports}`. `TaskProgress` (api.ts:4393) `{done, unit}` with no total; `Task` (api.ts:4400) `{id, kind: "project_index"|"history_retention", title, state, started_at, ended_at?, detail?, progress?}`.

Icons: no icon library; inline SVG in `Mark.tsx`, `FileExplorer.tsx` (1425, 1454), `UniversalSearch.tsx` (838); everything else draws Unicode glyphs (`❯ ▾ ▸ ✓ ✕`) in `aria-hidden` spans.

Duplicated elapsed/duration formatters: AgentDeck 216, TasksSurface 206, BlocksPanel 1524, ApprovalInbox 126 (`heldFor`), runrecord `formatRunDuration`, ContextInspector via BlocksPanel. One `lib/time.ts` in phase 2c.
