/**
 * The Glow component library, as one import.
 *
 * A surface imports from here rather than from a dozen relative paths, which is what keeps
 * the directory's layout an implementation detail: the twelve primitives can be split,
 * merged or renamed without touching a call site. `glow/reachable.test.ts` requires every
 * module in this directory to be re-exported here, so a primitive cannot exist and be
 * unreachable from the one door.
 *
 * Types are exported beside the components deliberately. A surface holding a
 * `PillState` in its own state needs the union, and re-deriving it as a string literal is
 * how the eleventh state arrives in one place and not the other.
 */

export { Panel, type PanelProps } from "./Panel";
export { Card, type CardProps, type CardState } from "./Card";
export { Pill, type PillProps, type PillState, type PillRegister } from "./Pill";
export { Chip, type ChipProps, type ChipKind } from "./Chip";
export { Button, type ButtonProps, type ButtonSize, type ButtonVariant } from "./Button";
export {
  Segmented,
  type SegmentedProps,
  type SegmentedOption,
  type SegmentedSize,
} from "./Segmented";
export { Toggle, type ToggleProps } from "./Toggle";
export { Field, type FieldProps, type FieldKind, type FieldState } from "./Field";
export { Kebab, type KebabProps, type KebabItem } from "./Kebab";
export { Empty, type EmptyProps, type EmptyRoute } from "./Empty";
export { Bar, type BarProps } from "./Bar";
export { Sparkline, type SparklineProps } from "./Sparkline";
export { area, path } from "./sparkline-path";
export {
  Select,
  type SelectProps,
  type SelectGroup,
  type SelectRow,
  type SelectSize,
} from "./Select";
export { Modal, type ModalProps } from "./Modal";
export { Toast, type ToastProps } from "./Toast";
export { Table, Row, Cell, type TableProps, type RowProps, type CellProps } from "./Table";
export { Tabs, type TabsProps, type TabItem } from "./Tabs";
export { Rail, type RailProps, type RailItem } from "./Rail";
export { TopBar, type TopBarProps } from "./TopBar";
export { StatChip, type StatChipProps, type StatTone, type LiveTone } from "./StatChip";
export { Graph, SVG_NODE_CEILING, type GraphProps } from "./Graph";
export {
  layoutGraph,
  type GraphView,
  type GraphNodeState,
  type GraphNodeInput,
  type GraphEdgeInput,
  type GraphClusterInput,
  type GraphInput,
  type LaidGraph,
  type LaidNode,
  type LaidEdge,
  type LaidCluster,
} from "./graph-layout";
export {
  Timeline,
  type TimelineProps,
  type TimelineEvent,
  type TimelineEventKind,
  type TimelineSpeed,
} from "./Timeline";
export { Chart, type ChartProps, type ChartBar, type ChartTone } from "./Chart";
export {
  DiffView,
  type DiffViewProps,
  type DiffHunk,
  type DiffLine,
  type HunkKind,
  type Attribution,
} from "./DiffView";
export { MODAL_EXIT_MS, TOAST_EXIT_MS } from "./exit-timing";
export {
  IconAgents,
  IconBell,
  IconBoard,
  IconBranch,
  IconChevron,
  IconClose,
  IconInsights,
  IconKebab,
  IconLedger,
  IconOverview,
  IconPause,
  IconPlay,
  IconPlus,
  IconReview,
  IconRuns,
  IconSearch,
  IconSettings,
  IconSpecs,
  IconTerminal,
  IconWarning,
  RAIL_ICONS,
  ROLE_ICONS,
  RoleIcon,
  RoleTile,
  type IconProps,
  type RailIconName,
  type Role,
} from "./icons";
