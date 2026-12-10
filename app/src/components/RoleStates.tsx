import { RoleIcon } from "../icons";
import { STATE_NAME, type SeatState } from "../office/layout";
import { ROLE_NAME, type Role } from "../roles";
import { StateDot } from "./StateDot";

export function RoleStates({ id, className, roles, states }: {
  id: string; className: string; roles: readonly Role[]; states: Record<Role, SeatState>;
}) {
  return (
    <ul className={className} id={id}>
      {roles.map((role) => (
        <li key={role} data-role={role} data-state={states[role]} title={`${ROLE_NAME[role]}: ${STATE_NAME[states[role]]}`}>
          <RoleIcon role={role} />
          <StateDot state={states[role]} />
        </li>
      ))}
    </ul>
  );
}
