/**
 * 대화 화면의 칸: [방 목록][대화, 터미널][카드][방, 역할].
 * 카드는 언제나 카드 칸에 둔다. 카드가 있을 때만 생기고, 역할 아래에 쌓지 않는다.
 * 방과 역할 칸은 오른쪽 끝에 그대로 있고, 사용자가 접을 때만 좁아진다.
 * 하나의 예외: 카드 칸을 두면 대화 칸이 너무 좁아지는 창에서는, 카드가 있는 동안 방과 역할 칸을 접은 모습으로 보인다.
 */
export const SIDE = 300;
export const CARDS = 340;
export const INFO = 340;
export const INFO_FOLDED = 64;
/** 카드 칸과 펼친 방과 역할 칸을 함께 두려면 대화 칸에 남아야 하는 너비. 기본 크기의 창(1440)에서는 남는다(460). */
export const CHAT_MIN = 420;

export function panes(width: number, folded: boolean, hasCards: boolean): { cardCol: boolean; folded: boolean; forced: boolean; columns: string } {
  // 자리가 모자라 접은 모습으로 보이는 것. 사용자가 접은 것과 구분한다(카드가 사라지면 다시 펴진다).
  const forced = hasCards && !folded && width - SIDE - INFO - CARDS < CHAT_MIN;
  const shut = folded || forced;
  const info = shut ? INFO_FOLDED : INFO;
  return { cardCol: hasCards, folded: shut, forced, columns: [`${SIDE}px`, "minmax(0, 1fr)", ...(hasCards ? [`${CARDS}px`] : []), `${info}px`].join(" ") };
}
