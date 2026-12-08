/** 대화 화면의 칸 너비(CSS px). styles.css의 격자와 같은 값이다. */
export const SIDE = 300;
export const CHAT_MIN = 420;
export const CARD_COL = 340;
export const INFO = 340;
export const RAIL = 59;

export type CardPlace = "none" | "col" | "info" | "rail";

export const colMin = (railed: boolean) => SIDE + CHAT_MIN + CARD_COL + (railed ? RAIL : INFO);

export function cardPlace(width: number, railed: boolean, hasCards: boolean): CardPlace {
  if (!hasCards) return "none";
  if (width >= colMin(railed)) return "col";
  return railed ? "rail" : "info";
}
