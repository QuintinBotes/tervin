/**
 * The glyph beside each place in the sidebar, the More menu and the palette.
 *
 * Typed on `Surface`, and that is what binds this table to the one list: a surface added
 * to the union with no glyph here fails to compile. It replaces `RAIL_ICONS` in
 * `design/glow/icons.tsx`, which held the same promise for the old rail.
 */

import {
  Bot,
  ChartColumn,
  Diff,
  History,
  Kanban,
  Network,
  Settings,
  SquareTerminal,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";
import type { Surface } from "@/lib/store";

export const NAV_ICONS: Record<Surface, LucideIcon> = {
  terminal: SquareTerminal,
  board: Kanban,
  agents: Bot,
  review: Diff,
  history: History,
  graph: Network,
  usage: ChartColumn,
  diagnostics: Stethoscope,
  settings: Settings,
};
