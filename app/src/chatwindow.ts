export const WIN_MIN = 80;
export const WIN = 60;
export const STEP = 20;
export const EDGE = 1.5;

export type Win = { from: number; to: number };

export const all = (len: number): Win => ({ from: 0, to: len });
export const tail = (len: number): Win => len <= WIN_MIN ? all(len) : { from: len - WIN, to: len };

export function around(idx: number, len: number): Win {
  if (len <= WIN_MIN) return all(len);
  const from = Math.max(0, Math.min(idx - Math.floor(WIN / 2), len - WIN));
  return { from, to: from + WIN };
}

export function up(w: Win, len: number): Win {
  if (len <= WIN_MIN) return all(len);
  const from = Math.max(0, w.from - STEP);
  return { from, to: Math.min(w.to, from + WIN) };
}

export function down(w: Win, len: number): Win {
  if (len <= WIN_MIN) return all(len);
  const to = Math.min(len, w.to + STEP);
  return { from: Math.max(0, to - WIN), to };
}

/** 이어 붙일 때 화면에 걸친 줄은 다음 구간에도 남긴다. */
export function retainVisible(next: Win, visible: Win): Win {
  return { from: Math.min(next.from, visible.from), to: Math.max(next.to, visible.to) };
}

export function follow(w: Win, oldLen: number, len: number, stick: boolean): Win {
  if (len === oldLen) return w;
  if (stick || len <= WIN_MIN) return tail(len);
  if (oldLen <= WIN_MIN || w.to > len) return around(w.from + Math.floor(WIN / 2), len);
  return w;
}
