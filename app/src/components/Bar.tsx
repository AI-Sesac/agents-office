import type { Ai } from "../roles";
import { level } from "../usage";

export function Bar({ ai, used }: { ai: Ai; used: number }) {
  return <span className="track"><span className={"fill " + ai} data-level={level(used) || undefined} style={{ width: `${Math.min(100, Math.max(0, used))}%` }} /></span>;
}
