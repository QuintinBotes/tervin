# Plan: whole folders from a host (#1026), several agent secrets (#1028)

Protected surface: IPC. One new command (`host_copy_folder`), and the four `secret_address_*` commands change shape.
No schema change, nothing in the rules engine, no hook.

## #1026: a folder from a host

- **The read.** On the press of Show the command, one `ssh` through `tmux_control::host_command`, on a connection of its own
  that asks nothing and forwards nothing. The command is fixed text; the folder's path goes in on standard input, so no
  shell quotes it. It answers with the folder's real path, then the names of folders, of files, and of everything else
  (links, sockets) from a last read of all names held against the first two, NUL-separated, with a marker after each part. At most 60 s, 8 MiB and 20,000 names. A limit, a
  folder there that cannot be read, or a missing last marker is a refusal.
- **The clash check asks the disk.** The names are made as empty files and folders in a hidden folder beside the place they
  will go, each with "only if new", and it is removed again. What that disk calls one name (capitals, composed accents)
  fails there, and so does a name it cannot hold. No table of folding rules is copied into Tervin.
- **The copy fetches the names that were read and no others.** `scp -r` reads the folder again, so a name added between the
  reading and the copy could still become one file with another, and no comparison afterwards would show it: the Mac
  would hold exactly the names that were read. So the line runs `sftp -b <list>`, from the same OpenSSH and over the same
  protocol, with one `get` for each file that was read, to its own path. `sftp -b` stops with an error at the first name
  it cannot fetch. A file added later is not copied, and the sheet says so.
- **The new folder** is made by `/bin/mkdir` in the same line under a name of its own, and `/bin/mv -n` gives it the one asked
  for once all of it is there, so nothing on this Mac is replaced and half a copy does not pass for a whole one.
- **Links and the like** are refused by name, unless the person ticks that they are left out.
- **Names with a line break or a control character, or not UTF-8**, are refused: the list has one name on a line.
- The person sees every name in the sheet, the line waits in a pane, and the Return is theirs.

## #1028: several secrets

- `AgentProfile::secret_addresses`, a list. A file that has the one `secret_address` table of before is read as a list of one.
- `Desk` holds one value for each profile and site. An approval is of the profile with that route alone, so adding
  a second secret does not forget the first; any other change to the profile forgets all of its values.
- Each route of a launch has a listener, a stand-in and a right of its own. A stand-in is worth nothing at another's address.
- One secret for one site in a profile; a second is refused. Two profiles may each have one for the same site: they are
  separate rows under their profile's name. A value already held for another site is refused.
- An answer that holds any value on the desk is withheld, not only the one it was asked with.
- Settings lists them with Forget, Remove, and the last use since Tervin opened: method, outcome, time and Thread. Never a path
  or query. The audit log keeps every use, as before.
- The values stay in memory only.
