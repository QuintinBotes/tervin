# Plan: extensions as data packs, installed from a folder (#952)

Slice 1 of `specs/058-extensions/spec.md`. It adds four IPC commands to `tervin-app`, a protected
surface, so this is written before the review.

## The folder

- `extension.toml`, `palettes/*.json`, `workflows/**/*.yaml`, `commands.toml`. Any other file is listed as
  adding nothing, and is part of the digest.
- `block-engine/src/extension.rs` reads the folder and returns values. It opens files only through
  `workspace_dir::open_read_only`, joins `no_route_here_writes_or_runs_anything`, and names no opener of its own.
- The palette file is the one Settings already exports. `ui/src/design/exported-palette.fixture.json` binds the
  Rust reader and the TypeScript one.
- Refused whole, in a sentence: an unknown key, a bad id or version, `api` other than 1, `[program]` or
  `[asks]`, a link, a special file, a file that does not parse, a pack that adds nothing, a pack over a bound.

## The digest and the copy

- SHA-256 over a domain string and, for each file in path order, the length-prefixed path and the
  length-prefixed bytes.
- `extension_inspect` reads the folder and answers with every file, what it adds and the digest.
- `extension_install` takes the folder and that digest, reads the folder again, and refuses on a difference. It writes
  the bytes it just hashed from memory, never the folder again, to a new directory beside the installed ones, reads
  that back, and compares the digest once more. Only then does it take the installed name.
- The digest agreed to is kept in the workspace database, under a prefix `settings_set` refuses. It is
  written last, so a stop at any earlier point leaves an extension that is not used.
- Every read of an installed extension hashes it again. A difference means it contributes nothing, and its row
  offers the same sheet over what is there now.

## For the person

- Installed copies are in Tervin's data directory. No command takes a project, `.tervin/` has no member for an extension,
  and nothing under a project is looked at for one.
- Remove deletes the installed copy by an id matched against the listing, and the stored answer.

## What it contributes, and through what

- Palettes: the registry `findPalette` reads, under ids of their own (`extension:<id>/<palette>`), so none can
  stand in for a built-in palette or one of the person's. Not written to the person's own list.
- Workflows: rows in the Workflows panel and the command palette. `workflow_plan` fills them; the listed lines
  go through `startStepRun` and Tervin Rules as a project's do. Installing is the consent, in place of `.tervin/`'s.
- Saved commands: rows in the saved-commands picker, which types a line with no Return.
- Each names its extension.

## Not here

Programs, `[asks]`, Git addresses, catalogues, updates as a diff, triggers, notebooks, layouts, the full page (#953).
