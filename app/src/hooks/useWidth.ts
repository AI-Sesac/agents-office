import { useEffect, useState } from "react";
import { widthQueries } from "../columns";

export function useWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const read = () => setWidth(window.innerWidth);
    // 웹뷰 배율 변경은 resize가 오지 않을 수 있어 기준 너비의 미디어 질의도 듣는다.
    const queries = widthQueries().map((n) => window.matchMedia(`(min-width: ${n}px)`));
    const viewport = new ResizeObserver(read);
    viewport.observe(document.documentElement);
    window.addEventListener("resize", read);
    queries.forEach((q) => q.addEventListener("change", read));
    return () => {
      viewport.disconnect();
      window.removeEventListener("resize", read);
      queries.forEach((q) => q.removeEventListener("change", read));
    };
  }, []);
  return width;
}
