/**
 * Send back a Task whose checks stopped: the note the agent is sent, for a person to read
 * and change before it goes.
 */

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { BoardView } from "./useBoard";

export function SendBack({ asked }: { asked: NonNullable<BoardView["pendingSendBack"]> }) {
  const id = useId();
  const [note, setNote] = useState(asked.note);
  const [sending, setSending] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !sending) asked.cancel();
      }}
    >
      <DialogContent
        aria-modal="true"
        showCloseButton={false}
        className="max-h-[85vh] w-[560px] max-w-[92vw] overflow-y-auto sm:max-w-[92vw]"
      >
        <DialogHeader>
          <DialogTitle>{`Send ${asked.key} back`}</DialogTitle>
          <DialogDescription>
            Its agent is sent this note. Where the agent has gone, the Task waits for another, which
            is sent it at launch.
          </DialogDescription>
        </DialogHeader>
        <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
          Note
        </label>
        <textarea
          id={id}
          className="w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          rows={12}
          disabled={sending}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <DialogFooter>
          <Button variant="ghost" disabled={sending} onClick={asked.cancel}>
            Cancel
          </Button>
          <Button
            disabled={sending || note.trim() === ""}
            onClick={() => {
              setSending(true);
              void asked.send(note).finally(() => setSending(false));
            }}
            data-testid="board-send-back-confirm"
          >
            Send back
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
