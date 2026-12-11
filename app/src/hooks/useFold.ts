import { useState } from "react";
import { savedFold } from "../columns";

/** 접힘 상태 하나. 누를 때만 바뀌고, 이 기기에 남는다. */
export function useFold(key: string, initial = false): [boolean, () => void, (f: boolean) => void] {
  const [folded, setFolded] = useState(() => savedFold(key, initial));
  const set = (f: boolean) => { try { localStorage.setItem(key, f ? "1" : "0"); } catch { /* 남기지 못해도 이번 실행에서는 바뀐다. */ } setFolded(f); };
  const toggle = () => set(!folded);
  return [folded, toggle, set];
}
