# Plan: a kit for people who write extensions (#959)

Slice 8 of `specs/058-extensions/spec.md`. It adds a field to an IPC answer and a reserved key, both protected, so
this is written before the code and the review is of the diff.

## The command line

`tervin extension new|check|pack`, in `extension_cli.rs`, with its words in `cli.rs`'s table. No running Tervin, no
database, no network, and nothing of the folder is run.

- `new --id <publisher.name> [--program] <folder>` makes the folder, and refuses a path where there is anything.
  What it writes is one of the two examples under the person's id, so the template is a thing the tests start.
- `check <folder>` calls `extension::read`, which is what the app's sheet calls, and prints its sentence unchanged on
  a refusal. Else every file with what it adds, the program with its asks, and the digest. Warnings only for what is
  certain: a hidden file is part of the digest; a file in `palettes/` or `workflows/` that is not read as one; a
  program that asks for nothing can show nothing.
- `pack <folder>` writes `<id>-<version>.tar` in the directory it is run in, never over a file and never inside the
  extension's own folder, where it would change the digest. The files are the ones the digest covers, in its order.
  **Format: ustar, uncompressed, written by hand.** It is one 512-byte header and the bytes for each file, `tar`
  reads it on every Mac, and it is the same for the same files because owner, group and time are 0. A crate would be
  a dependency for forty lines, and compression would make the bytes depend on a library's version. Nothing in Tervin
  reads the archive, and the output says so.

## Reading the folder again

- An install from a folder records that folder and the digest agreed to under `extension.folder:<id>`, a key
  `settings_set` refuses. `extension_list` answers it as `source` only while that digest is still the one agreed to and
  the folder is there, so an install by another road (#954) needs to clear nothing. Remove deletes it.
- The row's press calls `extension_inspect` on it, which is the path a picked folder takes: the same sheet, the same
  digest sent back, the same stop of the program. Where the digest is the one in use, it says so and draws no sheet.
- `extension_list` answers the copy's digest too, for that comparison.
- Nothing watches the folder and nothing is reloaded without the press.

## The contract, written down

`docs/EXTENSION-API.md`, contract 0. `operation`'s match becomes a table, the refusal words become one enum whose list
is made by the macro that makes the enum, and the field lists `sidecar.rs` checks get names. Two tests hold the
document: one compares keys, asks, operations with their fields, limits and refusals as sets, so either side moving
fails; the other sends every request the document shows over the real socket and compares the reply.

## A file larger than 256 KiB

The bound on a file is the shared reader's, chosen for documents a person types. The cost of a larger one is the read
and the hash, and both are already bounded by the 4 MiB all the files may hold together: sixteen files of 256 KiB cost
today what one of 4 MiB would. So the bound on one file becomes the bound on all of them, the files Tervin parses keep
256 KiB, and the hashing every two seconds is not changed: it still reads every byte, so it is as honest as it was.
Measured on an M-series Mac: `tervin extension check` over 4 MiB took 0.02 s, as it did over 2 KiB.

## Not here

Contract 1, which is the owner's. File watching. A reader for the archive. An install from an archive.
