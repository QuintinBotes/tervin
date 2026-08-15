# Security

> **In development, and that matters here.** Tervin has not been released, so this
> threat model has never been tested against real use: only against the tests. Two
> specifics worth stating plainly:
>
> - **Release builds are unsigned and unnotarised, deliberately and permanently.** A Developer
>   ID costs $99 a year and this is an open-source project. So **the checksum is the only thing
>   vouching for a binary**, which makes verifying it against `SHA256SUMS.txt` not a formality
>   but the actual security boundary. The installer script and the npm package both verify it
>   and refuse to install without it; a manual download is on you. The full reasoning, and
>   what this does *not* protect you from, is in
>   [Why unsigned](#why-unsigned-is-a-decision-not-a-gap) below.
> - **No third party has reviewed any of this.** The permission model is documented
>   carefully and its limits are stated, but documented carefully is not the same as
>   audited.

## Reporting a vulnerability

Please report privately rather than in the issue tracker: open a
[GitHub security advisory](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
on this repository.

Include what you did, what happened, and what you expected. If it involves an agent,
say which runtime and whether the permission gate was reported as live: those two
states fail identically from the outside.

Expect an acknowledgement within a few days. Pre-1.0, there is no formal SLA, and
pretending otherwise would be the same kind of overclaiming this project exists to
avoid.

## What Tervin is and is not

**Tervin is a terminal.** It runs the commands you type, with your privileges, in your
shell, reading your rc files. It is not a sandbox and does not try to be one. Anything
you can do in your terminal, an agent in Tervin can attempt.

**Tervin never claims an action is sandboxed when it is not.** This is the load-bearing
security property. Where Tervin can see an action but not prevent it, the UI says
"observed" and `RiskAssessment.enforceable` is false.

## The permission gates, precisely

Two runtimes give Tervin a real pre-execution gate. They are not equally strong.

**ACP** (`session/request_permission`): the agent asks and *blocks* waiting for the
answer. If Tervin never answers, the agent never proceeds. This is the strongest gate
available.

**Claude Code hooks** (`PreToolUse`): Tervin registers a hook and answers over a Unix
socket. A refusal exits 2, which blocks the tool before it runs. **This gate fails
open**: any exit code other than 2 is treated as non-blocking, so if Tervin is
unreachable or slow the action proceeds. This is a property of the hook design, not a
choice. The session's permission text states it, and the hook writes
`This tool call was NOT checked against Tervin Rules` to stderr rather than failing
silently.

**Tervin only ever tightens.** Through a hook it returns `deny` or `defer`: never
`allow`, which would skip the runtime's own permission checks. Enabling Tervin's gate
cannot turn an action the runtime would have asked about into one it performs silently.

**A capability is upgraded by evidence.** `native_permission_bridge` stays `Partial`
until a gate has actually fired, because Claude Code silently ignores settings files
that fail validation: an installed-but-broken gate is indistinguishable from none.

**`bypassPermissions` is not offered.** A one-click way to disable every check cannot
be reconciled with telling a user their actions are reviewable.

## Data handling

**Nothing leaves your machine that you did not attach.** Prompts and explicit
`Attachment`s go to the runtime you selected. There is no code path that sends
scrollback, file contents, or environment variables: the promise is enforced by there
being no other way in. This holds for local endpoints too.

**One constant is sent to SSH hosts, and it is this one.** An SSH pane Tervin opens
runs `ssh -t -o SendEnv=LC_TERVIN <alias>` with `LC_TERVIN=1` in that `ssh` process's
environment. It is the whole of the exception to the paragraph above, and it is stated
here rather than left to be found: the name is on the command line every saved
connection previews, the value is the literal `1`, and nothing of yours is read to
produce it. It exists because `TERM_PROGRAM` does not cross an `ssh` hop, so a hook you
installed on that host has no other way to know it is inside Tervin — and without it
that hook returns on its first line for ever. A host that does not accept `LC_*` learns
nothing and loads nothing; the pane then says Blocks are not forming, which is the
visible failure rather than the silent one. It is sent to every host rather than only
to the ones you installed through Tervin, because a hook you put there by hand has no
record here and would otherwise sit loaded and inert. Nothing else in a pane's
environment is ever forwarded, and `docker exec`, `kubectl exec` and a hand-typed `ssh`
are given nothing at all.

**Everything persists locally.** Blocks, events, and raw runtime payloads live in
SQLite under your data directory. Raw payloads are stored unredacted so an audit is
faithful to what the runtime actually said; redaction happens at export, and an export
states that it redacted rather than implying the original was clean.

**Secrets are named, never read.** Tervin identifies credential files to *refuse* them.
Under ACP, `fs/read_text_file` and `fs/write_text_file` are confined to the session's
project root, enforced after symlink resolution, so a link inside the project cannot
reach outside it, and files matching credential shapes (`.env*`, `id_rsa`,
`id_ed25519`, `*.pem`, `*.key`, `.netrc`, `.npmrc`, `credentials`, `secret*`, and
others) are refused even inside the root. If such a file is genuinely needed, the user
attaches it explicitly.

**An error message never contains a credential.** Only the *presence* of a credential
variable is reported, and only a config directory's path. There is a test for this.

## Protected folders

Tervin's file index **never descends into the folders macOS guards**, `~/Desktop`,
`~/Documents`, `~/Downloads`, `~/Music`, `~/Pictures`, `~/Movies`, `~/Library`, when
they are reached incidentally.

This is a trust property, not an optimisation. Reading `~/Music` makes macOS ask for
access to your media library, and a terminal that triggers a prompt about Apple Music
on launch has spent trust it had no reason to spend. Rooting the index at the home
directory used to do exactly that, and the prompt was impossible to connect to anything
the user had done.

A project that genuinely lives inside one of those folders still works: opening
`~/Documents/project` is an explicit request, and one expected prompt for a directory
you named is a different thing entirely. Tervin also no longer defaults its project
root to the home directory.

## Local attack surface

**The hook socket.** Tervin's `PreToolUse` gate listens on a Unix socket in its runtime
directory. Filesystem permissions are the authentication: the directory is `0700` and
the socket `0600`, set explicitly rather than left to the umask. Anything running as
your user can reach it, so the payload is bounded and input Tervin cannot parse is
*refused* rather than allowed.

**Agent-hosted commands.** Under ACP, `terminal/create` runs commands on the agent's
behalf. These are spawned directly rather than through a shell: the agent supplies a
command and arguments, and `sh -c` would reintroduce word splitting and globbing that
the classifier just reasoned about. Every one goes through Tervin Rules first, and a
session ending kills anything it started.

**No listening network port in any build you can download.** The gate uses a Unix
socket specifically to avoid opening one, and nothing else in a default build binds an
address. The qualifier is load-bearing rather than lawyerly: there is exactly one way
to get a Tervin that listens, it is the E2E feature below, and you have to compile it
yourself to have it.

**The E2E WebDriver server, which is that one way.** The desktop test suite drives the
real window through `tauri-plugin-wdio-webdriver`, an HTTP server compiled *inside* the
app that can click, type, read the DOM, and evaluate script in the webview. It binds
`TAURI_WEBDRIVER_PORT`. In a terminal emulator that is a shell on a port, and it would
not look like one: the app builds, launches, and behaves exactly the same. It exists
only behind the `e2e` Cargo feature: not in `default`, not enabled by `tauri dev` or
`tauri build`, and turned on by `pnpm e2e:build` alone. Three tests in
`crates/tervin-app/tests/e2e_feature_off_by_default.rs` hold that line — two asking
`cargo tree` what a build actually resolves to, with and without the feature, and one
reading the manifest so the failure names the edit — because each edit that would undo
it is a single line that looks harmless in review. The release workflow re-checks the
same thing immediately before it builds either bundle. Every one of those reads the
source; **nothing yet inspects a published `.app` and confirms the plugin is not in
it**, which is the stronger claim and is not being made here. Build from source with
`--features e2e` and you have opted into that port; nothing else turns it on.

**Shell integration.** Tervin injects its hook via `ZDOTDIR`, `--init-file`, and
`vendor_conf.d`: writing only inside its own directory. **It never modifies a file you
own**, which is asserted by test. Set `TERVIN_SHELL_INTEGRATION=0` to disable, or turn
injection off in Settings.

**Alias enumeration** runs `$SHELL -ic alias`, which sources your rc files. The output
is treated as untrusted input and only ever parsed, never executed, which is why
discovered profiles are *offered* rather than adopted.

**PATH resolution** runs `$SHELL -lic` once per launch and asks it to print `$PATH`. An
app opened from Finder, the Dock or Spotlight inherits launchd's PATH —
`/usr/bin:/bin:/usr/sbin:/sbin` — so without this Tervin cannot see any agent installed
by Homebrew, npm, MacPorts or Nix, and reports each as missing. It is a *login*
interactive shell, not the `-i` alias enumeration uses, because `brew shellenv`
conventionally goes in `~/.zprofile`, which only a login shell reads. This sources your
rc files exactly as alias enumeration does, and the output is treated the same way: one
marked line, parsed, never executed. If `$SHELL` is unset or the shell does not answer
within five seconds, Tervin falls back to the PATH it inherited and says it could not
check — rather than guessing at `/opt/homebrew/bin`, which would be right on one
machine and wrong on the next.

## Why unsigned is a decision, not a gap

Tervin will not be code-signed or notarised. This is a choice, so here is the reasoning
rather than an apology.

**What signing would actually buy.** `com.apple.quarantine` is set by the **downloading
application**, not by the kernel. Verified with `xattr` on real downloads: a browser sets it,
while `curl` and `npm` set only `com.apple.provenance`, which Gatekeeper does not act on. So
the install routes Tervin recommends, the `curl` installer, `npx tervin`, and the source
formula, already launch with no dialog and no `xattr` incantation. A Developer ID would
improve exactly one route, a `.dmg` dragged out of a browser, which the README already names
as the worst way to install this.

**What it would cost.** $99 a year, forever, tied to one person's Apple ID. For an
open-source project that is a recurring bill and a single point of failure, and it buys a
polish improvement on the route nobody is asked to use.

**What replaces it.** The checksum, and it is stronger than people assume. Every release
publishes `SHA256SUMS.txt`, the installer verifies against it and **refuses to install
without it** rather than warning and continuing, and the checksums are produced in the same
CI run as the artefacts, in the public log. Verify any download:

```sh
shasum -a 256 -c SHA256SUMS.txt
```

**What this genuinely does not give you.** A signature attests to a stable identity that
Apple has verified, and a checksum does not. If this repository or its releases were
compromised, an attacker could publish a matching checksum, exactly as they could obtain a
Developer ID. What the checksum does defend is the wire and the mirror: a corrupted or
substituted download between GitHub and your disk. That is the realistic threat for a
project this size, and it is covered. Signing would add a third-party identity check, and
that is a real thing to be missing. It is being skipped knowingly, not overlooked.

**Never do this**, and nothing Tervin ships will ever tell you to:

```sh
xattr -d com.apple.quarantine /Applications/Tervin.app   # don't
```

Teaching that reflex is worse than any warning dialog, because the next thing it is used on
will not be Tervin. If a route you chose does produce a Gatekeeper warning, use
right-click, Open, once, or switch to a route that never triggers it.

## Known gaps

Stated rather than omitted:

- **Linux is untested.** The code is written for Unix generally, but untested is not
  supported.
- **A malicious agent is not contained.** Tervin gates what it is asked about. An agent
  that finds a path Tervin does not mediate, through a command that spawns another
  process, for instance, is limited by your OS, not by Tervin. Use the OS mechanisms
  you would use for any untrusted program.
