# Review round 1, and the only one (#1012)

`codex exec -m gpt-6.3-astra`, read-only, high effort, of the built diff. Verdict: NO-GO. What was done:

| Finding | Done |
| --- | --- |
| 1, P1: a file made on this Mac after the checks and before `scp` writes is replaced | Fixed after the review: the line makes a new folder with `/bin/mkdir`, which refuses a taken name, and `scp` runs only after it |
| 2, P1: names that differ only in capitals become one file on this Mac | Fixed after the review: only files are fetched, never `-r`. Whole folders are a question for the owner |
| 3, P2: a folder fetched from a host follows links too | Gone: a folder is no longer fetched |
| 4, P2: `mosh` found through the login shell's PATH and started by a bare name | Fixed: started by its path, with the PATH its `mosh-client` is on |
| 5, P2: `--predict-overwrite` not known | Fixed |
| 6, P2: a file link in a pane where `mosh` was typed opens this Mac's file | Pre-existing, and the same for a typed `ssh`; not changed |
| 7, P2: a Tailscale name is no use where this Mac does not use Tailscale's DNS | Fixed: Open by address |
| 8, P2: `ProxyJump none` read as a proxy | Fixed in the config reader, so the reachability check has it too |
| 9, P2: an unreadable list also called empty | Fixed |
| 10, P3: the locale `mosh` hands on was not in SECURITY.md | Fixed |
| 11, P3: the disabled-control counts disagree | The new one is fixed; the older snapshot figure is left |

The reviewer's text:

I found **2 P1s, 7 P2s and 2 P3s** in the review of `origin/batch-5...HEAD`.

This was a read-only correctness and design review. I checked the implementation against the plan, the base revision and upstream program behavior. I did not run the test suites, transfer files, connect to hosts or conduct vulnerability discovery. The security and rule-bypass portions therefore remain unverified.

## P1 — Data loss

**1. The local overwrite check expires before the transfer starts.**  
`crates/session-manager/src/copy.rs:99–122`, `ui/src/components/HostCopy.tsx:62–76`, `CHANGELOG.md:18–19`

- **Input:** Download `prod:/srv/report.csv` into `~/Downloads`. Open the pane, press Return, then create `~/Downloads/report.csv` while `scp` is waiting for authentication.
- **Result:** The existing local file can be overwritten. Both checks have already happened. The warning describes the interval before Return, but the risk continues until `scp` opens the destination. The changelog's unconditional guarantee is false. [OpenSSH's download implementation](https://github.com/openssh/openssh-portable/blob/V_9_9_P2/sftp-client.c#L1544-L1545) opens an existing destination for writing.
- **Introduced:** Yes.

**2. A folder download can silently collapse two files into one.**  
`crates/session-manager/src/copy.rs:99–122`

- **Input:** Download a Linux folder containing `Report.txt` and `report.txt`, with different contents, into a new folder on a case-insensitive APFS volume.
- **Result:** The planner approves the unused folder name. During recursion, both filenames designate the same local file. The second transfer can replace the first without warning. The original host files survive, but the local copy loses one file's contents. [Apple documents the APFS distinction](https://support.apple.com/guide/disk-utility/file-system-formats-dsku19ed921c/mac), and [OpenSSH processes directory entries individually](https://github.com/openssh/openssh-portable/blob/V_9_9_P2/sftp-client.c#L1821-L1857).
- **Introduced:** Yes.

## P2 — User-visible incorrect behavior

**3. Downloads follow links outside the selected folder without saying so.**  
`crates/session-manager/src/copy.rs:73–78,112–122`

- **Input:** Download `/srv/site`, containing `archive -> /srv/old-releases`.
- **Result:** Recursive `scp` also downloads the contents of `old-releases`. Only uploads receive the link-following warning. [OpenSSH enables link following on recursive downloads](https://github.com/openssh/openssh-portable/blob/V_9_9_P2/scp.c#L1559-L1562).
- **Introduced:** Yes.

**4. Connections can find mosh and then fail to launch it.**  
`crates/session-manager/src/lib.rs:604–615,742–748,790`

- **Input:** Start Tervin from Finder with the ordinary launchd PATH. Install mosh under `/opt/homebrew/bin`, available through the login shell's PATH.
- **Result:** `locate("mosh")` discovers it and enables the button. The launch specification discards that absolute path and passes bare `mosh` to the PTY, which searches its inherited PATH. The pane can fail before connecting. The launcher also needs to find `mosh-client`.
- **Introduced:** Yes.

**5. A documented mosh option produces an unnamed host and a false High assessment.**  
`crates/tervin-core/src/mosh.rs:20–31,89–95`, `crates/rules-engine/src/classify.rs:2685–2691`

- **Input:** `mosh --predict-overwrite prod`
- **Result:** The parser considers the option unknown, discards the host for nested-session reporting and emits an unread-program finding. The equivalent `mosh -o prod` is recognized. [Mosh 1.4.0 explicitly supports both spellings](https://github.com/mobile-shell/mosh/blob/mosh-1.4.0/scripts/mosh.pl#L142-L161).
- **Introduced:** Yes.

**6. Typing mosh still leaves local file-link behavior active.**  
`ui/src/components/TerminalPane.tsx:7813–7819,9271–9280`, `ui/src/lib/store.ts:9984–9991`

- **Input:** Type `mosh prod` in an existing local shell. Have the remote terminal print `/tmp/report.txt`, then activate that file link.
- **Result:** The nested-session event explains why Blocks stopped, but the link handler still consults the pane's launch-time `remote` flag. It can open the Mac's `/tmp/report.txt`. Opening mosh through Connections sets that flag and refuses the same operation.
- **Introduced:** No. This is an existing limitation that the new mosh support leaves unresolved.

**7. Tailscale discards a usable IP address when MagicDNS is unavailable.**  
`crates/session-manager/src/tailscale.rs:139–157`

- **Input:** Disable **Use Tailscale DNS settings** on the Mac. List a peer with `DNSName: "build.example.ts.net."` and `TailscaleIPs: ["100.64.0.4"]`, with no other resolver for that name.
- **Result:** Tervin keeps only `build.example.ts.net`. Opening the machine fails at name resolution despite having received its usable address. [Tailscale documents this macOS DNS configuration](https://tailscale.com/docs/features/magicdns).
- **Introduced:** Yes.

**8. An explicitly direct SSH host loses the mosh button.**  
`ui/src/components/ConnectionsPanel.tsx:578`, `crates/session-manager/src/ssh.rs:289–290`

- **Input:** A configured host with `ProxyJump none` or `ProxyCommand none`, and mosh installed.
- **Result:** The parser preserves the string `"none"`. The UI treats it as an active proxy and hides Open with mosh. [OpenSSH defines `none` as disabling these options](https://man.openbsd.org/ssh_config#ProxyJump).
- **Introduced:** Yes, in the new eligibility check.

**9. An unreadable Tailscale list also claims the tailnet is empty.**  
`ui/src/components/ConnectionsPanel.tsx:708–710`, `ui/src/lib/strings.ts:2898–2899`

- **Input:** `{"BackendState":"Running","Peer":{"a":{"DNSName":"","TailscaleIPs":[]}}}`
- **Result:** The backend returns zero listed machines and one unreadable machine. The window simultaneously says Tailscale knows no other machine and that one machine could not be listed. The first statement is false.
- **Introduced:** Yes.

## P3 — Documentation and accuracy

**10. SECURITY.md understates what the mosh launch supplies to the host.**  
`SECURITY.md:198,256–257`, `crates/session-manager/src/lib.rs:609–615`

- **Input:** Open a mosh connection with `LANG`, `LC_ALL` and `LC_CTYPE` absent from Tervin's environment.
- **Result:** Tervin supplies `LANG=en_US.UTF-8`. Mosh passes locale assignments to `mosh-server` through its `-l` arguments. The claim that mosh carries nothing supplied by Tervin is inaccurate. [Upstream mosh constructs those arguments here](https://github.com/mobile-shell/mosh/blob/mosh-1.4.0/scripts/mosh.pl#L351-L365).
- **Introduced:** Yes, for the mosh-specific claim.

**11. The disabled-control inventory contradicts itself.**  
`docs/INDICATION.md:77–78,90,305–306`

- **Input:** Count `disabled={` in non-test TSX files under `components`, `shell` and `surfaces`, using the test's scope.
- **Result:** I counted 143 matching lines. The document gives three different control totals for those expressions — 114, 142 and 139. Its published grep also omits `surfaces`.
- **Introduced:** Partly. The stale summary and grep predate this change. The new 143-expression total paired with the old 139-control total is introduced here.

## Verdict

The two download cases are release blockers. The mosh launch-path discrepancy also affects an ordinary Finder-launched macOS installation.

`git diff --check` passed. No repository files were changed. The unverified security checks should remain open.

**NO-GO**
