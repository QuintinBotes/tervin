/**
 * The five agent roles' glyphs, on the new system.
 *
 * The path data is the Glow library's (`design/glow/icons.tsx`), moved so that phase 8 can
 * delete that file. What changed is the colour: Glow drew each role in a hue of its own,
 * and the theme has no role hues, so a role is told apart by its glyph and by the name a
 * caller draws beside it, never by colour.
 */

import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

export const ROLE_ICONS = {
  planner: "M9 3h6v4H9zM3 17h6v4H3zM15 17h6v4h-6zM12 7v4M6 17v-3h12v3",
  coder: "M9 7l-4 5 4 5M15 7l4 5-4 5",
  tester: "M9 3h6M10 3v6l-4.6 9.2A1.5 1.5 0 0 0 6.7 21h10.6a1.5 1.5 0 0 0 1.3-2.8L14 9V3",
  reviewer: "M12 3l7 3v6c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6zM9 12l2 2 4-4",
  custom: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
} as const;

/** The five roles the design names. A sixth is a product decision and lands here first. */
export type Role = keyof typeof ROLE_ICONS;

function Glyph({ role, size, stroke }: { role: Role; size: number; stroke: number }) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={ROLE_ICONS[role]} />
    </svg>
  );
}

/** One role's glyph in the ink around it. */
export function RoleIcon({ role, size = 16, className }: { role: Role; size?: number; className?: string }) {
  return (
    <span data-role={role} className={cn("inline-flex flex-none", className)}>
      <Glyph role={role} size={size} stroke={1.6} />
    </span>
  );
}

/** The glyph in a 24px tile, which is what the design draws beside an agent's name. */
export function RoleTile({ role, className, style }: { role: Role; className?: string; style?: CSSProperties }) {
  return (
    <span
      data-role={role}
      style={style}
      className={cn(
        "inline-flex size-6 flex-none items-center justify-center rounded-md bg-muted text-foreground",
        className,
      )}
    >
      <Glyph role={role} size={14} stroke={2} />
    </span>
  );
}
