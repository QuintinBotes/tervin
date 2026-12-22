# Review round 1 (the one review), Codex gpt-6.3-astra, of `46ee865d`

The verdict is unedited below; what was done is at the end.

## Findings

### P1

1. **Introduced — Open in editor bypasses path confirmation.**  
   `ui/src/surfaces/settings/agents.tsx:115`, `crates/tervin-app/src/commands.rs:16039–16054`

   Let `agents.toml` be a symlink to `/Volumes/Shared/agents.toml`, outside both home and the project. The row displays the link and passes `confirmed: true` immediately. The host opens the resolved destination without showing it or asking. The existing confirmation contract explicitly requires the resolved destination. Follow the flow in `TerminalPane.tsx:8230–8233`. The host also uses the default application, which need not be an editor.

2. **Introduced — A second window can indefinitely report the wrong default runtime.**  
   `ui/src/surfaces/settings/agents.tsx:88–103,194–195`, `crates/tervin-app/src/commands.rs:6285–6289`, `crates/tervin-app/src/config_watch.rs:268–273`

   Open Agents in two workspace windows with Claude and Codex profiles. Change the default from Claude to Codex in window A. The save updates shared Rust state and refreshes A's store. The watcher subsequently finds the saved configuration already loaded and emits nothing. Window B continues saying `default claude-code` while Tasks default to Codex. The underlying notification gap predates this change. The new false routing claim is introduced.

3. **Introduced — The consent footer can claim that policy is enabled by directory consent.**  
   `ui/src/components/WorkspaceDirectory.tsx:158,602–608,642–651`, `ui/src/lib/strings.ts:556–560`

   Give a project a prose-only notebook and `policy.yaml` containing an unapproved allow. Enable the directory. With zero command lines, the footer says “Enabled … for exactly what is above. Any change to any of them asks again.” That now includes the displayed policy, contradicting its own row. Changing policy leaves directory consent valid. Scope the footer explicitly to the files covered by directory consent.

4. **Pre-existing — The project notice can falsely deny that rules are in force.**  
   `ui/src/lib/store.ts:9774–9795`, `crates/tervin-app/src/state.rs:1749,2505`

   Open a project containing a workflow and a valid policy denying `terraform`, without directory consent. The policy deny is in force, yet the notice says “Nothing in it is enabled.” The stale-consent variant makes the same claim. The new listing makes this existing contradiction visible.

5. **Pre-existing — A Settings save can destroy a refused hand edit.**  
   `crates/tervin-app/src/commands.rs:6281–6288`, `crates/agent-runtime/src/profile.rs:625–668`

   Add a routing rule by hand with a malformed TOML header, wait for refusal, then change the default profile in Settings. The save serializes the last good configuration over the refused file, losing the edit. The new read command does not cause this write.

### P2

6. **Introduced — The routing row can retain either a clean count or a false refusal indefinitely.**  
   `ui/src/surfaces/settings/agents.tsx:95–103`, `crates/tervin-app/src/config_watch.rs:162–181,268–273`

   Two concrete cases:

   - Load two rules, leave the row mounted, then remove `agents.toml` or make its link dangling. The watcher returns without emitting on every tick. The row keeps showing two rules without the read failure.
   - Remove that file, mount the row so it reports the failure, then restore identical valid contents. The watcher never marked itself failing during absence. Even with a new timestamp, the unchanged configuration produces no event, leaving the refusal displayed.

   The watcher behaviour predates this change. The new row depends on events that the watcher deliberately omits.

7. **Introduced — Metadata failure is mistaken for absence.**  
   `crates/tervin-app/src/commands.rs:5564–5569`

   With zero loaded rules, make the configuration directory inaccessible. `symlink_metadata()` returns `PermissionDenied`, and the subsequent read failure is suppressed. Only `NotFound` should qualify for the missing-file exception. The adjacent implementation at `commands.rs:5604–5609` already distinguishes this.

8. **Introduced — The initial read can miss a refusal event.**  
   `ui/src/surfaces/settings/agents.tsx:95–101`, `ui/src/lib/api.ts:8219–8232`

   If the initial overview reads good bytes and a refused reload arrives before the asynchronous listener is registered, the store does not refresh for `applied: false`. The clean answer can remain displayed. Subscription failure has the same outcome. Establish the listener before the authoritative read and handle subscription failure.

### P3

- **Introduced — Refused policy files always get the unreadable tag.** `WorkspaceDirectory.tsx:501–505` uses “could not be read” even for successfully read YAML rejected for an unknown field. “Could not be used” covers both cases.
- **Introduced — Startup fallback wording is imprecise.** `strings.ts:2669` says “Still in use” on a refused first launch, when the displayed configuration was bootstrapped.
- **Pre-existing — A stale stored consent with no remaining covered files** still draws pending consent prose referring to “what is above,” even when `.tervin/` is absent. `WorkspaceDirectory.tsx:189–195,649–655`. The withdrawal control itself is intentional.

## Checks that passed

- A fresh routing read correctly reports malformed files, dangling links and missing files with loaded rules. Ordinary refused saves and watcher-observed repairs refresh the row, including recovery with `applied: false`.
- The read counter rejects out-of-order responses and invalidates outstanding reads on cleanup. A late listener callback can still initiate an unnecessary read after cleanup.
- `project_rules::listed` shares `place` and `read_now` with `reload`. It applies no rules, writes no audit row and drops no approval. Its parse result agrees for the same bytes. The non-UTF-8 root branch reports the same refusal when a file exists.
- Directory discovery, digest, consent, `command_count` and Enable eligibility are unchanged. Policy alone produces a row without an Enable button. The allow sentence correctly describes approval as a necessary condition, whether approval currently exists or not.
- No additional broken response consumer or fixture found, including `workspace_dir_consent`. The sidecar and SCF wording agrees with the inspected implementation.

Static review only. No files modified and no test suites run.

**NO-GO**

## What was done (the commits after `46ee865d`)

- **1, introduced: fixed.** The first press asks the host unconfirmed; where it asks back, the resolved path is named and a second press answers. The button reads "Open the file", because the host opens the default application.
- **2, 6 and 8, introduced: fixed as one.** The row no longer listens for `config://reloaded`. It asks again two seconds after each answer while it is drawn, so another window's save, a deleted file, a file restored unchanged and a missed event all show within that interval.
- **3, introduced: fixed.** With a `policy.yaml` listed, the sentence about the directory's answer reads "..., not policy.yaml", enabled or pending.
- **7, introduced: fixed.** Only `NotFound` is a file never written.
- **4, pre-existing: left, reported.** `workspaceDirNotice` (`ui/src/lib/store.ts`) says "Nothing in it is enabled" for a project whose `policy.yaml` denies and asks are in force.
- **5, pre-existing: left, reported.** `agents_save_profiles` writes the loaded configuration over a refused `agents.toml`, losing the hand edit. Refusing that save is a new refusal in an IPC command, with a plan of its own.
- **P3, introduced, startup wording: fixed** ("That is what Tervin has loaded, and not what the file says now").
- **P3, introduced, the "could not be read" tag: left.** Every other refused file in that listing has the same tag, a parse failure included; the sentence under it says which it was.
- **P3, pre-existing, consent prose with nothing left to cover: left.**
