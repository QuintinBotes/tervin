# Spec 36 — One answer to "which project am I in"

Owner findings #4, #8 and #9a, from real use on 2026-08-22. They look like three bugs and
are one, and the third is a safety failure rather than a cosmetic one.

## Context

The pane footer knew the truth the whole time: it read `.../quintinbotes/tervin-testbed`.
Everything else read `environment.project_root` (`store.ts:6076`), resolved once at startup
and never revisited — so the top-left tag said `tervin`, the explorer was rooted at
`~/Projects/tervin`, the status bar said `zsh · .../Projects/tervin`, and **a Thread
started from that window edited `~/Projects/tervin`** while its header said "Editing the
project directory directly".

The owner believed they were pointed at a scratch repository. An agent edited the real one.
That is the finding; the other two are the same fact showing through different surfaces.

## Slices

### 36.1 — Write down the decision that has now been taken

**Decided by the owner on 2026-08-22: the project root follows the focused pane's cwd.**
It is not a question for the implementer; it is the constraint to build to.

The alternative — a root fixed at launch and moved only by *Open a different project* —
was rejected because it keeps the footer and the tag disagreeing by design, and this bug
was the owner reading the footer and believing it. Following the pane makes the footer the
one truth and everything else its consequence.

Two things that decision does not license, and the implementation has to get both right:

- **Resolve to the enclosing repository, not to the literal cwd.** `cd src/` inside a
  project must not re-root the window at `src/`. The root is the git toplevel containing
  the pane's cwd, and the cwd itself only when there is no repository around it. Otherwise
  the risk the owner named — a `cd` deep inside a tree silently redefining the project — is
  exactly what ships.
- **Following is not silent when an agent is running.** A root that moves under a Thread
  that is mid-turn changes where the next tool call writes. A Thread already running keeps
  the root it launched with; the move applies to the next Thread. Say so where it shows.

Today's behaviour is worse than either answer, because four surfaces disagree and the one
deciding where an agent writes is the wrong one.

Write the decision in `docs/ARCHITECTURE.md` in its own voice: what the root is, what
changes it, and what deliberately does not. *Exit:* `docs/ARCHITECTURE.md` states it in its own voice — what the root is, what moves
it, and what deliberately does not — and a test asserts the sources agree with the decision
rather than merely with each other.

### 36.2 — Every surface reads the one answer
Tag, explorer, status bar and Thread launch cwd take the same value. Where a surface shows
something else (a pane whose cwd differs from the project root is normal and fine), it must
be legible as a different fact rather than a contradiction. *Exit:* a test drives a `cd`
out of the project and asserts what each surface says.

### 36.3 — A Thread states where it will write, before it starts
The strongest guard, and it holds even if the root is later got wrong again. The composer
says the directory the Thread will edit, in a form the user can check, **before** Send —
not only in the header once it is running. A shared-tree Thread already warns; that warning
is worth nothing if the directory named in it is not the one the user thinks they are in.
*Exit:* a DOM test asserts the pre-send statement, and that it names the resolved absolute
path rather than a label.

## Verification
```sh
cargo test --workspace --no-fail-fast && pnpm exec vitest run
```
Manual: `cd` to another repository in a pane and confirm all four surfaces agree, then start
a Thread and confirm it edits where it said.
