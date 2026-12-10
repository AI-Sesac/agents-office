import { AI_NAME, type Ai } from "../roles";

export function Who({ ai, off }: { ai: Ai; off?: boolean }) {
  return (
    <span className={"who" + (off ? " off" : "")}>
      <i className={"dot " + ai} />
      {AI_NAME[ai]}
    </span>
  );
}
