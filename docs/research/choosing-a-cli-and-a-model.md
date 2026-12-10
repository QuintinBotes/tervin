# Choosing a CLI and a model

*Research note, 2026-09-14. Four investigations run in parallel: what the tree does, what the
installed binaries actually answer, what comparable products do, and what the interaction asks
of somebody who did not build Tervin. Everything below that is stated as fact was observed by
running something; everything that was not is in "What nobody established".*

This note is research, not specification. It records what was measured and what follows from
it. No code changes with this file.

---

## The finding that changes a decision

**`codex debug models` exists, and it renders the model catalogue as JSON.** Offline, without
authentication, in 33 milliseconds, served from `~/.codex/models_cache.json`. Eight entries on
codex-cli 0.153.4, each carrying `slug`, `display_name`, `description`,
`supported_reasoning_levels`, `default_reasoning_level`, `visibility` and `supported_in_api`.
With `CODEX_HOME` pointed at an empty directory it still answers, with eleven bundled entries,
and `codex debug models --bundled` is documented as exactly that.

`crates/agent-runtime/src/codex/runtime.rs:205-213` ships `models: Vec::new()` on the written
argument that the CLI publishes no enumerable set, so a picker would be Tervin's guess at a
catalogue. **That premise is false for this binary.** The comment beside it also misquotes
`codex --help`. Both should go, and the empty list with them.

This is the honesty rule pointed back at us. The adapter declares `model_selection: Supported`
at line 115 while offering nothing to select, and the reason it offers nothing is a claim about
a binary that nobody re-checked.

## What the tree does today

Four adapters. Two override `launch_options`; only one returns a model list.

| Runtime | Model list | `model_selection` | Where the session's model comes from |
|---|---|---|---|
| Claude Code | five hardcoded aliases | `Supported` | the runtime's own init message |
| Codex | empty | `Supported` | the string Tervin asked for |
| ACP | none | declared | `config.model` is never read at all |
| Local endpoint | none | `Supported` | the profile's `model` if set, else element zero of `/v1/models` |

Three of those rows are a problem, and they are three different problems.

**Codex and the local endpoints declare a capability the interface offers no way to exercise.**
The composer draws the picker only when the list is non-empty, and substitutes a written reason
only when the level is `unsupported`. `Supported` with an empty list draws nothing whatever.
That is the silent disabled control the interface rules reject, arrived at from the other side.

**The ACP adapter discards a model named in a profile.** `commands.rs:4544` sets `config.model`
for every runtime; `crates/agent-runtime/src/acp/mod.rs` never reads it. The top bar draws the
profile's model regardless, so a profile naming a model for an ACP runtime shows that model as
the one the next Thread will use, and it has no effect on the launch.

**Two adapters report the requested model back as the session's model**, and the status bar
labels that value "The model this session reports using". For Codex and for local endpoints
there was no report. The Claude adapter does it correctly, out of the init message, which is
what makes the other two wrong rather than merely unsourced.

**The local endpoint is the sharpest case**, because it is the one runtime that has *observed*
its list. `local/mod.rs` probes `GET /v1/models`, parses the ids, writes "N model(s) loaded"
into the discovery note, and then `launch` takes `.next()` off the iterator. The comment above
the capability declaration reads that the point of the adapter is to pick from what the server
actually has. There is no path in the product that lets anyone pick.

## What the binaries answer

Run, not read. Claude Code 2.1.270, codex-cli 0.153.4, gemini 0.56.0, cursor-agent 2026.01.28.

- **The Claude model list is correct.** All four offered aliases resolve live, and the CLI's
  own help documents them as aliases. This is the one model surface in the tree with no gap.
- **The effort lists match both binaries**, by the method their comments claim. Both comments
  reproduce.
- **Codex effort should be per model, not one closed list.** The catalogue gives
  `supported_reasoning_levels` per slug. Today's global list offers `minimal`, which no model in
  the catalogue supports and which the binary echoes back without complaint, and withholds `max`
  and `ultra`, which three models do support.
- **Claude can enumerate its own models for free.** `claude -p "/model"` is a local command:
  zero cost, zero API milliseconds, 11ms against a refused endpoint. The `Available:` clause is
  parseable out of the JSON result.
- **Do not derive an effort list from a rejection message.** `--effort ultracode` is accepted
  silently while `--help` names five values and `/effort` names seven. The two surfaces of one
  binary disagree, so a picker has to pick a side and say which.
- **Both CLIs put the unknown-model warning where a UI can find it**, and Codex puts it in a
  shape that will mislead: a `--json` `item.completed` whose `item.type` is `"error"` on a run
  that then continues. Rendering that as a failed turn would be wrong.
- **A binary that answers `--version` is not an agent that can run.** `gemini` resolves, reports
  0.56.0, and fails every invocation with an ineligible-tier error. The ACP probe will list it
  as available. Discovery's `available` means a binary resolved and nothing more.
- **An empty enumeration is not an empty catalogue.** `cursor-agent models` exits 0 printing
  that no models are available for this account, while signed out. Whatever reads a list needs
  the third answer `Located` already models, could not establish, rather than collapsing it
  into none.

## What comparable products do

Five distinct answers to "where does the list come from", not a spectrum: bundled with the
binary and versioned with it; asked of the provider at runtime with an off switch; hand-typed
per provider in that provider's own vocabulary; a third-party normalised catalogue fetched and
cached; or no list at all.

Three things from the survey bear on Tervin directly.

**ACP stabilised session config options on 2026-06-24**, with `model`, `model_config` and
`thought_level` categories, `session/set_config_option`, and an authoritative `currentValue`.
`docs/AGENTS.md:303` says ACP has no model selector in the protocol. That sentence is now
wrong, and the correct reading is that an ACP agent may or may not declare one and Tervin
should draw whatever it declares. It is also the strongest available template for a
provider-neutral picker: the agent owns the rows, ids are opaque to the client, the client
groups by category, the agent always has a default so the control stays optional, and an
unrecognised option type is ignored rather than failed on.

**The cross-provider vocabulary problem has exactly two shipped answers, and they are
opposites.** Publish the shape of each provider's control as a typed union and let the
interface choose the widget; or refuse to normalise and keep each provider's keys in its own
block. A shared low/medium/high scale is a third option that misrepresents both.

**"Which model actually ran" has three designs and they are not interchangeable.** A single
served-by field covers the common case and misses that a switch happened. A per-attempt
structured record covers the switch. Neither covers sticky continuation. Four public catalogues
ship per-row obsolescence, and one ships an alias target distinct from the routing id for the
majority of its rows, which is the data a picker would need to stop offering a retired name.

## The interaction

One row, three controls, in the order a person decides in: route, profile, model. On both
composers. Almost every part of this is Glow components that already exist, and the new pixels
are mostly words.

**Four answers for a profile row, and the fourth is the one that matters.** Checked and fine:
add nothing. Checked and absent: carry the discovery note's own sentence. Never checked: say
so. Those last two cannot be told apart today, because the only difference is the wording of a
note. The fix is a typed discriminant on `Discovery`, built where the note is built, and
emphatically not a match on the note's text, which `binaries.rs:99-111` forbids by name.

**Add the missing branch to the model row.** Today the composer branches only on `unsupported`.
A non-empty list draws the picker. An empty list at `supported` or `partial` should draw the
runtime's own sentence where the picker would be, never nothing.

**A model the CLI does not know is not Tervin's to refuse.** Where a profile names something
absent from the adapter's list, draw it at the head, selected, noted as coming from the
profile. The CLI is the authority on whether the name is real. Tervin's honest position is that
it was asked for and has not been answered yet.

**Put the way out beside the choice.** When nobody has checked, a ghost button in the same row
that calls the same refresh Settings calls. It needs a timestamp discovery does not carry.

**Four things in the current interaction are already right** and each has a reason written
beside it: the unprettified runtime id, "No agent profile" rather than "No agent", the visible
duplicate-id row, and the green dot that does not claim the agent works. Leave all four.

Smaller, and each a defect on its own: the model placeholder reads the start-mode string; the
composer's model picker has no test at all; the one option group is labelled MODEL inside a
field named Model; the top-bar menu does not return the keyboard when it closes and claims
selection with an attribute its role does not support; the palette keeps a fifth copy of the
profile list instead of reading the one the other four read; and a dropped default selection
says nothing.

## What follows

In the order the evidence supports, not the order of effort.

1. Delete the Codex empty-list premise and read `codex debug models`. Budget the probe.
2. Give the local adapter a `launch_options` that returns what its probe already found.
3. Stop reporting a requested model as a reported one, on both adapters that do.
4. Read `config.model` in the ACP adapter, or stop drawing it for ACP profiles.
5. Add the composer's missing branch, so an absent list says why.
6. Give `Discovery` a typed discriminant for "could not establish" and a checked-at timestamp.
7. Correct the three sentences in `docs/AGENTS.md` that this note contradicts.

Items 1 and 2 are the ones that move the product from claiming a capability to having it.
Item 3 is the honesty rule literally. The rest is interaction.

## What nobody established

Written down because unverified is acceptable and discovering it later is not.

- Whether `codex debug models` is a stable interface. It lives under a debug subcommand, which
  is not a contract, and the JSON shape could move between 0.153.x releases.
- Whether an unknown model that the Codex API accepts runs to completion on fallback metadata
  while Tervin reports the requested name. The metadata warning was observed; the completion
  was not.
- Whether the `Available:` list from `claude -p "/model"` is reshaped by the model-picker
  setting. One attempt left the line byte-identical, but the setting's shape is undocumented
  here and may have been ignored silently.
- Whether `claude --effort ultracode` is actually applied. It produced no warning, unlike three
  other invalid values, but the effort it then reported was this machine's configured default,
  so silence is not proof.
- Whether a disabled row's reason is announced in the shipped WebKit webview. The test runs
  under jsdom, and `docs/INDICATION.md` already records that nobody has listened to a disabled
  control in a real window.
- Whether a person who did not build Tervin can read the vocabulary the pickers use. "Agent
  profile", a bare mono runtime id, and a tier chip whose full label lives only in a title
  attribute were all flagged and none was tested on anybody.
- Whether the Terminal surface's composer and the Agents surface's composer are both meant to
  survive. They draw different controls for one decision, and the two-composer question is
  upstream of most of the interaction work above.
- Whether the login-shell resolution branch works in a real `.app`. All four binaries resolved
  on the inherited PATH here, so that branch never decided anything.
- Goose was not covered at all. Its documentation returned a 404 and the binary is not
  installed here. It is the notable omission from the survey of agent CLIs with provider
  abstraction.
