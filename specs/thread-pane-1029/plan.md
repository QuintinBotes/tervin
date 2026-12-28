# An agent's conversation in a split beside a terminal (#1029, second box)

`PaneContent` gets a second kind, `thread`, with a Thread's id. It is not `Pane.threadId`, which names
the agent seen running in a pane's own terminal and stays null here. The pane shows a Thread; the
agent, its approvals and its record are the host's, as they are for the Agents surface.

## What is built

- **Opening.** A palette row for each Thread, and "Open in a split" in the menu of a Thread in the
  Threads column and on the Agents surface. No new chord. It starts nothing and selects nothing.
- **One panel.** `ThreadPanel` takes the Thread it is about (`paneThread`) where the selected one was
  assumed. In a pane its box replies to that Thread and does nothing else: no new Thread, no launch
  pickers, no route to a terminal, no prepared handoff. `ThreadPane` is the frame around it.
- **Approvals** are answered on the card a terminal pane draws, in the pane, and the modal sheet stays
  away as it does for an agent in a terminal. The waiting slot and the Agents surface lead to that pane,
  also where this window has no row for the Thread. A question the runtime asked is the Agents surface's card.
- **Closing** the pane stops nothing. A question that closes a tab says so where one of its panes
  shows a conversation.

## One Thread in two places

| | In one window | In two |
| --- | --- | --- |
| Sending | One lock for each box in `lib/threadsend.ts`, read by the panel and by the composer under the terminal | A box and a draft each. Both sent is two messages, each pressed for |
| Draft | One, in the store. Only the text that was sent is emptied | Never shared. A move carries it, and is refused where the other window has a different one |
| Attached | Each pane has its own, by its Thread, apart from what is staged for the composer. A send takes off only what it sent | Never shared. A pane with something attached does not move |
| `@name` of another Thread | The composer under the terminals sends it there. A pane does not send it, and says why | The same |
| Approval | The host answers a request once; the second press is told it is gone | The same |
| Held prompts | One list | Each window holds and sends its own. A pane whose Thread has one does not move |

## Host (IPC)

`window_files(panes, unsaved)`: an entry of `panes` carries `path` or `thread`, one of the two, where it
carried `path`. An entry with neither or both is refused, and the call with it. `list-panes` prints `kind` `thread`
and the id in `thread`, which is the id `list-threads` prints already. A verb that needs a terminal
says the pane shows an agent's conversation. No read, write or command is allowed that was refused before.

## Everything that took a pane for a terminal

The list is `specs/file-pane-1029/plan.md`'s. Where the answer is the same it is not repeated.

| Place | With a conversation |
| --- | --- |
| Broadcast | Left out and named, apart from files |
| Waiting ring, tab mark, "next pane that waits", waiting slot | It counts while its Thread waits, and the slot leads to it where the agent has no pane of its own |
| ⌘. | On its card it denies, as in a terminal. Else it interrupts this Thread, unless the keyboard is in the composer under the panes, which is about the Thread selected there |
| Session, reopen, ⌘Z, duplicate, layouts in Tervin | The id is kept. An older Tervin opens a shell in the pane's folder |
| Layouts committed to `.tervin/` | Not carried: the pane opens as a terminal |
| A Thread that is not here | The pane stays and says so. Nothing makes a row for it |
| Out of sight | It draws nothing and asks nothing, but a held prompt is still sent |
| Close, replace, quit | Never "running". The host counts agents before a quit, as before |
| Another window | Goes with its draft, and is read again there. A window left empty stays open while a message typed, held or attached in it is not sent |
