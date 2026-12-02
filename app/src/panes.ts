/**
 * 대화 화면의 칸: [방 목록][대화, 터미널][카드][방, 역할].
 * 카드 칸은 카드가 있고 자리가 날 때만 생긴다. 방과 역할 칸은 오른쪽 끝에 그대로 있고, 사용자가 접을 때만 좁아진다.
 */
export const SIDE = 300;
export const CARDS = 340;
export const INFO = 340;
export const INFO_FOLDED = 64;
/** 카드 칸을 따로 두려면 대화 칸에 남아야 하는 너비. */
export const CHAT_MIN = 480;

export function panes(width: number, folded: boolean, hasCards: boolean): { cardCol: boolean; columns: string } {
  const info = folded ? INFO_FOLDED : INFO;
  // 접은 칸에는 카드를 둘 자리가 없다. 접었으면 좁은 창에서도 카드 칸을 만든다.
  const cardCol = hasCards && (folded || width - SIDE - info - CARDS >= CHAT_MIN);
  return { cardCol, columns: [`${SIDE}px`, "minmax(0, 1fr)", ...(cardCol ? [`${CARDS}px`] : []), `${info}px`].join(" ") };
}
