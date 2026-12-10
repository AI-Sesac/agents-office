/** 대화 화면의 칸 너비(CSS px). styles.css의 격자와 같은 값이다. */
export const SIDE = 300;
export const INFO = 340;
export const RAIL = 59;
/** 방 머리의 아이콘, 두 줄, 더 좁은 배치 기준. */
export const HEAD = { icons: 700, wrap: 620, tight: 400 } as const;

/** 왼쪽 칸을 편 때의 대화 칸 너비로 방 머리를 정한다. */
export const minChatWidth = (width: number, infoRailed: boolean) => width - SIDE - (infoRailed ? RAIL : INFO);

/** 배율이 바뀌어 resize가 오지 않아도 방 머리의 경계를 듣는다. */
export const widthQueries = () => [INFO, RAIL].flatMap((info) => Object.values(HEAD).map((limit) => SIDE + limit + info + 1));

export function savedFold(key: string, initial: boolean, storage?: Pick<Storage, "getItem">): boolean {
  try {
    const value = (storage ?? localStorage).getItem(key);
    return value === null ? initial : value === "1";
  } catch {
    return initial;
  }
}

/** 같은 방에서 답을 기다리는 카드가 늘었는가. */
export const cardArrived = (was: { room: string | null; n: number }, now: { room: string | null; n: number }) =>
  was.room === now.room && now.n > was.n;
