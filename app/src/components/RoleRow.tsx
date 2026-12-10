import type { ReactNode } from "react";
import { RoleIcon } from "../icons";
import type { SeatState } from "../office/layout";
import { ROLE_NAME, type Ai, type Role } from "../roles";
import { StateDot } from "./StateDot";
import { Who } from "./Who";

export function RoleRow({ role, ai, state, detail, children }: { role: Role; ai: Ai; state?: SeatState; detail?: string; children?: ReactNode }) {
  return (
    <li data-role={role} data-state={state}>
      <span className="role">
        <RoleIcon role={role} />
        {ROLE_NAME[role]}
      </span>
      <Who ai={ai} />
      {state && <StateDot state={state} titled />}
      {detail !== undefined && <small className="detail">{detail}</small>}
      {children}
    </li>
  );
}
