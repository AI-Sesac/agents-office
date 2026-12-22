import { useT } from "../../hooks/useT";
import { useState } from "react";
import { levelOf, modelName, resolveModel, shownModel, type Catalog } from "../../models";
import { Glyph, RoleIcon } from "../../icons";
import { AIS, AI_NAME, LEVELS, LEVEL_NAME, ROLES, ROLE_NAME, otherReviewer, type Ai, type Level, type Role, type Team } from "../../roles";
import { addAi, dropAi, fill, fixAi, fixLevel, fixModel, release, sameCompany } from "../../recommend";
import { type Room } from "../../rooms";
import { usable, type Statuses } from "../../status";
import { AiChecks, useAiToggle } from "../../components/AiChecks";
import { PickBar } from "../../components/PickBar";
import { Veil } from "../../components/Veil";
import { Who } from "../../components/Who";

/**
 * 역할 창과 1:1 창에서 고치는 배정. 추천 방식이 있으면 직접 지정하지 않은 항목을 추천으로 채운다.
 * 열기만 한 방은 다시 채우지 않는다. 확인받고 바꾼 모델이 저장만 눌러도 되돌아가지 않게 한다. fresh면 처음부터 채운다.
 */
function useTeam(initial: Team, catalog: Catalog, solo: boolean, fresh = false): [Team, (next: Team) => void] {
  const [raw, setRaw] = useState<Team>(initial);
  const [touched, setTouched] = useState(fresh);
  const setTeam = (next: Team) => {
    setTouched(true);
    // 추천 방식이 없는 방: 제미나이는 모델마다 추론 수준이 정해져 있다. 추론 수준이 모델을 따라간다.
    const levels = { ...next.levels };
    if (!next.choice) for (const role of ROLES) {
      const level = next.roles[role] === "gemini" ? levelOf(resolveModel("gemini", levels[role], next.models?.[role], catalog)) : null;
      if (level) levels[role] = level;
    }
    setRaw({ ...next, levels });
  };
  return [touched ? fill(raw, solo, catalog) : raw, setTeam];
}

const teamOf = (room: Room): Team => ({ ais: room.ais, roles: room.roles, levels: room.levels, models: room.models ?? {}, choice: room.choice ?? null });

/** 추론 수준을 뗀 이름. 수준은 옆 칸에 있다. */
const shortName = (ai: Ai, id: string, catalog: Catalog) => modelName(ai, id, catalog).replace(/\s*\([^)]*\)$/, "");

type Seat = { team: Team; setTeam: (next: Team) => void; catalog: Catalog; role: Role; solo?: boolean; id?: string; label?: string };

/** 추론 수준 칸. 추천 방식이 있는 방에서는 맨 위가 추천이다. 그 모델이 지원하지 않는 수준은 고를 수 없다. */
function LevelSelect({ team, setTeam, catalog, role, solo = false, id, label }: Seat) {
  const t = useT();
  const ai = team.roles[role];
  // 제미나이는 모델에 추론 수준이 들어 있다. 모델을 직접 골랐으면 수준도 추천이 아니라 그 모델의 것이다.
  const fixed = !team.choice || !!team.choice.fixed[role]?.some((f) => f === "level" || (f === "model" && ai === "gemini"));
  const auto = team.choice && fixed ? fill(fixLevel(team, role, null, solo), solo, catalog).levels[role] : team.levels[role];
  const levels = catalog[ai].find((m) => m.id === team.models?.[role])?.levels;
  return (
    <select id={id} aria-label={label} data-level disabled={ai === "gemini"} value={fixed ? team.levels[role] : ""} onChange={(e) => setTeam(fixLevel(team, role, (e.target.value || null) as Level | null, solo))}>
      {team.choice && <option value="">{t.pick.auto}: {LEVEL_NAME[auto]}</option>}
      {LEVELS.map((l) => <option key={l} value={l} disabled={!!levels && !levels.includes(l)}>{LEVEL_NAME[l]}</option>)}
    </select>
  );
}

/** 모델 칸. 맨 위가 추천이다. 저장된 모델이 목록에 없어도 그대로 보인다. */
function ModelSelect({ team, setTeam, catalog, role, solo = false, id, label }: Seat) {
  const t = useT();
  const ai = team.roles[role];
  const level = team.levels[role];
  const fixed = !team.choice || !!team.choice.fixed[role]?.includes("model");
  const saved = shownModel(ai, team.models?.[role], catalog, level);
  const auto = !team.choice ? resolveModel(ai, level, null, catalog) : fixed ? (fill(fixModel(team, role, null, solo), solo, catalog).models?.[role] ?? null) : saved;
  const value = fixed ? (saved ?? "") : "";
  return (
    <select id={id} aria-label={label} data-model value={value} onChange={(e) => setTeam(fixModel(team, role, e.target.value || null, solo))}>
      <option value="">{[t.pick.auto, auto ? shortName(ai, auto, catalog) : team.choice ? t.pick.none : ""].filter(Boolean).join(": ")}</option>
      {catalog[ai].map((m) => <option key={m.id} value={m.id}>{[m.name, m.note].filter(Boolean).join(": ")}</option>)}
      {value && !catalog[ai].some((m) => m.id === value) && <option value={value}>{value}</option>}
    </select>
  );
}

/**
 * 역할 표: 줄은 역할, 칸은 AI. 줄마다 맡을 AI 하나와 추론 수준, 모델을 고른다.
 * can을 주면 칸 머리의 체크로 AI를 켜고 끈다(역할 창). 주지 않으면 켠 AI 가운데서만 고른다(새 방 창, AI는 위에서 고른다).
 */
export function TeamTable({ id, team, setTeam, catalog, can }: { id: string; team: Team; setTeam: (next: Team) => void; catalog: Catalog; can?: Ai[] }) {
  const t = useT();
  const { ais: on, roles } = team;
  const suggest = otherReviewer(roles, on);
  const { toggle, ask } = useAiToggle({ id, team, onAdd: (ai) => setTeam(addAi(team, ai)), onDrop: (ai) => setTeam(dropAi(team, ai)) });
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
                      name={`${id}-${role}`}
                      aria-label={`${ROLE_NAME[role]} ${AI_NAME[ai]}`}
                      data-ai={ai}
                      checked={roles[role] === ai}
                      disabled={!on.includes(ai)}
                      onChange={() => setTeam(fixAi(team, role, ai))}
                    />
                  </td>
                ))}
                <td><LevelSelect team={team} setTeam={setTeam} catalog={catalog} role={role} label={t.team.reasoningFor(ROLE_NAME[role])} /></td>
                <td><ModelSelect team={team} setTeam={setTeam} catalog={catalog} role={role} label={t.team.modelFor(ROLE_NAME[role])} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {ask}
        {suggest ? (
          <div className="notice" id={`${id}-notice`}>
            <span className="icon-label"><Glyph name="alert" size={18} className="warn" />{t.team.sameReviewer}</span>
            <button type="button" id={`${id}-fix`} onClick={() => setTeam(fixAi(team, "review", suggest))}>{t.team.changeReviewer(AI_NAME[suggest])}</button>
          </div>
        ) : <NoCross team={team} />}
    </>
  );
}

/** 만드는 쪽과 검토하는 쪽의 회사가 같다는 알림. */
export function NoCross({ team }: { team: Pick<Team, "roles"> }) {
  const t = useT();
  return sameCompany(team) ? <p className="notice" data-no-cross><span className="icon-label"><Glyph name="alert" size={18} className="warn" />{t.pick.noCross}</span></p> : null;
}

/** 1:1의 답하는 AI, 추론 수준, 모델. 새 방 창과 1:1 창이 함께 쓴다. */
export function SoloFields({ id, team, setTeam, catalog }: { id: string; team: Team; setTeam: (next: Team) => void; catalog: Catalog }) {
  const t = useT();
  const { choice } = team;
  const fixed = choice?.fixed.lead?.some((f) => f !== "level");
  const free = () => ({ ...team, choice: { ...choice!, fixed: { lead: choice!.fixed.lead?.filter((f) => f === "level") } } });
  return (
    <>
      {choice && (
        <label className="field">
          <span>{t.pick.answer}</span>
          <select id={`${id}-ai`} value={fixed ? team.roles.lead : ""} onChange={(e) => setTeam(e.target.value ? fixAi(team, "lead", e.target.value as Ai, true) : free())}>
            <option value="">{fixed ? t.pick.auto : `${t.pick.auto}: ${AI_NAME[team.roles.lead]}`}</option>
            {team.ais.map((ai) => <option key={ai} value={ai}>{AI_NAME[ai]}</option>)}
          </select>
        </label>
      )}
      <label className="field">
        <span>{t.common.reasoning}</span>
        <LevelSelect id={`${id}-level`} team={team} setTeam={setTeam} catalog={catalog} role="lead" solo />
      </label>
      <label className="field">
        <span>{t.common.model}</span>
        <ModelSelect id={`${id}-model`} team={team} setTeam={setTeam} catalog={catalog} role="lead" solo />
      </label>
    </>
  );
}

function useSave(save: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function submit() {
    setBusy(true);
    setFailed(false);
    try {
      await save();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return { busy, failed, submit };
}

type SheetProps = { room: Room; statuses: Partial<Statuses>; catalog: Catalog; onSave: (team: Team) => Promise<void>; onClose: () => void };

/** 역할 화면: 추천 방식과 역할 표. fresh면 저장된 배정이 아니라 추천에서 시작한다(1:1을 팀으로 키울 때). */
export function RoleSheet({ room, statuses, catalog, onSave, onClose, fresh = false }: SheetProps & { fresh?: boolean }) {
  const t = useT();
  const [team, setTeam] = useTeam(teamOf(room), catalog, false, fresh);
  const { busy, failed, submit } = useSave(() => onSave(team));
  return (
    <Veil onClose={onClose}>
      <form className="sheet wide" role="dialog" aria-modal="true" aria-labelledby="roles-title" onSubmit={(e) => { e.preventDefault(); submit(); }} onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h2 id="roles-title">{t.common.roles}</h2>
        <div className="sheet-body">
          <PickBar id="team-pick" team={team} setTeam={setTeam} />
          <TeamTable id="team" team={team} setTeam={setTeam} catalog={catalog} can={usable(statuses)} />
        </div>
        {failed && <p id="team-failed" className="problem" role="alert">{t.common.saveFailed}</p>}
        <div className="actions spread">
          <button type="button" id="team-recommend" onClick={() => setTeam(release(team))}>{t.common.resetRecommended}</button>
          <div className="row">
            <button type="button" id="team-cancel" onClick={onClose}>{t.common.cancel}</button>
            <button type="submit" id="team-save" className="primary" disabled={busy}>{t.common.save}</button>
          </div>
        </div>
      </form>
    </Veil>
  );
}

/** 1:1 방의 AI 화면. 저장은 팀과 같은 모양으로 한다(네 역할을 모두 답하는 AI가 맡는다). 추천 방식이 있으면 켠 AI가 여럿일 수 있고, 답하는 AI는 그 가운데 하나다. */
export function SoloSheet({ room, statuses, catalog, onSave, onClose }: SheetProps) {
  const t = useT();
  const [team, setTeam] = useTeam(teamOf(room), catalog, true);
  const { busy, failed, submit } = useSave(() => onSave(team));
  const { toggle, ask } = useAiToggle({ id: "solo", team, solo: true, onAdd: (ai) => setTeam(addAi(team, ai)), onDrop: (ai) => setTeam(dropAi(team, ai, true)) });
  // 지금 쓰는 AI는 연결이 끊겼어도 그대로 둘 수 있다. 바꾸는 것은 연결된 AI로만.
  const can = usable(statuses);
  const ai = team.roles.lead;
  return (
    <Veil onClose={onClose}>
      <form className="sheet" id="solo-sheet" role="dialog" aria-modal="true" aria-labelledby="solo-title" onSubmit={(e) => { e.preventDefault(); submit(); }} onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h2 id="solo-title">{t.common.roles}</h2>
        <div className="sheet-body">
          <PickBar id="solo-pick" team={team} setTeam={setTeam} solo />
          <fieldset className="field">
            <legend>AI</legend>
            {team.choice ? <AiChecks on={team.ais} can={can} onToggle={toggle} /> : (
              <div className="checks">
                {AIS.map((a) => (
                  <label key={a} className="pick">
                    <input type="radio" className={"radio " + a} name="solo-ai" data-ai={a} checked={ai === a} disabled={a !== room.roles.lead && !can.includes(a)} onChange={() => setTeam({ ...fixAi(team, "lead", a, true), ais: [a] })} />
                    <Who ai={a} off={ai !== a} />
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          {ask}
          <SoloFields id="solo" team={team} setTeam={setTeam} catalog={catalog} />
        </div>
        {failed && <p id="solo-failed" className="problem" role="alert">{t.common.saveFailed}</p>}
        <div className="actions spread">
          <button type="button" id="solo-recommend" onClick={() => setTeam(release(team))}>{t.common.resetRecommended}</button>
          <div className="row">
            <button type="button" id="solo-cancel" onClick={onClose}>{t.common.cancel}</button>
            <button type="submit" id="solo-save" className="primary" disabled={busy}>{t.common.save}</button>
          </div>
        </div>
      </form>
    </Veil>
  );
}
