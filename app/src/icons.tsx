import {
  AppWindow, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Ban, Check, ChevronDown,
  ChevronLeft, ChevronUp, CircleArrowUp, CircleHelp, Copy, ExternalLink, File, Flag,
  Folder, Hammer, Image, Layers2, MessageSquare, MessageSquarePlus, Minus, Monitor, Moon, PanelLeft, PanelRight, PanelsTopBottom,
  Pencil, Plug, Plus, RefreshCw, Reply, Search, Settings, Square, SquareTerminal, SquareX, Sun, Trash2,
  TriangleAlert, Users, X, type LucideProps,
} from "lucide-react";
import type { Role } from "./roles";

const ROLE_ICON = { lead: Flag, design: AppWindow, build: Hammer, review: Search } satisfies Record<Role, typeof Flag>;

function PanelLeftOpen(props: LucideProps) {
  return <PanelLeft {...props}><path fill="currentColor" stroke="none" d="M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4Z" /></PanelLeft>;
}

function PanelRightOpen(props: LucideProps) {
  return <PanelRight {...props}><path fill="currentColor" stroke="none" d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4Z" /></PanelRight>;
}

const GLYPH = {
  pencil: Pencil,
  up: ArrowUp,
  down: ArrowDown,
  search: Search,
  check: Check,
  stop: Square,
  plus: Plus,
  minus: Minus,
  settings: Settings,
  file: File,
  image: Image,
  x: X,
  squareX: SquareX,
  copy: Copy,
  reply: Reply,
  back: ChevronLeft,
  chevUp: ChevronUp,
  chevDown: ChevronDown,
  panelLeft: PanelLeft,
  panelLeftOpen: PanelLeftOpen,
  panelRight: PanelRight,
  panelRightOpen: PanelRightOpen,
  ban: Ban,
  trash: Trash2,
  refresh: RefreshCw,
  upgrade: CircleArrowUp,
  download: ArrowDownToLine,
  alert: TriangleAlert,
  external: ExternalLink,
  terminal: SquareTerminal,
  folder: Folder,
  chat: MessageSquare,
  split: PanelsTopBottom,
  chatPlus: MessageSquarePlus,
  team: Users,
  plug: Plug,
  cards: Layers2,
  toFront: ArrowUpToLine,
  monitor: Monitor,
  sun: Sun,
  moon: Moon,
  help: CircleHelp,
};

export type GlyphName = keyof typeof GLYPH;

export function RoleIcon({ role, size = 20 }: { role: Role; size?: number }) {
  const Icon = ROLE_ICON[role];
  return <Icon size={size} strokeWidth={2} aria-hidden="true" />;
}

export function Glyph({ name, size = 20, className }: { name: GlyphName; size?: number; className?: string }) {
  const Icon = GLYPH[name];
  return <Icon size={size} strokeWidth={2} className={className} aria-hidden="true" />;
}
