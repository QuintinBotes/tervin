# The Extensions page (#953)

Slice 2 of `specs/058-extensions/spec.md`. The page grew with slices 1, 3, 4, 6, 7 and 11. This finishes it: one order,
the states that were missing, and the two facts the host did not give.

## The page

Under Settings, Advanced, Extensions, in this order, each under a heading:

1. **Installed**: every extension in use or switched off by the person, with a switch, what it adds and where it is from.
2. **Tervin does not use these**: a changed copy, one a catalogue revoked, one that cannot be read, a folder Tervin did
   not install. Drawn only where there is one.
3. **Add an extension**: a folder, a Git address, and then the catalogues.

An extension's sheet takes the page's place while it is open; a catalogue's takes that of the address field. The keyboard goes to its heading, and back to the control that
opened it when it closes, or to the first heading where that is gone.

## The two facts, and the IPC that carries them

No command is added.

- `extension_turn_on` becomes `extension_switch { id, on, revoked }`. With `on` it is what it was, and it also ends the
  person's own off. Without it the extension is switched off.
- A file on the sheet carries its own SHA-256, and the sheet says whether the copy it replaces is switched off. The digest over all of them stays what consent is to.

**Off** is a record of its own, `extension.off:<id>`, and `settings_set` refuses the prefix.

- It is by id and not by digest, because it is about the extension and not about its files: an update, going back
  and installing again leave it off, and the sheet says so. Remove forgets it.
- It is read where a revocation is: in the one function every reader of a copy goes through, and in the one a start and
  a running program are checked by. A record that cannot be read is off.
- Switching either way records the consent anew, to the digest that was agreed to and no other, and
  only over the record it read (`kv_swap`). So a start pressed or
  approved before it ends, in any open Tervin, and a sheet drawn before it is refused. It is never an answer to files
  the person has not seen: a changed copy stays changed.
- A copy that is only switched off is still the one agreed to: an update is compared with it, and it is kept to go back to.
- A call of a program that is still there is refused while it is off, whichever Tervin switched it.
- Off stops the program before the command answers. On starts nothing.
- A catalogue's revocation stands on its own. Off and on by the person does not turn a revoked extension on: that
  needs the revocations its row showed, as before.
