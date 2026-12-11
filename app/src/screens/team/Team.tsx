import { useT } from "../../hooks/useT";
import { useState } from "react";
import { levelOf, modelName, resolveModel, shownModel, type Catalog } from "../../models";
import { Glyph, RoleIcon } from "../../icons";
import { AIS, AI_NAME, LEVELS, LEVEL_NAME, ROLES, ROLE_NAME, otherReviewer, recommendLevels, recommendRoles, turnOff, type Ai, type Level, type Role, type Models, type Team } from "../../roles";
import { type Room } from "../../rooms";
import { usable, type Statuses } from "../../status";
import { Veil } from "../../components/Veil";
import { Who } from "../../components/Who";

/** 역할 화면: 역할을 행, AI를 열로 둔 표. 행마다 AI 하나, 추론 수준, 모델을 고른다. 열 머리의 체크로 AI를 켜고 끈다. */
/** 팀 구성(켠 AI, 역할마다의 AI, 추론 수준, 모델)을 고치는 상태. 역할 창과 새 방 창이 함께 쓴다. */
export function useTeam(initial: Team, catalog: Catalog): [Team, (next: Team) => void, (next: Team) => void] {
  const [team, setRawTeam] = useState<Team>(initial);
  const setTeam = (next: Team) => {
    // 고른 모델은 그 AI의 것이다. 역할을 맡은 AI가 바뀌면 그 역할의 모델은 추천으로 돌아간다.
    const models: Models = { ...next.models };
    for (const role of ROLES) if (next.roles[role] !== team.roles[role]) models[role] = null;
    // 제미나이는 모델마다 추론 수준이 정해져 있다. 추론 수준이 모델을 따라간다.
    const levels = { ...next.levels };
    for (const role of ROLES) {
      const level = next.roles[role] === "gemini" ? levelOf(resolveModel("gemini", levels[role], models[role], catalog)) : null;
      if (level) levels[role] = level;
    }
    setRawTeam({ ...next, models, levels });
  };
  return [team, setTeam, setRawTeam];
}

/**
 * 역할 표: 줄은 역할, 칸은 AI. 줄마다 맡을 AI 하나와 추론 수준, 모델을 고른다.
 * can을 주면 칸 머리의 체크로 AI를 켜고 끈다(역할 창). 주지 않으면 켠 AI 가운데서만 고른다(새 방 창, AI는 위에서 고른다).
 */
export function TeamTable({ id, team, setTeam, catalog, can }: { id: string; team: Team; setTeam: (next: Team) => void; catalog: Catalog; can?: Ai[] }) {
  const t = useT();
  const models = team.models ?? {};
  const { ais: on, roles, levels } = team;
  const suggest = otherReviewer(roles, on);
  function toggle(ai: Ai) {
    if (on.includes(ai)) {
      const next = turnOff(roles, on, ai);
      setTeam({ ...team, ais: next.on, roles: next.roles });
    }
    else setTeam({ ...team, ais: AIS.filter((a) => a === ai || on.includes(a)) });
  }
  return (
    <>
        <table className="team" id={id}>
          <thead>
            <tr>
              <td />
              {AIS.map((ai) => {
                const checked = on.includes(ai);
                return (
                  <th key={ai} scope="col">
                    {can ? (
                      <label className="pick">
                        <input type="checkbox" data-ai={ai} checked={checked} disabled={checked ? on.length === 1 : !can.includes(ai)} onChange={() => toggle(ai)} />
                        <span className="tick"><Glyph name="check" size={16} /></span>
                        <Who ai={ai} off={!checked} />
                      </label>
                    ) : (
                      <Who ai={ai} off={!checked} />
                    )}
                  </th>
                );
              })}
              <th scope="col" className="plain">{t.common.reasoning}</th>
              <th scope="col" className="plain">{t.common.model}</th>
            </tr>
          </thead>
          <tbody>
            {ROLES.map((role) => (
              <tr key={role} data-role={role}>
                <th scope="row"><span className="role strong"><RoleIcon role={role} />{ROLE_NAME[role]}</span></th>
                {AIS.map((ai) => (
                  <td key={ai}>
                    <input
                      type="radio"
                      className={"radio " + ai}
                      name={"role-" + role}
                      aria-label={`${ROLE_NAME[role]} ${AI_NAME[ai]}`}
                      data-ai={ai}
                      checked={roles[role] === ai}
                      disabled={!on.includes(ai)}
                      onChange={() => setTeam({ ...team, roles: { ...roles, [role]: ai } })}
                    />
                  </td>
                ))}
                <td>
                  <select aria-label={t.team.reasoningFor(ROLE_NAME[role])} data-level disabled={roles[role] === "gemini"} value={levels[role]} onChange={(e) => setTeam({ ...team, levels: { ...levels, [role]: e.target.value as Level } })}>
                    {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_NAME[l]}</option>)}
                  </select>
                </td>
                <td>
                  <select
                    aria-label={t.team.modelFor(ROLE_NAME[role])}
                    data-model
                    value={shownModel(roles[role], models[role], catalog, levels[role]) ?? ""}
                    onChange={(e) => setTeam({ ...team, models: { ...models, [role]: e.target.value || null } })}
                  >
                    <option value="">{[t.common.recommend, modelName(roles[role], resolveModel(roles[role], levels[role], null, catalog), catalog)].filter(Boolean).join(": ")}</option>
                    {catalog[roles[role]].map((m) => <option key={m.id} value={m.id}>{[m.name, m.note].filter(Boolean).join(": ")}</option>)}
                    {shownModel(roles[role], models[role], catalog, levels[role]) && !catalog[roles[role]].some((m) => m.id === shownModel(roles[role], models[role], catalog, levels[role])) && <option value={shownModel(roles[role], models[role], catalog, levels[role])!}>{models[role]}</option>}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {suggest && (
          <div className="notice" id={`${id}-notice`}>
            <span className="icon-label"><Glyph name="alert" size={18} className="warn" />{t.team.sameReviewer}</span>
            <button type="button" id={`${id}-fix`} onClick={() => setTeam({ ...team, roles: { ...roles, review: suggest } })}>{t.team.changeReviewer(AI_NAME[suggest])}</button>
          </div>
        )}
    </>
  );
}

export function RoleSheet({ room, statuses, catalog, onSave, onClose }: { room: Room; statuses: Partial<Statuses>; catalog: Catalog; onSave: (team: Team) => Promise<void>; onClose: () => void }) {
  const t = useT();
  const [team, setTeam] = useTeam({ ais: room.ais, roles: room.roles, levels: room.levels, models: room.models ?? {} }, catalog);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const on = team.ais;
  async function save() {
    setBusy(true);
    setFailed(false);
    try {
      await onSave(team);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Veil onClose={onClose}>
      <form className="sheet wide" role="dialog" aria-modal="true" aria-labelledby="roles-title" onSubmit={(e) => { e.preventDefault(); save(); }} onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h2 id="roles-title">{t.common.roles}</h2>
        <TeamTable id="team" team={team} setTeam={setTeam} catalog={catalog} can={usable(statuses)} />
        {failed && <p id="team-failed" className="problem" role="alert">{t.common.saveFailed}</p>}
        <div className="actions spread">
          <button type="button" id="team-recommend" onClick={() => setTeam({ ais: on, roles: recommendRoles(on), levels: recommendLevels(), models: {} })}>{t.common.resetRecommended}</button>
          <div className="row">
            <button type="button" id="team-cancel" onClick={onClose}>{t.common.cancel}</button>
            <button type="submit" id="team-save" className="primary" disabled={busy}>{t.common.save}</button>
          </div>
        </div>
      </form>
    </Veil>
  );
}

/** 1:1 방의 AI 화면: AI 하나와 그 추론 수준, 모델을 고른다. 저장은 팀과 같은 모양으로 한다(네 역할을 모두 그 AI가 맡는다). */
export function SoloSheet({ room, statuses, catalog, onSave, onClose }: { room: Room; statuses: Partial<Statuses>; catalog: Catalog; onSave: (team: Team) => Promise<void>; onClose: () => void }) {
  const t = useT();
  const [ai, setAi] = useState<Ai>(room.roles.lead);
  const [level, setLevel] = useState<Level>(room.levels.lead);
  const [model, setModel] = useState<string | null>(room.models?.lead ?? null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // 지금 쓰는 AI는 연결이 끊겼어도 그대로 둘 수 있다. 바꾸는 것은 연결된 AI로만.
  const can = usable(statuses);
  // 제미나이는 모델마다 추론 수준이 정해져 있다. 추론 수준이 모델을 따라간다.
  const shown = (ai === "gemini" && levelOf(resolveModel("gemini", level, model, catalog))) || level;
  async function save() {
    setBusy(true);
    setFailed(false);
    const all = <T,>(v: T) => Object.fromEntries(ROLES.map((r) => [r, v])) as Record<Role, T>;
    try {
      await onSave({ ais: [ai], roles: all(ai), levels: all(shown), models: all(model) });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Veil onClose={onClose}>
      <form className="sheet" id="solo-sheet" role="dialog" aria-modal="true" aria-labelledby="solo-title" onSubmit={(e) => { e.preventDefault(); save(); }} onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h2 id="solo-title">{t.common.roles}</h2>
        <fieldset className="field">
          <legend>AI</legend>
          <div className="checks">
            {AIS.map((a) => (
              <label key={a} className="pick">
                <input type="radio" className={"radio " + a} name="solo-ai" data-ai={a} checked={ai === a} disabled={a !== room.roles.lead && !can.includes(a)} onChange={() => { setAi(a); setModel(null); }} />
                <Who ai={a} off={ai !== a} />
              </label>
            ))}
          </div>
        </fieldset>
        <label className="field">
          <span>{t.common.reasoning}</span>
          <select id="solo-level" disabled={ai === "gemini"} value={shown} onChange={(e) => setLevel(e.target.value as Level)}>
            {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_NAME[l]}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t.common.model}</span>
          <select id="solo-model" value={shownModel(ai, model, catalog, shown) ?? ""} onChange={(e) => setModel(e.target.value || null)}>
            <option value="">{[t.common.recommend, modelName(ai, resolveModel(ai, shown, null, catalog), catalog)].filter(Boolean).join(": ")}</option>
            {catalog[ai].map((m) => <option key={m.id} value={m.id}>{[m.name, m.note].filter(Boolean).join(": ")}</option>)}
            {shownModel(ai, model, catalog, shown) && !catalog[ai].some((m) => m.id === shownModel(ai, model, catalog, shown)) && <option value={shownModel(ai, model, catalog, shown)!}>{model}</option>}
          </select>
        </label>
        {failed && <p id="solo-failed" className="problem" role="alert">{t.common.saveFailed}</p>}
        <div className="actions">
          <button type="button" id="solo-cancel" onClick={onClose}>{t.common.cancel}</button>
          <button type="submit" id="solo-save" className="primary" disabled={busy}>{t.common.save}</button>
        </div>
      </form>
    </Veil>
  );
}
