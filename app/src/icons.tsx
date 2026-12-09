import {
  AppWindow, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Check, ChevronDown,
  ChevronLeft, ChevronUp, CircleArrowUp, CircleHelp, Copy, ExternalLink, File, Flag,
  Folder, Hammer, Image, Layers2, Menu, MessageSquare, MessageSquarePlus, Minus, Monitor, Moon, PanelsTopBottom,
  Pencil, Plug, Plus, RefreshCw, Reply, Search, Settings, Square, SquareTerminal, Sun, Trash2,
  TriangleAlert, Users, X,
} from "lucide-react";
import type { Role } from "./roles";

const ROLE_ICON = { lead: Flag, design: AppWindow, build: Hammer, review: Search } satisfies Record<Role, typeof Flag>;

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
  copy: Copy,
  reply: Reply,
  back: ChevronLeft,
  chevUp: ChevronUp,
  chevDown: ChevronDown,
  bars: Menu,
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
