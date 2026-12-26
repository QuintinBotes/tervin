# An agent uses a secret without seeing it (#916)

**Status**: a design for the owner to choose from, 2026-12-26. Nothing here is built. Code facts were read
at `8b5968e2`. "Observed" means it was run for this document with a dummy value; "documented" means it was
read and not tried.

## The short version

An agent gets a stand-in, and Tervin puts the real value in on the way to one address. Tervin then no longer
hands the agent the value. **It cannot stop a program running as you from finding the value another way, and
it does not stop an agent from misusing what the secret allows.**

Recommended: **option B**, a local address for tools that take one. It needs no certificate authority and
touches no HTTPS connection of anybody else's. Option D, which does, should wait until B has been used and
something you need cannot work with it.

To decide, read about ten minutes: skip the table of tools, each "Must be built" list, the tests and the
sources. Those are for whoever builds it.

## What Tervin does today

- **For a named secret it keeps the name, not the value.** A profile lists variables in `secrets_from_env`.
  At launch the value is read from Tervin's own environment and set on the agent
  (`AgentProfile::resolved_env`, `crates/agent-runtime/src/profile.rs`). The agent, and what it starts, can
  read it. A value typed by hand into a profile's `env` is different: it is stored in `agents.toml` (a known
  gap in SECURITY.md) and wins over the named one.
- **An agent also inherits the rest of Tervin's environment.** `apply_env` adds and removes named variables;
  it does not start from an empty list. Opened from the Dock that is little; started from a shell it is
  everything the shell exported.
- **Nothing is in the Keychain**, by decision: the app is unsigned, so a stored item would ask again or
  become unreadable after a rebuild (SECURITY.md, "Why unsigned was a decision"). This design keeps that.
- **One value is already held in memory only.** You paste SCF's deciding token, and Tervin holds it for one
  server until you forget it, change the server or close Tervin, because a variable would hand it to every
  agent (`crates/tervin-app/src/scf.rs`). Option B starts from this pattern.
- **A container gets the value too.** It crosses by name (`docker run -e NAME`), so it is not in the command
  line, but it is in the container's environment. The network is "bridge, egress open": there is no egress
  control. Containers are not offered for Claude Code profiles.
- **There is no proxy that adds credentials.** `preview_guard.rs` is a loopback proxy for the browser
  preview, with a random password per window. It is a useful pattern, but it only passes bytes. Sidecars
  (spec 041) are programs a project asks Tervin to run, and are not a place for a secret.
- **Events are stored as the agent sent them.** A value the agent prints is kept in the local database.

cmux 2 does option D for agents on its cloud machines: a placeholder, a local proxy and an in-memory
certificate authority (documented in its public change description and shipped documentation; not tried
here, and no code was copied).

## Which tools can be pointed somewhere else

| Tool | Takes another address | Honours a proxy variable | Can trust an extra certificate |
|---|---|---|---|
| Claude Code 2.1.358 | `ANTHROPIC_BASE_URL`, model traffic only (documented) | `HTTPS_PROXY` (documented) | `NODE_EXTRA_CA_CERTS` (documented) |
| Codex 0.180.0 | `openai_base_url` or a provider's `base_url` (documented) | Not found in the two official pages read; public reports use `HTTPS_PROXY` | `CODEX_CA_CERTIFICATE`, then `SSL_CERT_FILE` (documented; a public report says one connection type ignored the second) |
| gh 2.106.0 | No base URL. Its `http_unix_socket` setting sends plain HTTP to a local socket (**observed**, `gh api user`) | Not checked | On macOS, `SSL_CERT_FILE` only from Go 1.27 (documented); this Mac's copy is built with 1.27.4 |
| npm 10.9.9 | `registry` (**observed**, with a token sent to it) | `HTTPS_PROXY` (documented) | `cafile` (documented) |
| curl 8.14.1 | The address is an argument, so the agent must use the local one | `HTTPS_PROXY` (**observed**) | `CURL_CA_BUNDLE` (documented) |
| git 2.54.0 | `url.<base>.insteadOf` (**observed**) | `http.proxy` or the variables (documented) | `GIT_SSL_CAINFO` (documented) |
| Node 22 `fetch` | Up to the program | **Ignored by default** (observed); needs `--use-env-proxy` or `NODE_USE_ENV_PROXY=1` (documented) | `NODE_EXTRA_CA_CERTS` (documented) |

No agent was run. Whether an agent's own command sandbox lets its tools reach a loopback address was not
checked for either agent.

## What no option protects against

These hold for B, C and D, except that C helps with the second. SECURITY.md must say them in the same change
as any code.

1. **A program running as you.** It can read your shell's startup files, password files, and other places
   the value is kept, and may be able to attach a debugger to Tervin. An agent on this Mac is such a
   program. If the value is exported in `~/.zprofile`, the agent gets it by starting a login shell.
2. **Misuse of what the secret allows.** A page or file can talk the agent into asking the allowed host for
   something harmful, or into reading private data there and sending that data elsewhere. The value stays
   hidden; the damage does not need it.
3. **A listed host that gives the value back**, in an answer or an error page, or that hands out a new
   token. A new token is not a value Tervin knows, so nothing hides it.
4. **What the listed host logs**, and what it does with the value.
5. **Tervin's own memory, and the clipboard.** The value passes through ordinary memory, which is not
   scrubbed. A crash report or swap may hold it. If you copy it to paste it, the clipboard holds it too, and
   so may a clipboard history or your other Apple devices.
6. **The other children of the agent.** They inherit the stand-in and can use it as the agent can.

## Option A: do nothing more

**You see**: no change, except two plain sentences in SECURITY.md and docs/AGENTS.md: a named secret is
readable by the agent and everything it starts, and a narrow, short-lived token is the best defence.

**Hides**: a *named* secret's value from the profile file, command lines and Settings, as now. It does not
cover a value typed into `env`, or one an agent prints, which Tervin stores with the transcript. Nothing is
hidden from the agent.

**Does not protect**: against any of the cases above, or against an agent that prints its environment into
the transcript, or sends the value to any host.

**Build**: the sentences. **Fails**: it cannot; it makes no promise.

Worth knowing: Claude Code can strip credentials from the commands it starts
(`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`, documented). It leaves GitHub tokens in place.

## Option B: a local address that adds the secret (recommended)

**You do**: in a profile, press Add a secret by address and fill in a name (`EXAMPLE_TOKEN`), one host
(`api.example.com`), the header it goes in, and the variable the tool reads its address from
(`EXAMPLE_URL`). Before a Thread starts, a sheet shows that host, header and what is allowed, and asks you
to paste the value. Tervin holds it until you press Forget, change the route or close Tervin.

**The agent gets** `EXAMPLE_TOKEN=tervin-stand-in-<random>` and `EXAMPLE_URL=http://127.0.0.1:<port>`. The
stand-in is new for every launch, a resume included. A tool sends its request there. Tervin checks the
stand-in, builds a new HTTPS request to the one host, puts the value in the one header, and passes the
answer back. A request made straight to any other host never meets Tervin, so Tervin adds nothing to it.

**Hides**: the copy Tervin would otherwise have handed over, from the agent, its children, its transcript
and any host but the listed one. It does not hide a copy they can find elsewhere.

**Does not protect**, beyond the list above:

- **The stand-in is usable.** Anything that reads it can spend the secret through Tervin until that launch
  ends or you press Forget. That includes another machine, if a program here relays for it.
- **Redirects.** Tervin never follows one; it passes it back, and the tool may follow it. If it leads back
  to the local address, that is a new request, checked like any other, and it gets the value for the one
  host. If it leads elsewhere, Tervin is not involved. It may be a signed link that works without a secret,
  and the agent sees that link.
- **A tool with a fixed address** goes to the real host with the stand-in. A host that needs the secret
  refuses it. The value is not sent.
- **Tervin sees the traffic** of these requests in the clear, as it must. It keeps none of it.

**Must be built**

- A listener on `127.0.0.1`, on a random port, one per Thread and route. It uses a real HTTP parser and
  builds each outgoing request from checked parts. It never copies the raw request across.
- Outgoing rules: HTTPS with normal certificate checks; the fixed host and port 443; no redirect, no proxy,
  and retries turned off explicitly, as `scf.rs`'s client does (`models.rs`'s does not). An absolute
  address, a different `Host`, `CONNECT`, an upgrade, a method-override header or a second `Authorization`
  is refused.
- Only a path and query come from the caller, and they are *set on* the approved address, never joined to
  it: joining `//other.example/x` would change the host. Scheme, host and port are checked again just before
  the value goes in.
- A type of its own for the value that cannot be printed or serialised. SCF's holder has this; the text
  inside it is an ordinary string, so B must go further.
- **Two lifetimes.** The value lasts until Forget, a changed route or closing Tervin. The permission to use
  it lasts for one launch. Forget, stop, exit, a failed launch and a resume each end that permission at
  once, on connections already open too. It is checked just before each request is sent. One already sent
  cannot be called back.
- **What you approved is held in memory with the value.** The agent can edit `agents.toml`. The approval
  names the profile and the whole route, and is compared again **at the launch itself**, not only when the
  sheet was drawn. Any difference refuses the launch until you paste again. Otherwise a changed host would
  receive your secret.
- **Only a Thread you start by hand** may use it at first. Board launches, scheduled or unattended ones and
  containers are refused with a reason, not started without the secret.
- The launch is refused if that name is set in the profile's `env` or `secrets_from_env`, in Tervin's
  environment or in your login shell, or if the login shell could not be asked. It is also refused if any
  variable the agent would receive contains the value, under any name. A copy in a file, or under another
  name in the login shell, is **not** found.
- An entry in SECURITY.md's outbound table and in `nothing_leaves_this_machine.rs`, and new window commands,
  which are a protected surface: a written plan before the change, and the Codex review the current rules
  ask for.

**How it fails**: closed. No value held: the launch is refused and says so. Tervin quits: the connection is
refused. Wrong stand-in: 401 and nothing is sent. Host unreachable or its certificate is bad: 502 with the
kind of error, and no address or header. A network that needs a proxy: it does not work, and says so.

**Later, each with its own decision**: gh through its socket; npm through `registry` (whether the lockfile
then records the local address was not checked); git; model keys through `ANTHROPIC_BASE_URL` or
`openai_base_url`, which would send your whole conversation through Tervin; containers, which can keep an
agent away from other copies because your home folder is not mounted, though the worktree, an extra mount or
the image may still hold one. Docker documents `host.docker.internal` for reaching the Mac. Whether it
reaches a loopback-only port under OrbStack was not checked.

## Option C: a command that makes the request for the agent

**You do**: set up and paste as in B. **The agent runs** `tervin ctl secret-request example GET /v1/items`,
and Tervin Rules decide each request before it is sent, as for `browser-act`. You can be asked every time.

**Hides from**: the same as B. **Better than B**: each request is a real decision with an audit pair, so
this is the only option that helps with misuse (case 2). **Does not protect**: against the rest of the list,
or a yes given without reading. Redirects are returned and not followed, as in B.

**Must be built**: B's outgoing half, a new control command, a Rules action, its sheet and its audit rows.
Three protected surfaces. External control lets other programs in, so naming `example` must not be enough:
the request has to carry the live Thread's own token, as `browser-act` does, and that Thread must hold the
route. Your yes is for that exact request, and both are checked again after you give it. **Fails**: closed,
also when external control is off or the audit rows cannot be written.

**Its cost**: npm, gh, git and SDKs cannot use it. The agent has to know the command, and will often reach
for curl first.

## Option D: stand in the path of HTTPS for listed hosts

**You do**: name a secret and its hosts. Tools need no new address. Tervin sets `HTTPS_PROXY` and several
certificate variables on the agent. For a listed host, Tervin opens the encrypted connection, swaps the
stand-in for the value and encrypts it again. Every other host is passed through unopened.

**Hides from**: the same as B, for more tools.

**What trusting the certificate authority exposes.** Whoever holds its private key can pretend to be *any*
site to a program that trusts it. The setting that limits an authority to certain names could narrow this,
but whether each tool obeys it was not checked.

- **Who trusts it**: only programs given the variables, so the agent and its children. It must never go into
  the Keychain or system trust: then apps across the Mac that use that trust would accept it until somebody
  removed it.
- **For how long**: one authority per Thread, its key only in Tervin's memory. When the Thread ends, Tervin
  drops the key and stops answering. **It cannot take back trust a running program has already loaded.** A
  child left running may trust that authority until it exits, whatever expiry date it carries, because not
  every program checks the expiry of a root. That matters if a key was copied out first, so the certificates
  made for each host must be short-lived too (an hour at most).
- **What Tervin sees**: everything sent to and from the listed hosts, not only the header.
- **Side effect**: some of these variables add to a tool's normal list and some replace it, or turn off the
  system's own checking (Go 1.27 on macOS, documented). Each tool needs its own handling, and a mistake can
  break its other HTTPS connections.

**Does not protect**, beyond the common list: against a program that ignores the proxy (Node's `fetch` does
by default), resets its environment or matches `NO_PROXY`: it goes straight out with the stand-in. One that
pins certificates refuses the connection. A shared service can route a request to someone else's site, so
the tunnel's destination, the TLS server name, the request's own host (`Host`, or `:authority` in HTTP/2)
and the approved host must all agree, and the right stand-in must be present, before the value goes in. A
redirect to another listed host is a new request there.

**Must be built**: all of B's outgoing half, plus a certificate authority, TLS on the listening side, a
proxy that opens some connections and tunnels the rest, and a per-tool set of variables to keep current. If
you already use a proxy, the two must be chained or the launch refused.

**Fails**: closed for the secret, but **loudly for everything else**: if this proxy stops, everything that
goes through it stops, probably the agent's model connection included. Programs that bypass it carry on.

## Side by side

| | A | B | C | D |
|---|---|---|---|---|
| Tervin hands the agent the value | yes | no | no | no |
| Certificate authority | no | no | no | yes |
| Works with unchanged tools | yes | those that take an address | no | most, not all |
| Each request can be refused by you | no | no | yes | no |
| A same-user program can still find the value | yes | yes | yes | yes |
| Size | tiny | medium | medium to large | large |

## Recommendation: B, starting small

B gives the thing #916 asks for with the least new trust: a mistake puts the secrets you pasted at risk, not
the agent's other connections. Removing it leaves only a few settings and audit rows. D puts Tervin in the
path of far more traffic to reach the tools B cannot. C can be added later on B's outgoing half.

**First slice**: one secret, one exact host, `Authorization: Bearer`, `GET` and `HEAD` only and no request
body, for an agent on this Mac, with the value pasted and held in memory. Answers are read whole before any
of one is passed on; the 4 MiB limit is applied while reading, and Tervin asks for them uncompressed. A
larger or compressed one is refused, and trailers are dropped. If the exact value is in the answer's headers
or body, the answer is withheld. That catches a plain echo, and **not** an encoded or split one, so it is
never described as protection.

**What the interface may say**: "Tervin passes a stand-in under this name. A copy of the value elsewhere may
still be found." Never "protected", "secure" or "the agent cannot get it". The profile's row stays Partial
with that note.

**Tests**, each with a dummy value, a real child process and a real local HTTPS server whose test
certificate is trusted only by the test's own client:

1. `a_child_sees_the_stand_in_and_never_the_value`: a real shell prints its whole environment.
2. `a_request_to_the_listed_host_carries_the_value_and_one_elsewhere_does_not`: two servers, real curl.
3. `tervin_follows_no_redirect`: a relative one and one to the second server, with curl following and not.
4. `a_request_that_could_change_the_destination_sends_nothing`: an absolute address, `//other.example/x`,
   backslashes, another `Host`, `CONNECT`, a method override. The server counts zero.
5. `only_get_and_head_without_a_body_are_sent`: POST, a GET with a body, two `Authorization` headers and
   broken framing each reach the server zero times.
6. `a_wrong_or_ended_stand_in_sends_nothing`: after Forget on an open connection, stop, exit, a failed
   launch and a resume.
7. `a_route_or_profile_changed_after_the_paste_refuses_the_launch`: changed between the sheet and the press;
   and `a_launch_path_that_is_not_supported_is_refused`.
8. `a_second_copy_in_the_environment_refuses_the_launch`: in the profile's `env`, in the login shell, the
   value under another name, and a login shell that does not answer.
9. `an_answer_holding_the_value_is_withheld`, in a header and across two chunks of the body; and
   `an_answer_over_the_limit_or_compressed_is_refused`, at exactly 4 MiB and one byte more.
10. `a_failed_request_is_sent_once_and_uses_no_proxy`: a refused HTTP/2 stream, a timeout and a proxy
    variable.
11. `the_value_is_in_no_log_audit_row_block_event_or_error`: drive the real event, Block and audit paths,
    after a success, a 401, an echo, a bad certificate and a refused connection. Then read each returned
    error, the captured log and every file in the test's data directory.

The audit records the secret's name, host, method, status and time. It never records the path or query,
which can hold secrets of their own.

**Not proved by these tests**: that a real agent works with it. That needs one run you start yourself.

## Decisions for the owner

1. **Which option?** *Recommended: B, first slice only.* It is easy to take out again.
2. **May Tervin ever stand in the path of HTTPS?** *Recommended: no, until you name a tool you need that B
   cannot serve.* If that day comes, never through the Keychain or system trust.
3. **Where is the value kept?** *Recommended: in memory, pasted once each time Tervin opens.* It is a
   nuisance. The alternatives are a variable, which the agent can read from your login shell, or the
   Keychain, which you have already decided against.
4. **What if Tervin finds a second copy, in your shell or the profile?** *Recommended: refuse to start, and
   say why.* A warning would let the row claim something untrue.
5. **May an agent change things with the secret, or only read?** *Recommended: only `GET` and `HEAD` at
   first.* Writing is a separate switch for each secret, later. Some services change things on a `GET`, and
   Tervin cannot tell.
6. **May a project's own files ask for a secret route?** *Recommended: no.* A cloned repository should not
   be able to name a host for your secret. Only you add one, in your own settings, and only a Thread you
   start by hand uses it.
7. **May your model key go through this later?** *Recommended: not now.* It would pass whole conversations
   through Tervin and needs a paid run to check.

## Sources

- Local, 2026-12-26: `claude --help`, `codex --help`, `gh help environment`, `gh config --help`, npm's
  bundled configuration page, `man curl`, `man git-config`, `node --help`. The "observed" cells used
  throwaway local servers, an empty configuration and a dummy token.
- Claude Code: <https://code.claude.com/docs/en/env-vars>, <https://code.claude.com/docs/en/network-config>.
- Codex: <https://learn.chatgpt.com/docs/config-file/config-reference>,
  <https://learn.chatgpt.com/docs/auth>; the report is <https://github.com/openai/codex/issues/46489>.
- Go on macOS: <https://pkg.go.dev/crypto/x509#SystemCertPool>. Docker:
  <https://docs.docker.com/desktop/features/networking/networking-how-tos/>.
- cmux: <https://github.com/manaflow-ai/cmux/pull/34708> and the documentation shipped with 2.0.0.
