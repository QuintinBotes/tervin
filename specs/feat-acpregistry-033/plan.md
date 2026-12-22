# Plan: the ACP registry picker (spec 033 US5: T057, T058, T060, T061; issue #129)

The design is `specs/033-protocol-currency/reviews/us5-registry.md`, F1 to F9 with both rounds' corrections. This
page records only what this build adds to it. T066 is built (`an_added_acp_agent_launches_with_its_arguments_once`).

## Surfaces

1. `agent-runtime/src/acp/registry.rs`: `read_index()` over a private `read_index_from(url, deadline)`, one `GET`.
2. IPC `acp_registry_read()`: no argument, returns `RegistryRead { url, read_at, platform, version, entries, unreadable }`.
3. `OUTBOUND`, SECURITY.md's row, count and proxy paragraph.
4. `ui/src/surfaces/settings/acpregistry.tsx`, drawn inside `AddAcpAgent`. All four land in one commit (F8).

## Decided here

- **A generic client name (changes F1).** The coordinator's brief for this build asks for one, where F1 sent none. The
  request carries `User-Agent: acp-client`, a constant that names neither Tervin, its version nor this machine.
- **The host says which platform it is** (`darwin-aarch64`), in the registry's own spelling, so the window can name the
  one archive that applies. It is local metadata and is never sent.
- **A package this build cannot restate is not a package.** `parse_index` dropped a non-string argument or `env` value,
  so a fill would have differed from what was published and an entry that needs `env` could have looked as if it did not.
  Such a distribution is now `Other`, as is an empty package name or one beginning with `-`, which the runner would
  read as an option (`npx -y -c <command>`) while the sentence beside it spoke of fetching a package.
- **At most 1,000 entries are read.** The 4 MiB cap alone admits over a million empty entries, each a row in the window.
- **Invisible characters.** Published text is drawn through `Literal`, and a command holding one is not filled, because
  the field could not show what it would run.
- **Discovery's mark** for a runner's row says the runner was found, not the agent, for the reason F9 gives the version.

## After the review (`review-round1.md`)

- An entry is filled only when it pins one version of one package by name; the sentence adds that a copy on this machine
  may run instead. Entries over 16 KiB or eight distributions are counted and not listed, and a row draws 300 characters.
- A name the field could not show is left empty; a profile Add would replace is named above the button.
- The runner is read from the profile where nothing was found, and Agent tools and Look again name it too.

## Tests

F1 to F4's list in `registry.rs`; T057's list in `settings.acpregistry.dom.test.tsx`; the outbound sweep and SECURITY.md
test. The proxy and `HOME` tests run in a child process, because the environment is the process's and
`read_index_from` stays private.
