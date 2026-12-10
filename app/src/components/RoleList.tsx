import type { ReactNode } from "react";
import type { SeatState } from "../office/layout";
import { ROLES, type Role, type Roles } from "../roles";
import { RoleRow } from "./RoleRow";

/** 역할마다 맡은 AI. detail을 주면 그 아래에 모델과 추론 수준을 한 줄로 보이고, states를 주면 줄 끝에 상태 점을 보인다. 역할, AI, 모델의 왼쪽 끝을 줄마다 맞춘다. AI 이름 앞의 점은 식별색이고, 줄 끝의 점은 상태다. */
export function RoleList({ roles, detail, states, extra }: { roles: Roles; detail?: (role: Role) => string; states?: Record<Role, SeatState> | null; extra?: (role: Role) => ReactNode }) {
  return (
    <ul className={"roles" + (detail ? " detailed" : "")}>
      {ROLES.map((role) => (
        <RoleRow key={role} role={role} ai={roles[role]} state={states?.[role]} detail={detail?.(role)}>
          {extra?.(role)}
        </RoleRow>
      ))}
    </ul>
  );
}
