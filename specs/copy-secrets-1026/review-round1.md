# Review round 1, and the only one (#1026, #1028)

`codex exec -m gpt-6.3-astra`, read-only, high effort, of `f18a9d34..16b42909`. Verdict: NO-GO. What was done:

| Finding | Introduced | Done |
| --- | --- | --- |
| 1, P1: a file saved in the new folder while `sftp` connects is written over | yes | Fixed. All of it arrives under a name nobody else uses, and `/bin/mv -n` gives it the one asked for: `two_names_that_are_one_here_are_refused_and_one_added_later_replaces_nothing`. A folder moved to another disk between the check and the Return is not looked for. The single file of #1012 still has the first half of this |
| 2, P1: the trial's cleanup can remove what another program put there | yes | Fixed. Only what was made, still the same and still empty, goes: `what_another_program_puts_among_the_tried_names_is_left_alone` |
| 3, P1: the add form keeps a pasted value when its site is changed | no | Fixed: `a_value_pasted_before_the_site_was_changed_is_gone` |
| 4, P1: saving profiles writes over an edit of `agents.toml` the watcher has not read yet | no | Not changed. It is in every way to save a profile, not only these two. For the coordinator to file |
| 5, P2: a file that became a link after the reading brings what the link leads to | yes | Not refused, and the sheet and SECURITY.md now say it. `sftp` has no way to refuse it. No name is lost or replaced by it: it is what the host has under that name when it is fetched, as with a file whose text changed |
| 6, P2: a link that became a file during the reading is in none of the three lists | yes | Fixed. The last read is of everything and is held against the other two: `an_answer_that_is_not_a_whole_list_is_refused` |
| 7, P2: Hold approves the profile the host has, not the one that was read | no | Fixed. The profile that was drawn goes with the paste: `one_sites_value_is_not_taken_for_another_nor_handed_to_a_thread_with_a_third` |
| 8, P2: the last use can stay stale | yes | Fixed. Asked again every five seconds while it is on screen, and "not used" waits for an answer |
| 9, P2: another secret for a site inherits the last use of the one before | yes | Fixed: `each_of_two_secrets_goes_to_its_own_site_and_never_to_the_others` |
| 10, P2: a Thread's title can hold a path | yes | Not changed. The title is the person's own text and is drawn wherever the Thread is; the request's path and query are never in it. SECURITY.md now says it is the title |
| 11, P2: a Remove that fails leaves "held" on screen | no | Fixed: `a_remove_that_failed_does_not_go_on_saying_the_value_is_held_and_a_use_is_drawn_when_it_comes` |
| 12, P3: the count of outbound places | yes | Fixed |
| 13, P3: the tooltip says `scp` for a folder too | yes | Fixed |
| 14, P3: SECURITY.md on Codex's `exec` mode | no | Fixed in the words |

The reviewer's text:

I found **4 P1s, 7 P2s and 3 P3s** in `f18a9d34..16b42909`. The folder copy has data-loss cases, and the approval and last-use guarantees are not yet met.

This was a read-only source review of both commits, their tests, the plans and the earlier reviews. I also checked OpenSSH’s download behaviour against its upstream implementation.

## P1 — Data loss or secret disclosure

**1. The new folder does not protect individual files from replacement.**  
`crates/session-manager/src/copy_folder.rs:94–114,323–328` · `CHANGELOG.md:27–28`

Copy a folder containing `report.csv`. Press Return, then save a local `report.csv` inside the newly created folder while SFTP is connecting.

`mkdir` has already succeeded. The subsequent `get` can overwrite that file. [OpenSSH opens an ordinary download destination with `O_TRUNC`](https://github.com/openssh/openssh-portable/blob/master/sftp-client.c#L1587-L1596).

The trial also cannot guarantee the destination is still on the same filesystem when the command runs.

**Introduced:** Yes for whole folders. The equivalent limitation remains in the older single-file copy.

**2. Trial cleanup can delete files Tervin never made.**  
`crates/session-manager/src/copy_folder.rs:235–251,292–305`

Preview a large folder in a directory watched by a synchronisation or indexing program. Have that program create a file inside the trial directory before the trial finishes.

`Trial::drop` recursively removes everything there. The `made` map records successful creations but is discarded before cleanup and never used to establish ownership.

Cleanup should remove only the entries the trial created and leave unexpected contents alone.

**Introduced:** Yes.

**3. The editable Add a secret form retains a value when its site changes.**  
`ui/src/surfaces/settings/secretaddress.tsx:74–80,105–111,184–214`

Enter `api.example.com`, paste a test value, then change the site to `other.example.com` before pressing Hold.

The password input survives because the form key covers the profile alone. Submission combines the original paste with the current draft. The existing reload test covers a different case, where the profile itself changes.

**Introduced:** No. The original form had this behaviour. The new permanent Add form retains it alongside existing secrets.

**4. A valid edit to `agents.toml` can be silently overwritten.**  
`crates/tervin-app/src/secret_address.rs:1288–1301,1321–1334` · `crates/agent-runtime/src/profile.rs:670–684,723` · `crates/tervin-app/src/config_watch.rs:182–201`

Save a valid edit adding an argument to a profile, then immediately press Hold or Remove in Settings before the watcher applies that edit.

The operation constructs the replacement file from the old in-memory profiles. `save_to` checks that the current file parses, then writes the older configuration over it. The hand-written argument disappears.

`Desk::changing` orders the app’s operations, but it does not establish that the saved file is still the revision they read.

**Introduced:** No. Both secret operations continue to use this existing save path.

## P2 — User-visible incorrect behaviour

**5. A file that becomes a link after preview can still be fetched.**  
`crates/session-manager/src/copy_folder.rs:27–30,83–89,326–328` · `SECURITY.md:280–285`

Preview a regular `sub/report.csv`. Before Return, replace it on the host with a link to another regular file.

The batch still asks for that path. OpenSSH’s [download implementation](https://github.com/openssh/openssh-portable/blob/master/sftp-client.c#L1561-L1589) uses a remote `stat`, which [follows links](https://github.com/openssh/openssh-portable/blob/master/sftp-server.c#L924-L956). The result can therefore be different contents with no refusal.

The test at `crates/session-manager/tests/real_copy.rs:208–233` covers disappearance and conversion to a directory, but misses conversion to a link.

**Introduced:** Yes.

**6. The four markers establish completion of three walks, not a consistent listing.**  
`crates/session-manager/src/copy_folder.rs:27–30,204–231`

Consider a folder containing `keep.txt` and a link named `current`. During enumeration, `current` becomes a regular file after the regular-file walk but before the final walk.

No walk reports `current`. All markers arrive, all commands succeed, and the sheet offers only `keep.txt`.

The prefix-truncation test is useful, but it cannot detect this internally incomplete result.

**Introduced:** Yes.

**7. Hold approves the profile currently loaded by the backend, even if the person read an earlier revision.**  
`ui/src/surfaces/settings/secretaddress.tsx:74–80,153–157` · `crates/tervin-app/src/secret_address.rs:1298–1306,1321–1323`

Read a profile, paste a value, then reload a version with different arguments or permission mode while the Hold request is pending.

The IPC request carries the profile ID and route, with no revision of the profile displayed. The backend builds its approval from whichever revision it finds when it acquires the lock. A React remount cannot retract a request already submitted.

**Introduced:** No. The approval binding remains incomplete from #916.

**8. Last use can stay stale indefinitely while Settings is open.**  
`ui/src/surfaces/settings/secretaddress.tsx:24–39,160–168` · `crates/tervin-app/src/secret_address.rs:599–600,614–620`

Open Settings during a long-running turn. Let the agent make a `GET` and receive HTTP 200 without changing Thread state.

The backend records both changes. The UI refreshes only when profiles or Thread states change, or a Settings operation completes. It can continue saying “Not used since Tervin opened” or “No answer yet”.

A failed initial state read also leaves the component displaying the unused claim without having established it.

**Introduced:** Yes, for last use.

**9. A replacement route inherits the previous route’s last use.**  
`crates/tervin-app/src/secret_address.rs:169–170,335–349,381–394,599–600`

Use `WORK_TOKEN` for `api.example.com`. Edit the profile file to replace it with `PERSONAL_TOKEN` for the same host, then reload.

The old approval is forgotten, but the history remains keyed only by profile ID and host. The new row reports the old route’s request as its own.

**Introduced:** Yes.

**10. The displayed last use can contain a path or query.**  
`ui/src/surfaces/settings/secretaddress.tsx:139–140,162–166` · `crates/tervin-app/src/commands.rs:8825–8827` · `SECURITY.md:1787–1788`

Name a Thread `Check /orders?customer=42` and use a secret from it.

The Rust `LastUse` record correctly contains no request path or query. Settings substitutes the free-form Thread title for its ID, putting that text into the last-use sentence.

The integration test examines the serialized backend state, so it cannot establish the promise about what appears on screen.

**Introduced:** Yes.

**11. A failed Remove can leave Settings claiming a value is still held.**  
`crates/tervin-app/src/secret_address.rs:1328–1338,1387–1392` · `ui/src/surfaces/settings/secretaddress.tsx:45–54`

Hold a secret, make `agents.toml` temporarily unparsable, then press Remove.

The backend forgets the value and ends its rights before saving. Saving fails. The UI displays the error but retains its previous held state and Thread count.

Immediate revocation is sensible. The failed operation still needs to return or refresh the actual state.

**Introduced:** No. The earlier implementation followed the same ordering.

## P3 — Tests and documentation

**12. The committed network inventory test indexes beyond its array.**  
`crates/tervin-app/tests/nothing_leaves_this_machine.rs:506,1299,1340` · `SECURITY.md:182`

At `HEAD`, `OUTBOUND` contains 39 entries. `NUMERAL` contains 39 elements indexed from zero through 38. `NUMERAL[OUTBOUND.len()]` therefore indexes 39. The document still says 38.

I counted both lists directly from the committed revisions. There are already uncommitted edits to these two files addressing the count and array length. The remaining prose about the next entry and the breakdown also needs updating.

**Introduced:** Yes.

**13. The Copy files tooltip promises the wrong program.**  
`ui/src/lib/strings.ts:3026`

Choose Folder from a host. The tooltip promises an `scp` command, while the sheet produces `sftp`.

**Introduced:** Yes, through the new folder option.

**14. The documented Codex exit guarantee exceeds the implementation.**  
`SECURITY.md:1801–1803` · `crates/tervin-app/src/secret_address.rs:256–260,859–876` · `crates/agent-runtime/src/codex/runtime.rs:902,980,1082,1231–1244`

A Codex exec Thread can start another turn before the listener’s next one-second liveness check. The session retains its environment and becomes running again.

`specs/secret-address-916/plan.md:49–50` explicitly acknowledges this limitation. SECURITY.md says the address works for the first turn at most.

**Introduced:** No.

## What held up

- The disk trial uses exclusive creation, including for directories. The parser rejects missing final markers, invalid UTF-8, control characters and exceeded bounds.
- The folder sheet lists the planned and omitted names. It passes a `pendingCommand` to the existing terminal offer mechanism, with no new sender of Return.
- The legacy `secret_address` table is accepted as a list of one. The single-route execution identity retains the previous JSON structure. Both have focused regression tests.
- The per-route approval comparison preserves an existing approval when another route is added. The backend last-use record contains method, timestamp, Thread ID and outcome.
- The HTTP implementation retains its explicit GET/HEAD restriction, fixed HTTPS origin and disabled redirect following.

## Verification limits

`git diff --check f18a9d34..HEAD` passed. I made no repository changes.

I did not run the Rust or UI suites, operate a real window, mount an APFS test image, transfer files or exercise concurrent requests. I could not independently certify the command-injection, secret-isolation or adversarial race guarantees. The compatibility conclusions are from source and test inspection, including the digest comparison, rather than a live resume of an older stored Thread.

The local overwrite and recursive trial cleanup findings alone are release blockers. The approval and last-use issues also need resolving before the product can make its current guarantees.

**NO-GO**