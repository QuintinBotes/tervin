# Plan: what an agent's ACP file and terminal requests can do (#464, #214, #463, #465, #466, #448)

Branch `fix-acp-files`, cut from `origin/v3-p4-models` at `1aac12b0`. All of it is in
`crates/agent-runtime/src/acp`. Two parts, reviewed and shipped separately, at most three Codex
rounds each. The arbiter, the rules, the audit and the ledger are not touched.

**Bound for both parts.** Nothing lets an agent read or write what it could not before, but for the
two things #465 asks for: a range of a file over 4 MiB, and a terminal in a directory whose name looks
like a credential file's.

## Part 1: a file request acts on the file that was checked (#464, #214, #463)

**Today.** A handler resolves the path to one with no links, checks it, and later opens it again by
name. A link, a hard link or a FIFO put there in between is followed, written through or waited on.

**Two designs were refused before** (the comments on #214): walking down held descriptors, and
writing beside the file and renaming. Each brought something the code did not have: a held
directory that is moved out takes the write with it, and a rename can replace a file a write could
not open.

**Change (#464, #214).** Still by path and still in place, with no descriptor held across a check:

- A resolved path has no link in it, so it is opened with `O_NOFOLLOW_ANY`, which makes macOS refuse
  a link in any part of the path, above the project's root included. Nothing is walked. Elsewhere
  `O_NOFOLLOW` covers the last part only; macOS is the one platform claimed.
- What was opened is then checked again through its descriptor, before it is emptied: a regular
  file, one name, under the read limit, and for a write the same file with the same size and
  modification time as when the request came. `O_NONBLOCK` keeps a FIFO from being waited on.
- A file that was not there is made with `O_EXCL`. A missing directory is made with `mkdirat` inside
  the directory above it, opened the same way and for search only.
- The checks before the open stay, because opening a FIFO lets its other end go on.

**What is left, as before.** The file or its directory moved out of the project, or a second name
given to the file, between the last check and the write: no call on macOS ties a write to a place. A
directory moved out between its open and the `mkdirat` gets one empty directory.

**Change (#463).**

1. Two approved writes: from the check to the last byte one file, by device and inode, has one
   writer in the process, whichever session asked. A second one meanwhile is refused and the person
   is told, as for any write that came after a change. One asked for over what the first replaced is
   refused by #446. A file that was not there is made once, by `O_EXCL`.
2. An edit inside one timestamp tick: the SHA-256 of what was there is taken when the request comes
   and again after the approval, before the lock a stop waits for. It is read as `fs/read_text_file`
   reads, so only what the agent could have read, text of up to 4 MiB. Otherwise, and between the
   second reading and the write, the size and time still decide.
3. **Not done: a full disk.** Nothing simple holds. Free space can be asked for first, but a volume's
   free count leaves out what macOS would purge, and what emptying the file gives back depends on
   snapshots, so a write that works today would be refused. Writing the old text back afterwards can
   fail for the same want of space. Writing beside and renaming was refused above.

## Part 2: the rest (#465, #466, #448)

- **#465.1.** A read of up to 4 MiB of lines, from a file of up to 256 MiB, which finding them may
  read through. A read with no range still refuses a file over 4 MiB, and one that grows past that.
- **#465.2.** `line` or `limit` that is not a whole number is invalid parameters; `null` is none.
- **#465.3.** A file request naming a session that is not this one is refused. One naming none is
  answered as before.
- **#465.4.** The credential names are for files. `terminal/create` no longer applies them to its
  `cwd`; confinement and Tervin Rules still do.
- **#465.5.** A line is read into at most 32 MiB; the rest of it is thrown away as it comes.
- **#465.6.** When a line too long to read is an answer, the request it answers fails. Its
  top-level names are read from the part that was kept, and an answer whose id is not in that part
  fails every request waiting, because it was one of theirs.
- **#465.7.** When it is a request whose id is a number and in the part that was kept, the agent is
  told, off the reader task. `1e0` is read as
  the whole number it is.
- **#466.** Stopping first lets go of a reply that is backed up and closes stdin, so the agent sees its
  end at once and is killed after the grace it always had. An answer sent under the lock a stop waits
  for is let go of with the rest. The refusal of another protocol version stops the same way.
- **#448.** A string id is answered as it was sent, once the version is agreed and if it is at most 256
  bytes. The two findings that took it out last time both needed an id of about 1 MiB sent before that.
