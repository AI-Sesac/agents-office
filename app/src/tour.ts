import type { Room } from "./rooms";

export type Rect = { left: number; top: number; right: number; bottom: number };
type Size = { width: number; height: number };
export const TOUR_MARGIN = 12;
const GAP = 14;

export function placeCard(target: Rect | null, card: Size, viewport: Size) {
  const { width, height } = viewport;
  const center = { left: (width - card.width) / 2, top: (height - card.height) / 2 };
  let { left, top } = center;
  if (target) {
    const x = (target.left + target.right) / 2 - card.width / 2;
    const y = (target.top + target.bottom) / 2;
    const above = target.top - GAP - card.height;
    const below = target.bottom + GAP;
    const right = target.right + GAP;
    const west = target.left - GAP - card.width;
    if (y > height * 0.75 && above >= TOUR_MARGIN) {
      left = x;
      top = above;
    } else if (right + card.width <= width - TOUR_MARGIN || west >= TOUR_MARGIN) {
      left = right + card.width <= width - TOUR_MARGIN ? right : west;
      top = y - card.height / 2;
    } else if (below + card.height <= height - TOUR_MARGIN || above >= TOUR_MARGIN) {
      left = x;
      top = below + card.height <= height - TOUR_MARGIN ? below : above;
    }
  }
  return {
    left: Math.max(TOUR_MARGIN, Math.min(left, width - card.width - TOUR_MARGIN)),
    top: Math.max(TOUR_MARGIN, Math.min(top, height - card.height - TOUR_MARGIN)),
  };
}

export function holePolygon({ left, top, right, bottom }: Rect, { width, height }: Size) {
  return `polygon(evenodd, 0 0, ${width}px 0, ${width}px ${height}px, 0 ${height}px, 0 0, ${left}px ${top}px, ${right}px ${top}px, ${right}px ${bottom}px, ${left}px ${bottom}px, ${left}px ${top}px)`;
}

const TOUR_KEY = "office.tour";
type TourRecord = "done" | "skipped" | "old";

export function readTour(storage = localStorage) {
  return storage.getItem(TOUR_KEY);
}

export function writeTour(value: TourRecord) {
  try {
    localStorage.setItem(TOUR_KEY, value);
  } catch {
    // 저장소를 쓰지 못해도 가이드는 볼 수 있다.
  }
}

export function shouldSeed(rooms: readonly Pick<Room, "kind">[], saved: string | null, auto: boolean, keys: string[]): boolean | "old" {
  if (!auto || saved !== null) return false;
  if (rooms.length === 1 && rooms[0].kind === "sample") return true;
  if (rooms.length || keys.some((key) => key !== TOUR_KEY && key.startsWith("office."))) return "old";
  return true;
}
