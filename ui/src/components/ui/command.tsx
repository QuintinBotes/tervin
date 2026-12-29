import * as React from "react"
import { SearchIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { Kbd } from "@/components/ui/kbd"
import { t } from "@/lib/strings";

// Not shadcn's Command, and the difference is deliberate. The registry's `command.tsx` is
// a wrapper over `cmdk`, and `cmdk` depends on four `@radix-ui` packages; the brief names
// Base UI. These are the same parts in the same file shape, written on Base UI's Dialog,
// with no filtering of their own: the palette ranks its rows and hands them over, so a
// second matcher here would be a second answer to "which row is first".

/**
 * The dialog a command list is drawn in: 600 wide, a little above centre, never taller
 * than the window. Always open while mounted; the caller mounts it to open it and is told
 * through `onClose` when Escape or a press outside asks for it to go.
 */
function CommandDialog({
  label,
  onClose,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof DialogContent>, "aria-label"> & {
  label: string
  onClose: () => void
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent
        data-slot="command-dialog"
        aria-label={label}
        // Said outright: the rest of the window is inert while this is up, and the app's
        // own Tab containment (`lib/focustrap.ts`) finds the dialog to hold by it.
        aria-modal="true"
        showCloseButton={false}
        className={cn(
          "top-[6vh] flex max-h-[86vh] w-[600px] max-w-[92vw] translate-y-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-[92vw]",
          className
        )}
        {...props}
      >
        {children}
      </DialogContent>
    </Dialog>
  )
}

/** The field at the head: a magnifier, the box, and the key that closes the dialog. */
function CommandInput({
  className,
  ...props
}: React.ComponentProps<"input">) {
  return (
    <div
      data-slot="command-input-wrapper"
      className="flex h-12 flex-none items-center gap-2.5 border-b px-3.5"
    >
      <SearchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <input
        data-slot="command-input"
        className={cn(
          "min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-sm text-foreground outline-hidden placeholder:text-muted-foreground",
          className
        )}
        {...props}
      />
      <Kbd>{t("command.esc")}</Kbd>
    </div>
  )
}

function CommandList({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="command-list"
      className={cn("min-h-0 overflow-auto p-1.5", className)}
      {...props}
    />
  )
}

/** What the list says where its rows would be: nothing matched, or a row is asking. */
function CommandEmpty({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="command-empty"
      className={cn("p-3 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

function CommandGroup({
  heading,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { heading: string }) {
  return (
    <div
      data-slot="command-group"
      role="group"
      aria-label={heading}
      className={cn("flex flex-col", className)}
      {...props}
    >
      <div
        data-slot="command-group-heading"
        aria-hidden
        className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground"
      >
        {heading}
      </div>
      {children}
    </div>
  )
}

/**
 * One row. `option` and not `button` semantics, because the highlight the arrow keys move
 * is `aria-selected`, and that attribute is dropped on a button.
 */
function CommandItem({
  selected,
  className,
  ...props
}: React.ComponentProps<"button"> & { selected: boolean }) {
  return (
    <button
      data-slot="command-item"
      role="option"
      aria-selected={selected}
      className={cn(
        "flex h-8 w-full flex-none items-center gap-2 rounded-md px-2 text-left text-sm text-muted-foreground aria-selected:bg-accent aria-selected:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
}
