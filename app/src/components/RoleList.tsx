import type { ReactNode } from "react";
import { RoleIcon } from "../icons";
import { STATE_NAME, type SeatState } from "../office/layout";
import { ROLES, ROLE_NAME, type Role, type Roles } from "../roles";
import { Who } from "./Who";

/** 역할마다 맡은 AI. detail을 주면 그 아래에 모델과 추론 수준을 한 줄로 보이고, states를 주면 줄 끝에 상태 점을 보인다. 역할, AI, 모델의 왼쪽 끝을 줄마다 맞춘다. AI 이름 앞의 점은 식별색이고, 줄 끝의 점은 상태다. */
export function RoleList({ roles, detail, states, extra }: { roles: Roles; detail?: (role: Role) => string; states?: Record<Role, SeatState> | null; extra?: (role: Role) => ReactNode }) {
  return (
    <ul className={"roles" + (detail ? " detailed" : "")}>
      {ROLES.map((role) => (
        <li key={role} data-role={role} data-state={states?.[role]}>
          <span className="role">
            <RoleIcon role={role} />
            {ROLE_NAME[role]}
          </span>
          <Who ai={roles[role]} />
          {states && <i className={"dot s-" + states[role]} role="img" aria-label={STATE_NAME[states[role]]} title={STATE_NAME[states[role]]} />}
          {detail && <small className="detail">{detail(role)}</small>}
          {extra?.(role)}
        </li>
      ))}
    </ul>
  );
}
