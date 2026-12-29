# Can macOS confine an extension's program? (#960, slice 9)

**Measured on macOS 27.3.1 (26C91), Apple silicon, 2026-12-27.** Each claim is marked *measured*
(here, on that Mac), *documented* (source given) or *not known*.

## The answer

**Yes today, with `sandbox-exec`, and Apple does not support it.** A profile of 70 lines kept ordinary
programs from the network and from the person's files, and every act on the list below that worked
outside was refused inside. It needs no signing, entitlement or administrator, adds about 9 ms to a
start, and works on any script or binary.

**Nothing Apple supports does the same for a Tervin built from source.** The route Apple now points
to (Endpoint Security, new in macOS 27) needs an entitlement Apple grants, and has no event that could
refuse an internet connection.

**Recommendation: build it, as a small slice, on by default, and claim it only while a self-test
observes it.** A program that does not fit says so in its manifest and keeps today's warning. If the
self-test fails, a confined program does not start.

**WASM: not wanted.** It confines well and does not depend on Apple, but it cannot run the programs people
already have, and it is an engine to update every month.

## What macOS offers

| | Any script or unsigned binary? | Needs | Status | Verdict |
|---|---|---|---|---|
| `sandbox-exec` with a profile (Seatbelt) | Yes, *measured* | Nothing | Deprecated; the profile language was never documented for others | **Works** |
| Endpoint Security, `es_new_descendants_client` | Yes: it sees the caller's children, *documented* | An entitlement requested from Apple; not root | Supported, new in 27.0 | Not open to a source build; cannot refuse internet connections |
| App Sandbox, on Tervin | It would confine Tervin itself, a terminal | Signing with an entitlement | Supported | No |
| App Sandbox, on a helper or XPC service that starts the program | *Not known* | A signed helper; one fixed set of rights for each helper | Supported for an app's own tools | The fallback to try |
| A separate user | Yes | Administrator, to make the user and start as it | Supported | No: the network stays open, and so does every file others may read |
| A Linux container or virtual machine | Linux programs only, or a whole macOS guest | An image, memory, a service | Supported | No, for a status line; strongest wall of all |

Sources for the table:

- **`sandbox-exec`.** Its manual page: "The sandbox-exec command is DEPRECATED. Developers who wish to
  sandbox an app should instead adopt the App Sandbox feature". Apple's developer support says of the
  profile language that it "has never been documented for third-party use, and thus is not considered
  API" (https://developer.apple.com/forums/thread/777509) and that "it would be unwise to build a product
  based on it" (https://developer.apple.com/forums/thread/661939).
- **Endpoint Security.** `ESClient.h` in the 27.3 SDK: "Requires the
  com.apple.developer.endpoint-security.client entitlement", "Does NOT require root privilege". Apple's
  support named it as the alternative to `sandbox-exec` in September 2026 (thread 777509). *Measured*: an
  ad hoc signed program gets `ES_NEW_CLIENT_RESULT_ERR_NOT_ENTITLED`. The `AUTH` events in `ESTypes.h`
  cover files, exec, signals, Unix sockets and Mach look-ups, and none is an internet connection. The entitlement
  has to be requested (https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.endpoint-security.client).
- **App Sandbox.** A child made with `posix_spawn` can inherit it, signed with exactly two entitlements,
  and gets "only the static rights defined in the main app's entitlements file"
  (https://developer.apple.com/library/archive/documentation/Miscellaneous/Reference/EntitlementKeyReference/Chapters/EnablingAppSandbox.html).
  `sandbox(7)`: "New processes inherit the sandbox of their parent", which is why a helper might carry a
  script. It was not tried: it makes a container folder in the person's Library, which this run left alone.
- **A separate user.** `launchd.plist(5)`: `UserName` is "only applicable for services that are loaded
  into the privileged system domain".
- **Containers.** Apple's `container` runs "Linux containers as lightweight virtual machines"
  (https://github.com/apple/container).

**Who else relies on `sandbox-exec` or the same mechanism**, *documented*: Homebrew, for builds
(https://docs.brew.sh/Formula-Cookbook); Codex, which plans "to continue to use Seatbelt for the
foreseeable future" (https://openai.com/index/inside-the-codex-sandbox/); Chromium
(https://chromium.googlesource.com/chromium/src/+/HEAD/sandbox/mac/README.md). That is a reason to expect
notice before it goes, and not a promise.

## What was measured

[`extension.sb`](../../crates/tervin-app/src/extension.sb) is the profile and
[`confinement/measure.py`](confinement/measure.py) runs everything here again. Files, sockets, servers,
the app and the launchd job are decoys of its own. Every act is done outside the sandbox first, and counts only
if it worked there and the program had started inside.

| A program tries to | Outside | Inside |
|---|---|---|
| Read its folder, call Tervin's socket, start a child, write a temporary file | works | **works** |
| Read, list, find or write a file elsewhere, also by a symlink or hard link | works | refused |
| Change its own installed copy | works | refused |
| TCP to this Mac (so a local proxy too), UDP, listening on a port | works | refused |
| Reach the DNS service, by its socket or by Mach | works | refused |
| Reach another Unix socket (stands for ssh-agent, Docker) | works | refused |
| Do the same from a child, or from a child detached from its group | works | refused |
| Start a child under a wider profile | works | refused |
| Signal another program, list the person's programs, read their arguments and environment | works | refused |
| Submit a launchd job, open an app, write a preference | works | refused |
| Look up the Apple Events, app-opening, keychain or pasteboard service | works | refused |
| Read a file it was handed already open | works | **works**: Tervin must hand it none |

Three of these prove less than they seem to. The keychain and the general pasteboard were not read, because
they are the person's: what was seen is that their services cannot be looked up. An Apple Event to a
decoy app did not arrive from inside, and it was not sent from outside, which could have put a consent
question on the screen. For an address beyond this Mac, one connection was tried, from inside only, and refused at once.

**Ordinary programs.** `/bin/sh`, `python3` (Apple's and Homebrew's), Homebrew's `node`, `git` (init, add, commit,
log), ripgrep and a Rust binary in the extension's folder, `mktemp` and `osascript` without an app all
worked. What broke:

| | Why |
|---|---|
| `curl` and `node` to a server | The network, as meant. Both work with the network rule on |
| An interpreter or binary under the home folder (nvm, pyenv, cargo) | Outside what it may read |
| Any tool that reads its settings at home: `~/.gitconfig`, `~/.kube/config`, `~/.aws` | The same. `HOME` has to be a private folder |
| `ps`, and anything set-user-id | Refused in every profile |
| `pgrep` | It may not list programs |
| A program with a sandbox of its own | One cannot be put inside another |
| The first `git` or `python3` from Xcode | About 1 s instead of 0.05 s, with two lines of noise, until a cache is written to its temporary folder |

So the spec's own example, a cluster's status, would **not** run confined as the profile stands: it needs
the network and `~/.kube/config`.

**Cost.** `/usr/bin/true`, 200 starts: median 2.8 ms plain, 11.6 ms confined. It keeps the process id and
start time Tervin checks a caller by, because `sandbox-exec` becomes the program.

**The trap that was found.** `(deny default)` does not cover asking about other processes. The first
profile let a program read the environment of any `node` or `python3` the person was running, tokens
included. It takes two rules together to stop it, and either alone does nothing. Others found the same
(https://github.com/craigcode/kranz/pull/319), and one project's documentation calls it impossible to stop
(https://github.com/sky-ai-eng/sandbox-runtime/pull/32). A profile that looks strict is not evidence.

**With the network rule on**, files stay closed, so a program can send only what is in its own folder, what
Tervin answered it, and what it learns about the system. It also reaches every server on this Mac that asks for no
password.

## The next macOS

*Not known.* What can be said:

- macOS 27 already took a part away. The built-in named profiles now kill the process: `sandbox-exec -n
  no-network` exits 137, *measured*. OpenSSH 10.6 lost its macOS sandbox to that SDK
  (https://seclists.org/oss-sec/2026/q4/58), and itch.io's stopped until it used a profile of its own
  (https://github.com/itchio/itch/issues/3512). Profiles given as text, which is what is proposed here, still work.
- Apple has published no date for removing it that was found.
- It fails closed in the ways that could be tried: a rule macOS does not know stops the start (exit 65), and
  a refused program does not run (exit 71), *measured*. A rule that quietly stops meaning what it meant
  would not show, which is what the self-test is for.

**The self-test.** Before the first confined start of each launch of Tervin, with the same profile text: a
decoy file, a decoy listener and a decoy process are each reached from outside, then refused from inside,
and one permitted read works inside. Eight or so starts, about 0.1 s. Any other result is "not
confined on this Mac", with the check that failed. It sees only what it tries.

## A WASM runner in its own process

Desk research; nothing was installed, so size on disk, start-up and memory are not measured.

- **Confines** more simply: "All interaction with the outside world is done through imports and exports",
  and files only by folders it was given (https://docs.wasmtime.dev/security.html). It would hold on Linux
  too. The runner itself could stand in the profile above.
- **Authors lose** what they have: a shell script, `git`, `kubectl`, any existing binary, most packages with
  native code, and starting another program at all. There are guides for Rust, C, Go, JavaScript, Python and
  others, and "the level of support varies across languages"
  (https://component-model.bytecodealliance.org/language-support.html).
- **Size**: Wasmtime 52.0.1 for this Mac is a 9.0 MB compressed download. A build with fewer features
  would be smaller; how much is not known.
- **Pace**: a new major version on the 20th of each month, supported for 2 months, or 24 months for every
  twelfth (https://docs.wasmtime.dev/stability-release.html). From 19 October to 22 December 2026 it made
  25 releases over its supported lines. Tervin would also own a versioned interface.
- **Licence**: Apache-2.0 as GitHub reads it.

## What to build

One slice, no new IPC command, but it changes how a protected program starts, so it needs its plan and review:

1. `sidecar.rs` starts an extension's program through `/usr/bin/sandbox-exec` with this profile. `HOME` and
   `TMPDIR` become a private folder, removed with the extension. Tervin Rules still decide the program's own command.
2. Two manifest keys, each with the author's reason and part of what is agreed to: `network`, which opens the
   network and nothing else, and `unconfined`, which is today's behaviour with today's warning.
3. The self-test. If it fails, a confined program does not start and the row says which check failed. It never
   falls back to starting it unconfined.

Left out until someone needs it: asking for a single file or folder at home, a list of allowed hosts, and
confining a project's sidecars.

**What the page could then say**, for a confined program and only after the self-test passed:

> macOS keeps this program from your files and from the network. Tervin checked that on this Mac when it
> started. The program can read its own folder and those of macOS, Xcode and Homebrew, and write to a
> folder of its own.

With `network`: "It can use the network, including servers on this Mac. macOS keeps it from your files."

**What it still could not say:**

- That it is safe, verified or sandboxed for good. Apple does not support this use, and a flaw in macOS is not seen.
- That a refusal was noticed. Tervin is not told what a program tried.
- Anything about processor time, memory, disk use or how many programs it starts: none is limited.
- That what it was given stays here. With the network on, a folder name from `read pane.cwd` or a form's
  answer can be sent.
- That a stop reaches everything. A child that leaves the process group outlives it, still confined.
- Anything about an unconfined program, for which today's sentence stays.

Built by #964: `specs/extensions-964/plan.md`.

## Not known

App Sandbox through a signed helper; Intel Macs and macOS before 27; certificate checks through macOS's own trust
service, which Go tools use, with the network rule on; camera, microphone, screen and accessibility; long
runs; Tervin opened from Finder; whether the profile resists somebody set on getting out. Nobody attacked it here.
