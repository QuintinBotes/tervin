/**
 * The question before a covered key, token or password is copied (#981).
 *
 * It does not show the value: the person covered it so that it would not be on the screen.
 */

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { copyText } from "@/lib/cover";
import { useWorkspace } from "@/lib/store";
import { t } from "@/lib/strings";
import { OncePagesAway } from "../../components/PagePane";

/** A selection inside one shown value holds no element of it. */
const within = (selection: Selection) => {
  const at = selection.getRangeAt(0).commonAncestorContainer;
  return (at instanceof Element ? at : at.parentElement)?.closest('[data-cover="shown"]') != null;
};

export function CopyCovered() {
  const answer = useWorkspace((s) => s.pendingCopy);
  useEffect(() => {
    // The browser's own copy of page text. A covered value is dots there and copies as dots; one a
    // press has shown is text, and is asked about here. The panes answer their own copies first.
    const onCopy = (event: ClipboardEvent) => {
      const selection = window.getSelection();
      if (event.defaultPrevented || !selection || selection.isCollapsed) return;
      if (!selection.getRangeAt(0).cloneContents().querySelector('[data-cover="shown"]') && !within(selection)) return;
      event.preventDefault();
      void copyText(selection.toString(), true).then((wrote) => {
        if (wrote === false) useWorkspace.getState().pushNotice(t("pane.copy.refused"));
      });
    };
    document.addEventListener("copy", onCopy);
    return () => document.removeEventListener("copy", onCopy);
  }, []);
  if (!answer) return null;
  return (
    <OncePagesAway>
      <Dialog open onOpenChange={(open) => !open && answer(false)}>
        <DialogContent data-testid="copy-covered" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t("cover.copy.title")}</DialogTitle>
            <DialogDescription>{t("cover.copy.body")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            {/* First, so that Return on a dialog nobody read copies nothing. */}
            <Button variant="outline" onClick={() => answer(false)}>
              {t("cover.copy.no")}
            </Button>
            <Button onClick={() => answer(true)}>{t("cover.copy.yes")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </OncePagesAway>
  );
}
