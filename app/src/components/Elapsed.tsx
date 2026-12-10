import { useEffect, useState } from "react";
import { span } from "../chatview";

/** 답하는 동안 흐르는 시간. 1초마다 다시 그린다. */
export function Elapsed({ since, id }: { since: number; id?: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="took" id={id}>{span((Date.now() - since) / 1000)}</span>;
}
