import type { Role } from "./roles";

// 그림은 design/screens.py의 것과 같다.
const ROLE_PATH: Record<Role, string> = {
  lead: "M6 21 L6 4 L18 4 L15 8 L18 12 L6 12",
  design: "M4 4 H20 V20 H4 Z M4 10 H20 M10 10 V20",
  build: "M14 4 L20 10 L17 13 L11 7 Z M12.5 9.5 L4 18 L6 20 L14.5 11.5",
  review: "M10.5 4 A6.5 6.5 0 1 0 10.5 17 A6.5 6.5 0 1 0 10.5 4 Z M15.5 15.5 L20 20",
};
const GLYPH = {
  pencil: "M4 20 L4 16 L15 5 L19 9 L8 20 Z M13 7 L17 11",
  up: "M12 19 V5 M6 11 L12 5 L18 11",
  down: "M12 5 V19 M6 13 L12 19 L18 13",
  search: "M10.5 4 A6.5 6.5 0 1 0 10.5 17 A6.5 6.5 0 1 0 10.5 4 Z M15.5 15.5 L20 20",
  check: "M5 12.5 L10 17.5 L19 7.5",
  stop: "M7 7 H17 V17 H7 Z",
  plus: "M12 5 V19 M5 12 H19",
  file: "M7 3 H14 L18 7 V21 H7 Z M14 3 V7 H18",
  image: "M4 5 H20 V19 H4 Z M4 16 L9 11 L13 15 L16 12 L20 16",
  x: "M6 6 L18 18 M18 6 L6 18",
  copy: "M9 9 H20 V20 H9 Z M5 15 V4 H16",
  reply: "M10 6 L4 12 L10 18 M4 12 H14 A6 6 0 0 1 20 18 V19",
  back: "M15 5 L8 12 L15 19",
  chevUp: "M5 15 L12 8 L19 15",
  chevDown: "M5 9 L12 16 L19 9",
  bars: "M5 7 H19 M5 12 H19 M5 17 H19",
  trash: "M5 7 H19 M10 7 V4 H14 V7 M7 7 L8 20 H16 L17 7 M10 11 V16 M14 11 V16",
  refresh: "M20 12 A8 8 0 1 1 17.6 6.3 M20 4 V9 H15",
  upgrade: "M12 3 A9 9 0 1 0 12 21 A9 9 0 1 0 12 3 Z M12 16.5 V8 M8 11.5 L12 7.5 L16 11.5",
  download: "M12 4 V15 M7 10 L12 15 L17 10 M5 19.5 H19",
  alert: "M12 3.5 L21.5 20 H2.5 Z M12 9.5 V14 M12 16.6 V17.4",
  external: "M14 4 H20 V10 M20 4 L11 13 M18 14 V20 H4 V6 H10",
  terminal: "M4 5 H20 V19 H4 Z M7.5 9.5 L10.5 12 L7.5 14.5 M12.5 15 H16.5",
  // 테마 단추: 밝은 구성이면 해, 어두운 구성이면 달.
  sun: "M12 8 A4 4 0 1 0 12 16 A4 4 0 1 0 12 8 Z M12 2 V4 M12 20 V22 M2 12 H4 M20 12 H22 M4.9 4.9 L6.3 6.3 M17.7 17.7 L19.1 19.1 M4.9 19.1 L6.3 17.7 M17.7 6.3 L19.1 4.9",
  moon: "M20 14.5 A8 8 0 1 1 9.5 4 A6.5 6.5 0 0 0 20 14.5 Z",
  help: "M12 3 A9 9 0 1 0 12 21 A9 9 0 1 0 12 3 Z M9.3 9.4 A2.8 2.8 0 1 1 13.4 11.9 C12.5 12.4 12 13 12 14 M12 16.6 V17.4",
};

export type GlyphName = keyof typeof GLYPH;

function Svg({ d, size = 20, width = 2, className }: { d: string; size?: number; width?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true">
      <path d={d} stroke="currentColor" strokeWidth={width} fill="none" />
    </svg>
  );
}

export const RoleIcon = ({ role, size }: { role: Role; size?: number }) => <Svg d={ROLE_PATH[role]} size={size} />;
export const Glyph = ({ name, ...props }: { name: GlyphName; size?: number; width?: number; className?: string }) => <Svg d={GLYPH[name]} {...props} />;
