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

### 36.1 — Decide what the project root *is*, and write it down
This is a decision before it is a patch, and both answers are defensible: the root follows
the focused pane's cwd, or it is chosen explicitly (the palette already offers *Open a
different project*). A terminal where `cd` silently redefines the project would be its own
surprise — but today's behaviour is worse than either, because four surfaces disagree and
the one that decides where an agent writes is the wrong one.

Write the decision in `docs/ARCHITECTURE.md` in its own voice: what the root is, what
changes it, and what deliberately does not. *Exit:* the document states it; a test asserts
the sources agree with the decision rather than with each other.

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
