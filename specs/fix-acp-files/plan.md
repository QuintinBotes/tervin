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

**Change (#464, #214), revision 4.** Still by path and still in place, with no descriptor held
across a check:

- A resolved path has no link in it, so it is opened with `O_NOFOLLOW_ANY`, which makes macOS refuse
  a link in any part of the path, above the project's root included. Nothing is walked. Elsewhere
  `O_NOFOLLOW` covers the last part only; macOS is the one platform claimed.
- What was opened is then checked again through its descriptor, before it is emptied: a regular
  file, one name, under the read limit, and for a write the same file with the same size and
  modification time as when the request came.
- A file that was not there is made with `O_EXCL`. Making its directories follows links, so where
  the path leads is asked again first.
- The checks before the open stay, because opening a FIFO lets its other end go on.

**Taken out: a FIFO put there after the look.** Not waiting for it (`O_NONBLOCK`) also means not
waiting for a program that holds a lease on the file, and waiting for that by hand is not the same
wait. It drew a finding in each of the three rounds. It is waited on, as before.

**What is left, as before.** Whatever happens between the last check and the write: a second name
given to the file, or an edit, over less time; the file or its directory moved out of the project
once it is open, over a few calls more. No call on macOS ties a write to a place or to a revision.
A directory swapped for a link between the last look and the making of one gets an empty directory.
Of a file that was not there, the empty one the first writer makes can be asked about and written by
a second before the first has its turn.

**Change (#463).**

1. Two approved writes: one open file, by device and inode, has one writer in the process, whichever
   session asked, and is checked again once it has. A second one meanwhile is refused and the person
   is told, as for any write that came after a change. One asked for over what the first replaced is
   refused by #446.
2. **Taken out: an edit inside one timestamp tick.** Rounds 1 and 2 reviewed a digest of the file.
   It has to read the file before anybody is asked, which a write did not, so a denied write reads
   and a server that answers for a file but not with its text holds up the question. Nothing else
   tells such an edit. On APFS, whose clock counts nanoseconds, it takes a time put back by hand.
3. **Not done: a full disk.** Nothing simple holds. Free space can be asked for first, but a volume's
   free count leaves out what macOS would purge, and what emptying the file gives back depends on
   snapshots, so a write that works today would be refused. Writing the old text back afterwards can
   fail for the same want of space. Writing beside and renaming was refused above.

## Part 2: the rest (#465, #466, #448), revision 3

- **#465.1.** A read of up to 4 MiB of lines, from a file of up to 256 MiB, which finding them may
  read through. A file of up to 4 MiB is read whole as before, whichever lines are asked for, and
  all of it has to be text. A read with no range still refuses a file over 4 MiB, and one that has
  grown past a limit by the time the read gets there is refused.
- **#465.2.** `line` or `limit` that is not a whole number is invalid parameters; `null` is none.
- **#465.3.** A file request naming a session that is not this one is refused. One naming none, or
  sent before the agent has answered `session/new`, is answered as before.
- **#465.4.** The credential names are for files. `terminal/create` no longer applies them to its
  `cwd`; confinement and Tervin Rules still do, and a `cwd` that leads elsewhere by the time the
  command would start is refused.
- **#465.5.** A line is read into at most 32 MiB and the byte that shows it is longer; the rest of it is thrown away as it comes.
- **#465.6.** When a line too long to read is an answer, the request it answers fails, where its id
  is a number and in the part that was kept and it carries a `result`. `jsonrpc`, `id`, `result` is the order every agent seen
  writes. One with its id after the long part is dropped, as before.
- **#465.7.** When it is a request, by the same rule, the agent is told, off the reader task, once the version is agreed. A
  request whose id is spelled `1e0` is answered under it; an answer to Tervin is not looked for there.
- **#466.** Stopping first lets go of whatever is being written, so the agent sees its stdin end at
  once and is killed after the grace it always had. An answer sent under the lock a stop waits for is
  let go of with the rest. The refusal of another protocol version stops the same way. What a command
  left running behind itself is not looked for, as before.
- **#448.** A text id is answered as it was sent, once the version is agreed and if it is at most 256
  bytes; otherwise it is the number it spells or no id, as before. An update's is no id. The two findings that
  took this out last time both needed an id of about 1 MiB sent before that. An answer waits in
  memory until the agent reads it, as one under a number does.
