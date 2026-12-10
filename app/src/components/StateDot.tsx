import { STATE_NAME, type SeatState } from "../office/layout";

export function StateDot({ state, titled }: { state: SeatState; titled?: boolean }) {
  const label = STATE_NAME[state];
  return <i className={"dot s-" + state} role="img" aria-label={label} title={titled ? label : undefined} />;
}
