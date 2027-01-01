/**
 * More: the places gone to deliberately, and what there is to know about this build.
 *
 * History, Graph, Usage, Diagnostics and Settings, from the one list: every surface that is
 * not `primary`. Usage was hidden, and not here, until spec 011 built it.
 *
 * **The current place is marked once.** Open, the row carries `aria-current`. Closed, the
 * row cannot, so More itself does and says which place in its name: a mark on nothing is
 * how somebody loses track of where they are.
 *
 * **The foot is the top bar's identity menu, moved.** The keyboard reference, the three
 * links that leave the window, the version and who git would commit as. Phase 6 gives
 * them a section in Settings; until then this is their only home. There is no account
 * row, because there is no account.
 *
 * A stock DropdownMenu, so the arrow keys and Escape are the menu's while it is open and
 * nobody's while it is closed: it listens on its own popup, never on the window.
 */

import { useEffect, useState } from "react";
import { Ellipsis } from "lucide-react";
import { SURFACES } from "@/App";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import * as api from "@/lib/api";
import { isDrawn, useExtras } from "@/lib/extras";
import type { Keymap } from "@/lib/keymap";
import { t } from "@/lib/strings";
import { useWorkspace } from "@/lib/store";
import { useAbout } from "./Identity";
import { NAV_ICONS } from "./nav-icons";

export function MoreMenu({ keymap, rail, rowClass }: { keymap: Keymap; rail: boolean; rowClass: string }) {
  const s = useWorkspace();
  const extras = useExtras((e) => e.now);
  const about = useAbout();
  // Controlled, because where the current-place mark sits depends on it.
  const [open, setOpen] = useState(false);
  const places = SURFACES.filter((surface) => !surface.primary && isDrawn(surface.id, s.surface, extras));
  const here = places.find((surface) => surface.id === s.surface);
  const referenceChord = keymap.keysFor("keybindings.reference");

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <SidebarMenuButton
            className={rowClass}
            // What the sidebar draws as the mark; `aria-current` alone is seen by nobody.
            isActive={here !== undefined && !open}
            // Carried here only while the menu is closed; open, the row carries it.
            aria-current={here && !open ? "true" : undefined}
            aria-label={
              here && !open ? t("nav.more.on", { place: here.label }) : rail ? t("nav.more") : undefined
            }
          />
        }
      >
        <Ellipsis aria-hidden />
        {!rail && <span>{t("nav.more")}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-60">
        {places.map((surface) => {
          const Icon = NAV_ICONS[surface.id];
          // Settings has one default chord, ⌘,, and it is on `settings.open`.
          const chord = keymap.keysFor(surface.id === "settings" ? "settings.open" : `surface.${surface.id}`);
          return (
            <DropdownMenuItem
              key={surface.id}
              data-testid="more-place"
              className="aria-[current=page]:font-medium aria-[current=page]:[&_svg]:text-primary"
              aria-current={surface.id === s.surface ? "page" : undefined}
              onClick={() => s.setSurface(surface.id)}
            >
              <Icon aria-hidden />
              <span className="flex-1">{surface.label}</span>
              {chord && <Kbd>{chord}</Kbd>}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        {/* A new project is a plain terminal, and this is the way back to the rest. */}
        <DropdownMenuItem
          data-testid="more-extras"
          onClick={() => {
            useWorkspace.setState({ settingsPage: "extras" });
            s.setSurface("settings");
          }}
        >
          <span className="flex-1">{t("extras.menu")}</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => s.setReference(true)}>
          <span className="flex-1">{t("menu.keyboard")}</span>
          {referenceChord && <Kbd>{referenceChord}</Kbd>}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => s.setWelcome(true)}>{t("menu.welcome")}</DropdownMenuItem>
        {about.links.map((link) => (
          // Disabled with the reason below, never omitted: a row that is not there says
          // nothing about why, and these three are the only rows that leave the window.
          <DropdownMenuItem key={link.label} disabled={!about.canOpen} onClick={link.open}>
            {link.label}
          </DropdownMenuItem>
        ))}
        {!about.canOpen && (
          <p data-testid="more-no-opener" className="px-1.5 py-1 text-xs text-muted-foreground">
            {t("menu.external.none")}
          </p>
        )}
        <DropdownMenuSeparator />
        <div className="flex flex-col px-1.5 py-1 text-xs text-muted-foreground">
          {about.version && <span data-testid="more-version">{about.version}</span>}
          <NewerLine />
          <span data-testid="more-identity" title={about.root ?? undefined}>
            {about.identity}
          </span>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A newer release the check already found (#928). Read as the menu opens; it asks GitHub nothing. */
function NewerLine() {
  const [latest, setLatest] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    // Only a newer release is drawn here. Every other answer, a failure included, is in Settings.
    void api.newerVersionRead().then(
      ({ answer }) => live && setLatest(answer.kind === "newer" ? answer.latest : null),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return latest && <span data-testid="more-newer">{t("menu.newer", { latest })}</span>;
}
