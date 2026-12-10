import { CARD_COL, INFO, RAIL, SIDE, cardPlace, colMin } from "./cardcol";
import { Fragment, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { atQuery, dropAt, fileName, isImage, matchFiles } from "./attach";
import { Doc, Md, WEB } from "./markdown";
import Markdown from "react-markdown";
import privacy from "./privacy.md?raw";
import { HELP_FAQ, HELP_MANUAL, HELP_TABS, helpDocs, helpKeys, searchHelp, type HelpTab } from "./help";
import { EMPTY, changedAis, levelOf, loadCatalog, modelName, resolveModel, roleDetail, shownModel, type Catalog } from "./models";
import type { Backend, SessionUsage, TermInfo } from "./backend";
import type { BrowserStatus } from "./browser";
import { ACTION, EFFECT, allowKey, shownKind, takesFiles, type Confirm, type ConfirmKind } from "./confirm";
import { Glyph, RoleIcon, type GlyphName } from "./icons";
import { AIS, AI_CMD, AI_NAME, LEVELS, LEVEL_NAME, READY, ROLES, ROLE_NAME, otherReviewer, recommendLevels, recommendRoles, turnOff, type Ai, type Level, type Role, type Models, type Roles, type Team } from "./roles";
import { cleanTopic, defaultFolderName, hasHangul, showPath, uniqueFolder, type Message, type Room } from "./rooms";
import { msgRef, parseRefs, roomRef, splitRefs } from "./ref";
import { snippet, speaker } from "./reply";
import { STATE_NAME, lookOf, seatsOf, spokeAfterUser, statesOf, type SeatState } from "./office/layout";
import { matchSkills, putSkill, slashQuery, type Skill } from "./skills";
import { checkAll, installCommand, installSteps, LOGIN, LOGIN_CODE, loginUrl, type AiStatus, type Statuses } from "./status";
import { othersBrief, roomBrief } from "./statusbar";
import { ON_WINDOWS } from "./platform";
import { noticeText, PROBLEM_NAME, savedNotify, saveNotify, shouldNotify, TEST_NOTICE } from "./notify";
import { createTalk, type Live, type Problem, type Queued, type Waiting } from "./talk";
import { aiBrief, level, pct, readUsage, topWindow, untilReset, type Usage } from "./usage";
import { askCopy, createUpdater, DOWNLOAD_URL, line, saveAuto, savedAuto, scheduleAuto, type AutoCheck, type UpdateState } from "./update";
import { SIZE_EVENT, SIZE_STEPS, SYSTEM_NAME, THEMES, THEME_IDS, saveSize, savedMode, savedSize, setMode, sizeKey, sizeScale, stepSize, type SizeId, type ThemeMode } from "./theme";
import { allowLabel, groupAllows, parseRoomMode, ROOM_MODE_KEY, SETTINGS_TABS, settingsKey } from "./settings";
import { MAP_PITCH, MAP_TICKS, clock, doing, filterMap, firstNew, mapFrom, mapMax, oneLine, span, spotOf } from "./chatview";
import { seedSample } from "./sample";
import { readTour, shouldSeed, writeTour } from "./tour";
import { Tour } from "./Tour.tsx";

const STATUS_NAME: Record<AiStatus, string> = { ok: "연결됨", login: "로그인 필요", missing: "설치 필요" };
// server는 AI 쪽 서버의 오류, network는 서버에 닿지 못한 것이다. failed는 까닭을 모를 때다.
/** 방에서 켤 수 있는 AI: 대화가 붙어 있고 연결된 것. */
const usable = (statuses: Partial<Statuses>) => AIS.filter((ai) => READY.includes(ai) && statuses[ai] === "ok");

/** 답하는 동안 흐르는 시간. 1초마다 다시 그린다. */
function Elapsed({ since, id }: { since: number; id?: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="took" id={id}>{span((Date.now() - since) / 1000)}</span>;
}

// 오피스는 3D 그리기 도구가 커서, 처음 열 때 따로 불러온다.
const Office = lazy(() => import("./office/Office"));
const Terminals = lazy(() => import("./Terminals"));
const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

function Who({ ai, off }: { ai: Ai; off?: boolean }) {
  return (
    <span className={"who" + (off ? " off" : "")}>
      <i className={"dot " + ai} />
      {AI_NAME[ai]}
    </span>
  );
}

/** 역할마다 맡은 AI. detail을 주면 그 아래에 모델과 추론 수준을 한 줄로 보이고, states를 주면 줄 끝에 상태 점을 보인다. 역할, AI, 모델의 왼쪽 끝을 줄마다 맞춘다. AI 이름 앞의 점은 식별색이고, 줄 끝의 점은 상태다. */
function RoleList({ roles, detail, states, extra }: { roles: Roles; detail?: (role: Role) => string; states?: Record<Role, SeatState> | null; extra?: (role: Role) => ReactNode }) {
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

/**
 * 팀장(1:1이면 그 AI)의 대화가 대화창을 얼마나 채웠는지와 새 대화 단추. 대화창 크기를 모르면(제미나이) 원그래프 없이 단추만 둔다.
 * 정해진 만큼 차면 앱이 스스로 새 대화로 옮긴다(talk.ts의 ROTATE_AT).
 */
function TalkMeter({ usage, busy, onRenew }: { usage: SessionUsage | null; busy: boolean; onRenew: () => void }) {
  const share = usage?.used != null && usage.window ? Math.min(1, usage.used / usage.window) : null;
  const R = 8, C = 2 * Math.PI * R;
  return (
    <div className="meter" data-share={share === null ? "" : share.toFixed(3)}>
      {share !== null && (
        <span className="ring" role="img" aria-label={`대화 사용량 ${Math.round(share * 100)}%`} title="대화 사용량">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="10" cy="10" r={R} className="track" />
            <circle cx="10" cy="10" r={R} className="fill" strokeDasharray={`${share * C} ${C}`} transform="rotate(-90 10 10)" />
          </svg>
          {Math.round(share * 100)}%
        </span>
      )}
      <button type="button" className="small with-icon" data-renew disabled={busy || !usage} onClick={onRenew}><Glyph name="chatPlus" size={16} />새 대화</button>
    </div>
  );
}

const FOCUSABLE = "button, input, select, textarea, a[href], details > summary:first-child, [tabindex]:not([tabindex='-1'])";

/** 대화 상자의 바탕. 떠 있는 동안 Tab이 상자 밖으로 나가지 않고, 닫히면 열기 전에 있던 자리로 포커스를 돌려준다. */
function Veil({ onClose, children }: { onClose?: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // 상자 안의 칸이 포커스를 가져가기 전에 적어 둔다.
  const [back] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    const el = box.current;
    // 포커스를 받는 칸이 없는 상자는 상자 자체가 받는다. 그래야 Esc가 듣는다.
    if (el && !el.contains(document.activeElement)) {
      const sheet = el.firstElementChild as HTMLElement | null;
      sheet?.setAttribute("tabindex", "-1");
      sheet?.focus();
    }
    return () => back?.focus();
  }, [back]);
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !box.current) return;
    const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !(x as HTMLButtonElement).disabled && x.getClientRects().length > 0);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = e.shiftKey ? (at <= 0 ? items.at(-1) : null) : at === items.length - 1 || at === -1 ? items[0] : null;
    if (!to) return;
    e.preventDefault();
    to.focus();
  };
  return (
    <div className="veil" ref={box} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()} onKeyDown={trap}>
      {children}
    </div>
  );
}

function NewRoom({ backend, rooms, statuses, catalog, onClose, onCreated }: { backend: Backend; rooms: Room[]; statuses: Partial<Statuses>; catalog: Catalog; onClose: () => void; onCreated: (room: Room) => void }) {
  const [topic, setTopic] = useState("");
  const [base, setBase] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  // 폴더 이름: 손대기 전에는 주제를 따라간다(주제에 한글이 있으면 "room").
  const [dirName, setDirName] = useState<string | null>(null);
  const found = usable(statuses);
  const [off, setOff] = useState<Ai[]>([]);
  const on = found.filter((ai) => !off.includes(ai));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // 방의 방식: 역할을 나눈 팀, 또는 AI 하나와 1:1.
  const [mode, setMode] = useState(() => parseRoomMode(localStorage.getItem(ROOM_MODE_KEY)));
  const [chosen, setChosen] = useState<Ai | null>(null);
  const solo = chosen && found.includes(chosen) ? chosen : (found[0] ?? null);
  const members = mode === "solo" ? (solo ? [solo] : []) : on;
  // 1:1 방도 역할이 있다: 그 AI가 팀장 하나를 맡는다. 추론 수준과 모델은 추천에서 시작하고, AI를 바꾸면 모델은 추천으로 돌아간다.
  const [soloLevel, setSoloLevel] = useState<Level>(recommendLevels().lead);
  const [soloModel, setSoloModel] = useState<string | null>(null);
  useEffect(() => { setSoloModel(null); }, [solo]);
  // 제미나이는 모델마다 추론 수준이 정해져 있다. 추론 수준이 모델을 따라간다.
  const soloShown = (solo === "gemini" && levelOf(resolveModel("gemini", soloLevel, soloModel, catalog))) || soloLevel;
  const all = <T,>(v: T) => Object.fromEntries(ROLES.map((r) => [r, v])) as Record<Role, T>;
  // 팀의 역할: 처음에는 추천. 바꾸기를 누르면 역할 창과 같은 표로 고친다. 켠 AI가 바뀌면 추천으로 다시 맞춘다.
  const recommended = (ais: Ai[]): Team => ({ ais, roles: ais.length ? recommendRoles(ais) : recommendRoles(["claude"]), levels: recommendLevels(), models: {} });
  const [team, setTeam, resetTeam] = useTeam(recommended(on), catalog);
  const [editing, setEditing] = useState(false);
  const onKey = on.join(",");
  useEffect(() => { resetTeam(recommended(on)); }, [onKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    backend.baseFolder().then(setBase);
  }, [backend]);

  const name = cleanTopic(topic);
  const dir = dirName ?? defaultFolderName(name);
  const folder = picked ?? (dir.trim() && base ? uniqueFolder(base, dir, rooms.map((r) => r.folder)) : "");
  // 경로에 한글이 있으면 만들지 않는다. 이름을 고치거나 다른 자리를 고르게 한다.
  const hangul = hasHangul(folder);
  const ready = name !== "" && folder !== "" && !hangul && members.length > 0 && !busy;

  async function pick() {
    const p = await backend.pickFolder();
    if (p) setPicked(p);
  }
  async function create() {
    if (!ready) return;
    setBusy(true);
    const custom = mode === "team" && team.ais.join(",") === members.join(",");
    const room: Room = { id: newId(), topic: name, folder, createdAt: now(), ais: members, roles: custom ? team.roles : recommendRoles(members), levels: custom ? team.levels : mode === "solo" ? all(soloShown) : recommendLevels(), models: custom ? team.models : mode === "solo" ? all(soloModel) : {}, last: null, mode };
    setFailed(false);
    try {
      await backend.createRoom(room);
      onCreated(room);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Veil onClose={onClose}>
      <form
        className={"sheet new-team" + (editing && mode === "team" ? " editing" : "")}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-room-title"
        onSubmit={(e) => { e.preventDefault(); create(); }}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <h2 id="new-room-title">새 방</h2>
        {/* 팀 방은 좌우 두 칸으로 편다: 왼쪽에 방의 정보, 오른쪽에 역할. 세로로 길어 스크롤하던 것을 한 화면에 담는다. */}
        <div className="new-cols">
        <div className="new-col">
        <label className="field">
          <span>주제</span>
          <input id="new-topic" autoFocus value={topic} onChange={(e) => setTopic(e.target.value)} />
        </label>
        {picked === null && (
          <label className="field">
            <span>폴더 이름</span>
            <input id="new-folder-name" value={dir} onChange={(e) => setDirName(e.target.value)} aria-invalid={hangul} />
          </label>
        )}
        <div className="field">
          <span id="new-folder-label">폴더</span>
          <div className="row">
            <output id="new-folder" className="box path" aria-labelledby="new-folder-label">{showPath(folder)}</output>
            <button className="with-icon" type="button" id="new-folder-pick" onClick={pick}><Glyph name="folder" size={16} />바꾸기</button>
          </div>
          {hangul && <p id="new-folder-error" className="problem" role="alert">폴더 경로에는 한글을 쓸 수 없습니다.</p>}
        </div>
        <div className="field">
          <span id="new-mode-label">방식</span>
          <div className="views" role="group" aria-labelledby="new-mode-label">
            <button type="button" id="new-mode-team" aria-pressed={mode === "team"} onClick={() => setMode("team")}>팀</button>
            <button type="button" id="new-mode-solo" aria-pressed={mode === "solo"} onClick={() => setMode("solo")}>1:1</button>
          </div>
        </div>
        <fieldset className="field">
          <legend>AI</legend>
          <div className="checks">
            {mode === "solo" && AIS.map((ai) => (
              <label key={ai} className="pick">
                <input type="radio" className={"radio " + ai} name="new-solo-ai" data-solo-ai={ai} checked={solo === ai} disabled={!found.includes(ai)} onChange={() => setChosen(ai)} />
                <Who ai={ai} off={solo !== ai} />
              </label>
            ))}
            {mode === "team" && AIS.map((ai) => {
              const checked = on.includes(ai);
              const missing = !found.includes(ai);
              return (
                <label key={ai} className="pick">
                  <input
                    type="checkbox"
                    data-ai={ai}
                    checked={checked}
                    disabled={missing || (checked && on.length === 1)}
                    onChange={() => setOff(checked ? [...off, ai] : off.filter((a) => a !== ai))}
                  />
                  <span className="tick"><Glyph name="check" size={16} /></span>
                  <Who ai={ai} off={!checked} />
                </label>
              );
            })}
          </div>
        </fieldset>
        </div>
        {mode === "team" && on.length > 0 && (
          <div className="field new-col" id="new-roles">
            <div className="row between">
              <span>역할</span>
              {editing ? (
                // 고친 것은 그대로 두고 목록으로 돌아간다.
                <span className="row">
                  <button type="button" className="small" id="new-team-recommend" onClick={() => resetTeam(recommended(on))}>추천으로</button>
                  <button type="button" className="small" id="new-roles-done" onClick={() => setEditing(false)}>완료</button>
                </span>
              ) : (
                <button type="button" className="small" id="new-roles-edit" onClick={() => setEditing(true)}>바꾸기</button>
              )}
            </div>
            {editing ? (
              <TeamTable id="new-team" team={team} setTeam={setTeam} catalog={catalog} />
            ) : (
              <div className="panel"><RoleList roles={team.roles} detail={(role) => roleDetail(team, role, catalog)} /></div>
            )}
          </div>
        )}
        {mode === "solo" && solo && (
          // 1:1: 역할은 팀장 하나다. 바꾸기로 그 AI의 추론 수준과 모델을 고른다.
          <div className="field new-col" id="new-roles">
            <div className="row between">
              <span>역할</span>
              {editing ? (
                <span className="row">
                  <button type="button" className="small" id="new-solo-recommend" onClick={() => { setSoloLevel(recommendLevels().lead); setSoloModel(null); }}>추천으로</button>
                  <button type="button" className="small" id="new-roles-done" onClick={() => setEditing(false)}>완료</button>
                </span>
              ) : (
                <button type="button" className="small" id="new-roles-edit" onClick={() => setEditing(true)}>바꾸기</button>
              )}
            </div>
            <div className="panel">
              <ul className="roles detailed">
                <li data-role="lead">
                  <span className="role"><RoleIcon role="lead" />{ROLE_NAME.lead}</span>
                  <Who ai={solo} />
                  <small className="detail">{roleDetail({ roles: all(solo), levels: all(soloShown), models: all(soloModel) }, "lead", catalog)}</small>
                </li>
              </ul>
            </div>
            {editing && (
              <>
                <label className="field">
                  <span>추론 수준</span>
                  <select id="new-solo-level" disabled={solo === "gemini"} value={soloShown} onChange={(e) => setSoloLevel(e.target.value as Level)}>
                    {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_NAME[l]}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>모델</span>
                  <select id="new-solo-model" value={soloModel ?? ""} onChange={(e) => setSoloModel(e.target.value || null)}>
                    <option value="">{["추천", modelName(solo, resolveModel(solo, soloShown, null, catalog), catalog)].filter(Boolean).join(": ")}</option>
                    {catalog[solo].map((m) => <option key={m.id} value={m.id}>{[m.name, m.note].filter(Boolean).join(": ")}</option>)}
                  </select>
                </label>
              </>
            )}
          </div>
        )}
        </div>
        {failed && <p id="new-failed" className="problem" role="alert">방을 만들지 못했습니다.</p>}
        <div className="actions">
          <button type="button" id="new-cancel" onClick={onClose}>취소</button>
          <button type="submit" id="new-create" className="primary" disabled={!ready}>만들기</button>
        </div>
      </form>
    </Veil>
  );
}

/** 역할 화면: 역할을 행, AI를 열로 둔 표. 행마다 AI 하나, 추론 수준, 모델을 고른다. 열 머리의 체크로 AI를 켜고 끈다. */
/** 팀 구성(켠 AI, 역할마다의 AI, 추론 수준, 모델)을 고치는 상태. 역할 창과 새 방 창이 함께 쓴다. */
function useTeam(initial: Team, catalog: Catalog): [Team, (next: Team) => void, (next: Team) => void] {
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
function TeamTable({ id, team, setTeam, catalog, can }: { id: string; team: Team; setTeam: (next: Team) => void; catalog: Catalog; can?: Ai[] }) {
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
              <th scope="col" className="plain">추론 수준</th>
              <th scope="col" className="plain">모델</th>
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
                  <select aria-label={`${ROLE_NAME[role]} 추론 수준`} data-level disabled={roles[role] === "gemini"} value={levels[role]} onChange={(e) => setTeam({ ...team, levels: { ...levels, [role]: e.target.value as Level } })}>
                    {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_NAME[l]}</option>)}
                  </select>
                </td>
                <td>
                  <select
                    aria-label={`${ROLE_NAME[role]} 모델`}
                    data-model
                    value={shownModel(roles[role], models[role], catalog, levels[role]) ?? ""}
                    onChange={(e) => setTeam({ ...team, models: { ...models, [role]: e.target.value || null } })}
                  >
                    <option value="">{["추천", modelName(roles[role], resolveModel(roles[role], levels[role], null, catalog), catalog)].filter(Boolean).join(": ")}</option>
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
            <span className="icon-label"><Glyph name="alert" size={18} className="warn" />만들기와 검토가 같은 AI입니다</span>
            <button type="button" id={`${id}-fix`} onClick={() => setTeam({ ...team, roles: { ...roles, review: suggest } })}>검토를 {AI_NAME[suggest]}로 변경</button>
          </div>
        )}
    </>
  );
}

function RoleSheet({ room, statuses, catalog, onSave, onClose }: { room: Room; statuses: Partial<Statuses>; catalog: Catalog; onSave: (team: Team) => Promise<void>; onClose: () => void }) {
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
        <h2 id="roles-title">역할</h2>
        <TeamTable id="team" team={team} setTeam={setTeam} catalog={catalog} can={usable(statuses)} />
        {failed && <p id="team-failed" className="problem" role="alert">저장하지 못했습니다.</p>}
        <div className="actions spread">
          <button type="button" id="team-recommend" onClick={() => setTeam({ ais: on, roles: recommendRoles(on), levels: recommendLevels(), models: {} })}>추천으로</button>
          <div className="row">
            <button type="button" id="team-cancel" onClick={onClose}>취소</button>
            <button type="submit" id="team-save" className="primary" disabled={busy}>저장</button>
          </div>
        </div>
      </form>
    </Veil>
  );
}

/** 1:1 방의 AI 화면: AI 하나와 그 추론 수준, 모델을 고른다. 저장은 팀과 같은 모양으로 한다(네 역할을 모두 그 AI가 맡는다). */
function SoloSheet({ room, statuses, catalog, onSave, onClose }: { room: Room; statuses: Partial<Statuses>; catalog: Catalog; onSave: (team: Team) => Promise<void>; onClose: () => void }) {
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
        <h2 id="solo-title">역할</h2>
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
          <span>추론 수준</span>
          <select id="solo-level" disabled={ai === "gemini"} value={shown} onChange={(e) => setLevel(e.target.value as Level)}>
            {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_NAME[l]}</option>)}
          </select>
        </label>
        <label className="field">
          <span>모델</span>
          <select id="solo-model" value={shownModel(ai, model, catalog, shown) ?? ""} onChange={(e) => setModel(e.target.value || null)}>
            <option value="">{["추천", modelName(ai, resolveModel(ai, shown, null, catalog), catalog)].filter(Boolean).join(": ")}</option>
            {catalog[ai].map((m) => <option key={m.id} value={m.id}>{[m.name, m.note].filter(Boolean).join(": ")}</option>)}
            {shownModel(ai, model, catalog, shown) && !catalog[ai].some((m) => m.id === shownModel(ai, model, catalog, shown)) && <option value={shownModel(ai, model, catalog, shown)!}>{model}</option>}
          </select>
        </label>
        {failed && <p id="solo-failed" className="problem" role="alert">저장하지 못했습니다.</p>}
        <div className="actions">
          <button type="button" id="solo-cancel" onClick={onClose}>취소</button>
          <button type="submit" id="solo-save" className="primary" disabled={busy}>저장</button>
        </div>
      </form>
    </Veil>
  );
}

const UPDATE_GLYPH: Partial<Record<UpdateState["kind"], { name: GlyphName; tone: "ink" | "muted" | "ok" | "warn"; spin?: boolean }>> = {
  available: { name: "upgrade", tone: "ink" },
  "install-failed": { name: "alert", tone: "warn" },
  "check-failed": { name: "alert", tone: "warn" },
  checking: { name: "refresh", tone: "muted", spin: true },
  installing: { name: "refresh", tone: "muted", spin: true },
  downloading: { name: "download", tone: "ink" },
  latest: { name: "check", tone: "ok" },
};
const BUTTON_GLYPH = { "update-run": "download", "update-retry": "refresh", "update-manual": "external" } as const;

function UpdateLine({ state, working, updater, backend, isWorking, prefix = "" }: {
  prefix?: string; state: UpdateState; working: boolean; updater: ReturnType<typeof createUpdater>; backend: Backend; isWorking: () => boolean;
}) {
  const view = line(state, working);
  if (!view) return null;
  const { text, buttons, percent } = view;
  const kind = state.kind === "ask" ? state.ready.kind : state.kind;
  const glyph = UPDATE_GLYPH[kind];
  const available = kind === "available";
  const actions = {
    "update-run": () => void updater.run(isWorking),
    "update-retry": () => state.kind === "check-failed" ? void updater.check(true) : void updater.run(isWorking),
    "update-manual": () => void backend.openWebUrl(ON_WINDOWS ? DOWNLOAD_URL.windows : DOWNLOAD_URL.mac).catch(() => {}),
  };
  return (
    <div id={prefix + "update-line"} className={available ? "update-line available" : "update-line"} data-state={state.kind}>
      {glyph && <Glyph name={glyph.name} size={18} className={glyph.spin ? `${glyph.tone} spin` : glyph.tone} />}
      <span role="status">{text}</span>
      {buttons && <div className="row">
        {buttons.map(({ id, label, disabled, title }) => (
          <button key={id} id={prefix + id} className={available ? "small primary with-icon" : "small with-icon"} type="button" disabled={disabled} title={title} onClick={actions[id]}>
            <Glyph name={BUTTON_GLYPH[id]} size={16} />{label}
          </button>
        ))}
      </div>}
      {percent != null && (
        <span id={prefix + "update-progress"} className="track" role="progressbar" aria-label="받는 중" aria-valuenow={percent}>
          <span className="fill" style={{ width: `${percent}%` }} />
        </span>
      )}
    </div>
  );
}

function UpdateAsk({ state, working, onConfirm, onClose }: {
  state: Extract<UpdateState, { kind: "ask" }>; working: boolean; onConfirm: () => void; onClose: () => void;
}) {
  const copy = askCopy(state);
  return (
    <Veil onClose={onClose}>
      <div id="update-ask" className="sheet narrow" role="alertdialog" aria-modal="true" aria-labelledby="update-ask-title" aria-describedby="update-ask-effect" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h2 id="update-ask-title" className="row"><Glyph name="upgrade" size={22} />{copy.title}</h2>
        <div className="row update-ask-warning">
          <Glyph name="terminal" size={18} />
          <p id="update-ask-effect">{copy.detail}</p>
        </div>
        <div className="actions">
          <button id="update-ask-cancel" type="button" autoFocus onClick={onClose}>{copy.cancel}</button>
          <button id="update-ask-ok" type="button" className="primary with-icon" disabled={working} title={working ? "AI 작업 중" : undefined} onClick={onConfirm}>
            <Glyph name="download" size={16} />{copy.confirm}
          </button>
        </div>
      </div>
    </Veil>
  );
}

/** 방을 지우기 전에 묻는다. 대화는 되돌릴 수 없고, 폴더와 파일은 남는다. */
function DeleteRoom({ room, onDelete, onClose }: { room: Room; onDelete: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function run() {
    setBusy(true);
    setFailed(false);
    try {
      await onDelete();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <Veil onClose={onClose}>
      <div className="sheet narrow" role="alertdialog" aria-modal="true" aria-labelledby="delete-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h2 id="delete-title">{room.topic}</h2>
        <p id="delete-effect">{room.kind === "sample" ? "대화가 삭제됩니다." : "대화는 삭제되고, 폴더와 파일은 유지됩니다."}</p>
        {failed && <p id="delete-failed" className="problem" role="alert">삭제하지 못했습니다.</p>}
        <div className="actions">
          <button type="button" id="delete-cancel" autoFocus onClick={onClose}>취소</button>
          <button type="button" id="delete-confirm" className="primary" disabled={busy} onClick={run}>삭제</button>
        </div>
      </div>
    </Veil>
  );
}

/** 방의 가운데: 대화와 터미널. 터미널 탭에는 돌고 있는 터미널 수를 붙인다. */
type Pane = "talk" | "term" | "split";
function Panes({ pane, running, onPane }: { pane: Pane; running: number; onPane: (p: Pane) => void }) {
  return (
    <div className="views panes" role="group" aria-label="보기">
      <button type="button" id="pane-talk" className="small with-icon" title="대화" aria-pressed={pane === "talk"} onClick={() => onPane("talk")}><Glyph name="chat" size={18} /><span className="sr-only">대화</span></button>
      <button type="button" id="pane-term" className="small with-icon" title="터미널" aria-pressed={pane === "term"} onClick={() => onPane("term")}><Glyph name="terminal" size={18} /><span className="sr-only">{running > 0 ? `터미널 (${running})` : "터미널"}</span></button>
      <button type="button" id="pane-split" className="small with-icon" title="분할" aria-pressed={pane === "split"} onClick={() => onPane("split")}><Glyph name="split" size={18} /><span className="sr-only">분할</span></button>
    </div>
  );
}

function Topic({ room, busy, panes, onSave, onFolder, onDelete }: { room: Room; busy: boolean; panes: ReactNode; onSave: (topic: string) => Promise<void>; onFolder: () => void; onDelete: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => setDraft(null), [room.id]);
  useEffect(() => { if (draft === null) setFailed(false); }, [draft]);

  if (draft === null) {
    return (
      <header className="head">
        <h1 id="topic">{room.topic}</h1>
        <button id="topic-edit" className="icon" aria-label="주제 바꾸기" onClick={() => setDraft(room.topic)}>
          <Glyph name="pencil" />
        </button>
        <span className="grow" />
        {room.kind !== "sample" && <>
          {panes}
          <button id="room-folder" className="small with-icon" title={showPath(room.folder)} onClick={onFolder}><Glyph name="folder" size={18} />폴더</button>
        </>}
        <button id="room-delete" className="small with-icon" disabled={busy} onClick={onDelete}><Glyph name="trash" size={18} />삭제</button>
      </header>
    );
  }
  const name = cleanTopic(draft);
  return (
    <form
      className="head"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name) return;
        setFailed(false);
        try {
          if (name !== room.topic) await onSave(name);
          setDraft(null);
        } catch {
          setFailed(true);
        }
      }}
      onKeyDown={(e) => e.key === "Escape" && setDraft(null)}
    >
      <input id="topic-input" aria-label="주제" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} />
      {/* 좁을 때 칸과 단추를 두 줄로 나누는 자리. 주제를 보일 때의 두 줄과 높이가 같아야 편집을 오갈 때 대화가 밀리지 않는다. */}
      <span className="grow" />
      {failed && <span id="topic-failed" className="problem" role="alert">저장하지 못했습니다.</span>}
      <button type="submit" id="topic-save" className="primary" disabled={!name}>저장</button>
      <button type="button" id="topic-cancel" onClick={() => setDraft(null)}>취소</button>
    </form>
  );
}

/** 붙인 파일 하나. onRemove가 있으면 빼기 버튼이 붙는다. */
function Chip({ path, onRemove }: { path: string; onRemove?: () => void }) {
  return (
    <span className="chip" data-file={path}>
      <Glyph name={isImage(path) ? "image" : "file"} />
      <b>{fileName(path)}</b>
      {onRemove && (
        <button type="button" className="bare" aria-label={`${fileName(path)} 빼기`} onClick={onRemove}>
          <Glyph name="x" size={16} />
        </button>
      )}
    </span>
  );
}

/** 입력칸에 쓰다 만 글과 붙인 파일. */
type Draft = { text: string; files: string[] };
const NO_DRAFT: Draft = { text: "", files: [] };

/**
 * 입력창. 상자 하나에 붙인 파일, 글, + 버튼, 보내기 버튼이 있다. (docs/기획서.md 7.1)
 * 파일을 넣는 길은 넷이다: + 버튼, 끌어다 놓기, @로 방 폴더의 파일 고르기, 붙여넣기.
 */
function Composer({ backend, room, drafts, busy, since, suggest, pull, reply, onReply, onSend, onStop }: { backend: Backend; room: Room; drafts: Map<string, Draft>; busy: boolean; since: number | null; suggest: string | null; pull: { n: number; body: string; files: string[] }; reply: Message | null; onReply: (m: Message | null) => void; onSend: (body: string, files: string[], replyTo: string | null) => void; onStop: () => void }) {
  // 쓰던 것은 방마다 drafts에 남는다. 입력칸이 화면에서 빠졌다가(터미널, 오피스, 다른 방) 돌아오면 거기서 받는다.
  const [{ text, files }, setDraft] = useState(() => drafts.get(room.id) ?? NO_DRAFT);
  const change = (f: (d: Draft) => Partial<Draft>) => {
    const old = drafts.get(room.id) ?? NO_DRAFT;
    const next = { ...old, ...f(old) };
    drafts.set(room.id, next);
    setDraft(next);
  };
  const setText = (text: string) => change(() => ({ text }));
  const [caret, setCaret] = useState(0);
  const [names, setNames] = useState<string[] | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const body = text.trim();
  const add = (paths: string[]) => change(({ files }) => ({ files: [...files, ...paths.filter((p) => !files.includes(p))] }));
  const attach = async (sources: string[]) => add(await Promise.all(sources.map((s) => backend.attachFile(room.folder, s))));
  // 글의 줄 수에 맞춰 입력칸을 키운다. 정해진 높이를 넘으면 안에서 스크롤된다. (CSS의 field-sizing은 앱 창에서 듣지 않는다.)
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    // 비어 있으면 흐리게 보이는 추천의 줄 수에 맞춘다. 자리 글은 scrollHeight에 들지 않아 잠시 넣어 잰다.
    const ghost = !text && suggest;
    if (ghost) el.value = suggest;
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    if (ghost) el.value = "";
  }, [text, suggest]);
  // 쌓인 말을 고치려고 돌려놓으면 그 글과 파일을 받는다. 쓰던 글이 있으면 그 뒤에 붙인다.
  // 입력칸이 다시 만들어질 때는 이미 받은 것이므로 또 받지 않는다.
  const pulled = useRef(pull.n);
  useEffect(() => {
    if (pulled.current === pull.n) return;
    pulled.current = pull.n;
    change(({ text }) => ({ text: text.trim() ? `${text}\n${pull.body}` : pull.body }));
    add(pull.files);
    input.current?.focus();
  }, [pull.n]); // eslint-disable-line react-hooks/exhaustive-deps
  // 답글을 고르면 바로 칠 수 있게 입력칸으로 간다.
  useEffect(() => { if (reply) input.current?.focus(); }, [reply?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 끌어다 놓은 파일은 지금 열려 있는 방의 입력창이 받는다. 방을 바꾸면 이 입력창이 새로 만들어지므로 앞 방의 것이 딸려 오지 않는다.
  useEffect(() => backend.onDrag((e) => { if (e.type === "drop") attach(e.paths); }), [backend, room.folder]); // eslint-disable-line react-hooks/exhaustive-deps

  // @를 치면 방 폴더의 파일 목록을 읽는다. 붙인 적 있는 파일도 고를 수 있게 첨부 폴더도 본다.
  const at = atQuery(text, caret);
  const asking = at !== null;
  useEffect(() => {
    if (!asking) return setNames(null);
    let stale = false;
    Promise.all([backend.listFiles(room.folder), backend.listFiles(`${room.folder}/첨부`)]).then(([top, kept]) => {
      if (!stale) setNames([...top, ...kept.map((n) => `첨부/${n}`)]);
    });
    return () => { stale = true; };
  }, [asking, backend, room.folder]);
  const matches = at && names ? matchFiles(names, at.query).filter((n) => !files.includes(n)).slice(0, 8) : [];
  const pickAt = (path: string) => {
    add([path]);
    setText(dropAt(text, at!));
    setCaret(at!.start);
    input.current?.focus();
  };

  // 글 맨 앞에 /를 치면 이 방에서 내 말을 받는 AI(팀장, 1:1의 AI)의 스킬 목록을 읽는다.
  const slash = slashQuery(text, caret);
  const [skills, setSkills] = useState<Skill[] | null>(null);
  useEffect(() => {
    if (slash === null) return setSkills(null);
    let stale = false;
    backend.listSkills(room.roles.lead, room.folder).then((list) => { if (!stale) setSkills(list); });
    return () => { stale = true; };
  }, [slash === null, backend, room.folder, room.roles.lead]); // eslint-disable-line react-hooks/exhaustive-deps
  const skillHits = slash !== null && skills ? matchSkills(skills, slash) : [];
  const pickSkill = (name: string) => {
    const next = putSkill(text, name);
    setText(next);
    setCaret(name.length + 2);
    requestAnimationFrame(() => { input.current?.setSelectionRange(name.length + 2, name.length + 2); input.current?.focus(); });
  };
  // 한 번에 하나의 목록만 뜬다. 키보드는 뜬 목록을 고른다.
  const choices = skillHits.length > 0 ? skillHits.map((s) => s.name) : matches;
  const choose = (n: string) => (skillHits.length > 0 ? pickSkill(n) : pickAt(n));
  // 키보드로 고른 스킬이 목록 밖에 있으면 보이게 한다.
  useEffect(() => { document.querySelector('#slash-list [aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [active, skillHits.length]);

  // 일하는 중에 보내면 입력칸 위에 쌓였다가 앞의 일이 끝나면 차례로 보내진다.
  function send() {
    if (!body && files.length === 0) return;
    change(() => NO_DRAFT);
    onSend(body, files, reply?.id ?? null);
    onReply(null);
  }
  async function paste(e: React.ClipboardEvent) {
    const pasted = Array.from(e.clipboardData.files);
    if (pasted.length === 0) return;
    e.preventDefault();
    add(await Promise.all(pasted.map(async (f) => backend.attachBytes(room.folder, f.name || "붙여넣기.png", new Uint8Array(await f.arrayBuffer())))));
  }

  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
      {skillHits.length > 0 && (
        <ul className="at skills" id="slash-list" role="listbox">
          {skillHits.map((s, i) => (
            <li key={s.name} role="option" aria-selected={i === active % skillHits.length} data-skill={s.name} onMouseDown={(e) => { e.preventDefault(); pickSkill(s.name); }}>
              <b>/{s.name}</b>
              {s.description && <span>{s.description}</span>}
            </li>
          ))}
        </ul>
      )}
      {skillHits.length === 0 && matches.length > 0 && (
        <ul className="at" id="at-list" role="listbox">
          {matches.map((n, i) => (
            <li key={n} role="option" aria-selected={i === active % matches.length} data-file={n} onMouseDown={(e) => { e.preventDefault(); pickAt(n); }}>
              <Glyph name={isImage(n) ? "image" : "file"} />
              {fileName(n)}
            </li>
          ))}
        </ul>
      )}
      <div className="inbox">
        {reply && (
          <div className="replying" id="replying" data-reply-to={reply.id}>
            <Glyph name="reply" size={18} />
            <div><b>{speaker(reply)}</b><span>{snippet(reply)}</span></div>
            <button type="button" className="bare" id="reply-cancel" aria-label="답글 취소" onClick={() => onReply(null)}>
              <Glyph name="x" size={16} />
            </button>
          </div>
        )}
        {files.length > 0 && (
          <div className="chips" id="chips">
            {files.map((f) => <Chip key={f} path={f} onRemove={() => change((d) => ({ files: d.files.filter((x) => x !== f) }))} />)}
          </div>
        )}
        <textarea
          id="msg"
          ref={input}
          aria-label="메시지"
          placeholder={suggest ?? "메시지"}
          rows={1}
          value={text}
          onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart); setActive(0); }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onPaste={paste}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return; // 한글을 조합하는 중의 Enter는 글자를 확정하는 것이다.
            if (choices.length > 0) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); return setActive((active + (e.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length); }
              if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return choose(choices[active % choices.length]); }
            }
            // 비어 있을 때 Tab은 추천한 다음 말을 넣는다.
            if (e.key === "Tab" && !e.shiftKey && !text && suggest) { e.preventDefault(); setText(suggest); setCaret(suggest.length); return; }
            if (e.key === "Escape" && reply) { e.preventDefault(); return onReply(null); }
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
          }}
        />
        <div className="row between">
          <button type="button" id="attach" className="icon" aria-label="파일 넣기" onClick={async () => attach(await backend.pickFiles())}>
            <Glyph name="plus" />
          </button>
          {!text && suggest && <kbd className="tab-hint" id="next-tab">Tab</kbd>}
          <div className="row">
            {/* 일하는 동안: 도는 표시, "작업 중", 흐른 시간. 대화를 위로 올려 읽는 중이어도 여기서 보인다. */}
            {busy && since !== null && (
              <span className="working" id="working">
                <i className="dot s-working" />작업 중
                <Elapsed key={since} since={since} />
              </span>
            )}
            {busy && (
              <button type="button" id="stop" className={"icon" + (body || files.length > 0 ? "" : " primary")} aria-label="멈추기" title="멈추기" onClick={onStop}>
                <Glyph name="stop" />
              </button>
            )}
            {(!busy || body || files.length > 0) && (
              <button type="submit" id="send" className="icon primary" aria-label="보내기" disabled={!body && files.length === 0}>
                <Glyph name="up" />
              </button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}

const CARD_GLYPH: Record<Exclude<ConfirmKind, "plan">, GlyphName> = {
  delete: "trash", export: "external", install: "download", uninstall: "trash",
  publish: "upgrade", pay: "alert", run: "terminal", start: "terminal", halt: "stop", browse: "external",
};

/** 확인 카드 하나. 무엇을 하는지, 하면 어떻게 되는지, 실행과 나중에. 나중에로 둔 카드는 삭제할 수 있다. (docs/기획서.md 6.5) */
function Card({ card, onDecide, onDismiss }: { card: Confirm; onDecide: (approve: boolean, remember?: boolean) => void; onDismiss: () => void }) {
  const waiting = card.status === "pending" || card.status === "later";
  // 실행 카드의 프로그램을 이 방에서 계속 허용한다. 무엇이든 돌릴 수 있는 프로그램은 고를 수 없다.
  const key = allowKey(card);
  const kind = shownKind(card);
  return (
    <li className={"card " + card.status} data-card={card.id} data-kind={card.kind} data-status={card.status}>
      <b>{kind === "plan" ? <RoleIcon role="lead" size={18} /> : <Glyph name={CARD_GLYPH[kind]} size={18} />}<span>{card.summary}</span></b>
      <span className="effect">{EFFECT[kind]}</span>
      {takesFiles(card.kind) ? (
        <ul className="files">{card.detail.split("\n").map((f) => <li key={f}>{fileName(f)}</li>)}</ul>
      ) : card.kind === "plan" || card.kind === "halt" || card.kind === "browse" ? (
        <details>
          <summary>{kind === "browse" ? "주소" : "자세히"}</summary>
          <pre>{card.detail}</pre>
        </details>
      ) : (
        <pre>{card.detail}</pre>
      )}
      {waiting ? (
        <div className="row">
          <button className="primary grow" data-approve onClick={() => onDecide(true)}>{ACTION[kind]}</button>
          {key && <button data-remember onClick={() => onDecide(true, true)}>{kind === "browse" ? "계속 허용" : `${key} 계속 허용`}</button>}
          {card.status === "pending" && <button data-later onClick={() => onDecide(false)}>나중에</button>}
          {card.status === "later" && <button data-dismiss onClick={onDismiss}>삭제</button>}
        </div>
      ) : (
        // 승인한 실행 카드는 작업 줄에서 차례를 기다린다.
        <span className="note"><i className={card.status === "approved" ? "dot s-waiting" : "dot s-working"} />{card.status === "approved" ? "대기 중" : "실행 중"}</span>
      )}
    </li>
  );
}

const HELP_DOCS = helpDocs(ON_WINDOWS);
const HELP_KEYS = helpKeys(ON_WINDOWS);

function Help({ onClose, onTour }: { onClose: () => void; onTour: () => void }) {
  const [tab, setTab] = useState<HelpTab>("start");
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState<string | null>(null);
  const searching = query.trim().length > 0;
  const results = useMemo(() => searching ? searchHelp(query, HELP_DOCS) : [], [query, searching]);
  const body = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (target && !searching) {
      const entry = document.getElementById(target);
      if (entry instanceof HTMLDetailsElement) entry.open = true;
      const focus = entry?.querySelector("summary") ?? entry;
      focus?.focus({ preventScroll: true });
      entry?.scrollIntoView({ block: "start" });
    } else {
      body.current?.scrollTo(0, 0);
    }
  }, [tab, target, query, searching]);

  const show = (next: HelpTab, id: string | null = null) => {
    setTab(next);
    setQuery("");
    setTarget(id);
    if (!id) body.current?.scrollTo(0, 0);
  };

  return (
    <Veil onClose={onClose}>
      <div className="sheet help" id="help-sheet" role="dialog" aria-modal="true" aria-labelledby="help-title"
        onKeyDown={(e) => {
          if (e.key !== "Escape" || e.nativeEvent.isComposing || e.keyCode === 229) return;
          e.preventDefault();
          e.stopPropagation();
          if (query) setQuery("");
          else if (!e.repeat) onClose();
        }}>
        <div className="settings-content help-content">
          <div className="help-tabs">
            <h2 id="help-title">도움말</h2>
            <input id="help-search" type="search" aria-label="도움말 검색" placeholder="검색" value={query}
              onChange={(e) => { setTarget(null); setQuery(e.target.value); }} />
            <div className="help-tab-list settings-tabs" role="group" aria-labelledby="help-title">
              {(Object.keys(HELP_TABS) as HelpTab[]).map((id) => (
                <button type="button" key={id} id={`help-tab-${id}`} aria-pressed={tab === id} onClick={() => show(id)}>{HELP_TABS[id]}</button>
              ))}
            </div>
            <button type="button" id="help-tour" onClick={onTour}>시작 가이드 다시 보기</button>
          </div>
          <div className="help-body md" id="help-body" data-tab={tab} ref={body} role="region"
            aria-labelledby={searching ? "help-search" : `help-tab-${tab}`}>
            {searching ? (
              results.length ? <ul className="help-results">
                {results.map((result) => (
                  <li key={result.id}>
                    <button type="button" onClick={() => show(result.tab, result.id)}>
                      <strong>{HELP_TABS[result.tab]} &gt; {result.title}</strong>
                      <span>{result.before}<mark>{result.match}</mark>{result.after}</span>
                    </button>
                  </li>
                ))}
              </ul> : <p role="status">결과 없음</p>
            ) : tab === "keys" ? (
              HELP_KEYS.map(({ group, rows }) => (
                <section className="help-keys" key={group}>
                  <h3 id={`${rows[0].id}-group`}>{group}</h3>
                  <table aria-labelledby={`${rows[0].id}-group`}>
                    <tbody>
                      {rows.map(({ label, keys, id }) => (
                        <tr key={id} id={id} tabIndex={-1}>
                          <th scope="row">{label}</th>
                          <td>{keys.map((chord, i) => (
                            <Fragment key={i}>
                              {i > 0 && <span className="help-key-or">또는</span>}
                              <span className="help-chord">{chord.map((key) => <kbd key={key}>{key}</kbd>)}</span>
                            </Fragment>
                          ))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))
            ) : tab === "faq" ? (
              HELP_FAQ.map(({ title, questions }) => (
                <section key={title}>
                  <h3>{title}</h3>
                  {questions.map(({ id, title, text }) => (
                    <details key={id} id={id}>
                      <summary>{title}<Glyph name="chevDown" size={18} /></summary>
                      <div className="help-doc"><Doc text={text} /></div>
                    </details>
                  ))}
                </section>
              ))
            ) : HELP_MANUAL[tab].map(({ id, level, title, text }) => {
              const Heading = level === 1 ? "h3" : "h4";
              return (
                <section className="help-doc" key={id}>
                  <Heading id={id} tabIndex={-1}>{title}</Heading>
                  <Doc text={text} />
                </section>
              );
            })}
          </div>
        </div>
        <div className="actions">
          <button type="button" id="help-close" className="primary" onClick={onClose}>닫기</button>
        </div>
      </div>
    </Veil>
  );
}

/** 말 아래의 버튼 줄: 답글, 복사, 남긴 시각. 평소에는 숨어 있다가 그 말에 포인터를 올리거나 키보드로 닿으면 보인다. */
function Acts({ id, at, onReply, onCopy }: { id: string; at: string; onReply?: () => void; onCopy: () => Promise<void> }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <div className="acts">
      {onReply && <button type="button" className="bare act" aria-label="답글" data-reply={id} onClick={onReply}>
        <Glyph name="reply" size={18} />
      </button>}
      <button type="button" className="bare act" aria-label="복사" data-copy={id} data-copied={copied || undefined} onClick={() => onCopy().then(() => setCopied(true))}>
        <Glyph name={copied ? "check" : "copy"} size={18} />
      </button>
      {clock(at, new Date(), true) && <time className="when" data-when={id} dateTime={at}>{clock(at, new Date(), true)}</time>}
    </div>
  );
}

/** 답글이 가리킨 말. 누르면 그 말로 간다. */
/** 그 말로 스크롤하고 잠깐 표시한다. 화면에 그 말이 없으면 false. */
function jump(id: string): boolean {
  const el = document.getElementById(`m-${id}`);
  if (!el) return false;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  // 다시 눌러도 표시되게 지웠다가 붙인다.
  el.classList.remove("flash");
  void el.offsetWidth;
  el.classList.add("flash");
  return true;
}

const SETTINGS_THEME_MODES: ThemeMode[] = ["system", ...THEME_IDS];
const SETTINGS_THEME_ICONS: Partial<Record<ThemeMode, GlyphName>> = { system: "monitor", light: "sun", dark: "moon" };
const MOD_KEY = ON_WINDOWS ? "Ctrl" : "⌘";

function RoomSettings({ backend }: { backend: Backend }) {
  const [folder, setFolder] = useState<{ path: string; defaultPath: string } | null>(null);
  const [roomMode, setRoomMode] = useState(() => parseRoomMode(localStorage.getItem(ROOM_MODE_KEY)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all([backend.baseFolder(), backend.baseFolderDefault()]).then(([path, defaultPath]) => {
      setFolder({ path, defaultPath });
    }).catch(() => setError("폴더를 확인하지 못했습니다."));
  }, [backend]);

  async function changeFolder(reset: boolean) {
    if (!folder || busy) return;
    setBusy(true);
    try {
      const path = reset ? null : await backend.pickFolder();
      if (!reset && path === null) return;
      if (path && hasHangul(path)) {
        setError("폴더 경로에는 한글을 쓸 수 없습니다.");
        return;
      }
      setFolder({ ...folder, path: await backend.setBaseFolder(path) });
      setError("");
    } catch {
      setError("폴더를 바꾸지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function pickMode(next: typeof roomMode) {
    if (next === "team") localStorage.removeItem(ROOM_MODE_KEY);
    else localStorage.setItem(ROOM_MODE_KEY, next);
    setRoomMode(next);
  }

  return (
    <>
      <section>
        <h3 id="settings-base-label">기본 폴더</h3>
        <p className="settings-desc">새 방을 만들 때 기본으로 쓰는 폴더입니다. 이미 만든 방은 옮기지 않습니다.</p>
        <div className="row settings-row">
          <output id="settings-base" className="box path" aria-labelledby="settings-base-label">{folder && (showPath(folder.path) || folder.path)}</output>
          <button type="button" id="settings-base-pick" disabled={!folder || busy} onClick={() => void changeFolder(false)}>바꾸기</button>
          <button type="button" id="settings-base-reset" disabled={!folder || busy || folder.path === folder.defaultPath} onClick={() => void changeFolder(true)}>기본값</button>
        </div>
        {(error || hasHangul(folder?.path ?? "")) && <p id="settings-base-error" className="fail" role="alert">{error || "폴더 경로에는 한글을 쓸 수 없습니다."}</p>}
      </section>
      <section>
        <h3 id="settings-mode-label">기본 방식</h3>
        <p className="settings-desc">새 방 화면을 열 때 먼저 선택되는 방식입니다.</p>
        <div className="views" role="group" aria-labelledby="settings-mode-label">
          <button type="button" id="settings-mode-team" aria-pressed={roomMode === "team"} onClick={() => pickMode("team")}>팀</button>
          <button type="button" id="settings-mode-solo" aria-pressed={roomMode === "solo"} onClick={() => pickMode("solo")}>1:1</button>
        </div>
      </section>
    </>
  );
}

function AllowSettings({ backend }: { backend: Backend }) {
  const [groups, setGroups] = useState<ReturnType<typeof groupAllows> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    backend.listAllAllows().then((rows) => setGroups(groupAllows(rows))).catch(() => setError("계속 허용 목록을 불러오지 못했습니다."));
  }, [backend]);

  async function revoke(roomId?: string, program?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (roomId !== undefined && program !== undefined) await backend.removeAllow(roomId, program);
      else await backend.clearAllows();
      setGroups(groupAllows(await backend.listAllAllows()));
    } catch {
      setError("계속 허용 목록을 갱신하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="row settings-allow-head">
        <div>
          <h3 id="allow-title">계속 허용</h3>
          <p className="settings-desc">확인 카드에서 계속 허용한 명령과 사이트입니다. 해제하면 다음부터 다시 묻습니다.</p>
        </div>
        <button type="button" id="allow-clear" disabled={busy || !groups?.length} onClick={() => void revoke()}>모두 해제</button>
      </div>
      {error && <p className="fail" role="alert">{error}</p>}
      <ul id="allow-list" aria-labelledby="allow-title">
        {groups?.map(({ roomId, topic, programs }) => (
          <li key={roomId} data-allow-room={roomId}>
            <h4>{topic}</h4>
            <ul>
              {programs.map((program) => (
                <li key={program} data-allow={program} className="row settings-allow-row">
                  <span>{allowLabel(program)}</span>
                  <button type="button" data-allow-remove={program} aria-label={`${topic}: ${allowLabel(program)} 해제`} disabled={busy} onClick={() => void revoke(roomId, program)}>해제</button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {groups?.length === 0 && <p id="allow-empty">없음</p>}
    </section>
  );
}

function ControlSettings({ backend }: { backend: Backend }) {
  const [status, setStatus] = useState<BrowserStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState({ text: "", failed: false });
  const confirmClear = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    backend.browserStatus().then(setStatus).catch(() => setLine({ text: "브라우저 설정을 불러오지 못했습니다.", failed: true }));
  }, [backend]);

  async function change(action: () => Promise<void>, failure: string, success = "") {
    setBusy(true);
    setLine({ text: "", failed: false });
    try {
      await action();
      setLine({ text: success, failed: false });
    } catch {
      setLine({ text: failure, failed: true });
    } finally {
      setBusy(false);
    }
  }
  const pick = (on?: boolean, app?: string) => change(async () => {
    setStatus(await backend.browserSet(on, app));
  }, "브라우저 설정을 저장하지 못했습니다.");
  const clear = () => {
    confirmClear.current?.close();
    void change(() => backend.browserClear(), "로그인 정보를 삭제하지 못했습니다.", "로그인 정보를 삭제했습니다.");
  };

  return (
    <>
      <section>
        <h3 id="settings-browser-title">브라우저</h3>
        <p className="settings-desc">AI가 웹 화면을 직접 열어 확인합니다.</p>
        <div className="views" role="group" aria-labelledby="settings-browser-title">
          <button type="button" id="settings-browser-on" aria-pressed={status?.on === true} disabled={!status || busy} onClick={() => void pick(true)}>켬</button>
          <button type="button" id="settings-browser-off" aria-pressed={status?.on === false} disabled={!status || busy} onClick={() => void pick(false)}>끔</button>
        </div>
        {status && (
          <div className="row settings-row settings-browser-row">
            {status.apps.length === 0 ? <>
              <span id="settings-browser-none">Chrome 또는 Edge가 필요합니다.</span>
              <button type="button" id="settings-browser-get" disabled={busy} onClick={() => void change(() => backend.browserDownloadOpen(), "Chrome 다운로드 페이지를 열지 못했습니다.")}>Chrome 받기</button>
            </> : <>
              {status.apps.length > 1 ? (
                <select aria-label="브라우저 선택" id="settings-browser-app" value={status.app ?? ""} disabled={busy} onChange={(e) => void pick(undefined, e.target.value)}>
                  {status.apps.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              ) : <span>{status.apps[0].name}</span>}
              <button type="button" id="settings-browser-open" disabled={!status.on || busy} onClick={() => void change(() => backend.browserOpen(), "브라우저를 열지 못했습니다.", "열었습니다.")}>창 열기</button>
            </>}
          </div>
        )}
        <p id="settings-browser-line" className={line.failed ? "fail" : undefined} role={line.failed ? "alert" : "status"}>{line.text}</p>
      </section>
      <section>
        <h3 id="settings-browser-login">로그인 정보</h3>
        <p className="settings-desc">AI용 창의 로그인 정보는 따로 저장됩니다.</p>
        <button type="button" id="settings-browser-clear" disabled={busy} onClick={() => confirmClear.current?.showModal()}>삭제</button>
        <dialog ref={confirmClear} id="settings-browser-confirm" className="sheet narrow" role="alertdialog" aria-labelledby="settings-browser-confirm-title" aria-describedby="settings-browser-confirm-effect" onKeyDown={(e) => e.stopPropagation()}>
          <h2 id="settings-browser-confirm-title">로그인 정보 삭제</h2>
          <p id="settings-browser-confirm-effect">삭제하면 다시 로그인해야 합니다.</p>
          <div className="actions">
            <button type="button" onClick={() => confirmClear.current?.close()}>취소</button>
            <button type="button" className="primary" onClick={clear}>삭제</button>
          </div>
        </dialog>
      </section>
    </>
  );
}

const AUTO_CHECK_LABELS: Record<AutoCheck, string> = {
  always: "실행할 때와 6시간마다", start: "실행할 때만", off: "안 함",
};

function Settings({ mode, onPick, onSize, onClose, onAuto, check, checkDisabled, updateLine, backend }: {
  onAuto: (auto: AutoCheck) => void; check: () => void; checkDisabled: boolean; updateLine: ReactNode; backend: Backend;
  mode: ThemeMode; onPick: (mode: ThemeMode) => void; onSize: (size: SizeId) => void; onClose: () => void;
}) {
  const [tab, setTab] = useState<keyof typeof SETTINGS_TABS>("theme");
  const [size, setSize] = useState(savedSize);
  const [sizeAtOpen, setSizeAtOpen] = useState(size);
  const [auto, setAuto] = useState(savedAuto);
  const [notify, setNotify] = useState(savedNotify);
  const [notifyLine, setNotifyLine] = useState<"idle" | "waiting" | "sending" | "sent" | "failed">("idle");
  const notifyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifyLifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const lifetime = new AbortController();
    notifyLifetime.current = lifetime;
    return () => {
      lifetime.abort();
      if (notifyTimer.current !== null) clearTimeout(notifyTimer.current);
      notifyTimer.current = null;
    };
  }, []);

  function pickNotify(enabled: boolean) {
    saveNotify(enabled);
    setNotify(enabled);
  }

  function testNotify() {
    const signal = notifyLifetime.current?.signal;
    if (!signal || notifyTimer.current !== null || notifyLine === "sending") return;
    setNotifyLine("waiting");
    notifyTimer.current = setTimeout(async () => {
      notifyTimer.current = null;
      setNotifyLine("sending");
      const sent = await backend.notify(TEST_NOTICE.title, TEST_NOTICE.body).then(() => true, () => false);
      if (!signal.aborted) setNotifyLine(sent ? "sent" : "failed");
    }, 5000);
  }

  useEffect(() => {
    const sync = (event: Event) => setSize((event as CustomEvent<SizeId>).detail);
    window.addEventListener(SIZE_EVENT, sync);
    return () => window.removeEventListener(SIZE_EVENT, sync);
  }, []);
  return (
    <Veil onClose={onClose}>
      <div id="settings-sheet" data-tab={tab} style={tab === "size" ? { "--settings-scale": sizeScale(size), "--settings-scale0": sizeScale(sizeAtOpen) } as CSSProperties : undefined} className="sheet settings" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="settings-content">
          <div className="settings-tabs" role="group" aria-labelledby="settings-title">
            <h2 id="settings-title">설정</h2>
            {(Object.keys(SETTINGS_TABS) as (keyof typeof SETTINGS_TABS)[]).map((id) => (
              <button type="button" key={id} data-tab={id} id={`settings-tab-${id}`} aria-pressed={tab === id} onClick={() => {
                if (id === "size" && tab !== id) setSizeAtOpen(size);
                setTab(id);
              }}>{SETTINGS_TABS[id]}</button>
            ))}
          </div>
          <div id="settings-body" key={tab} role="region" aria-labelledby={`settings-tab-${tab}`} tabIndex={tab === "privacy" ? 0 : undefined}>
            {tab === "theme" && (
              <section>
                <h3 id="settings-theme-title">테마</h3>
                <p className="settings-desc">화면 전체의 색 구성을 바꿉니다.</p>
                <ul id="settings-theme" role="radiogroup" aria-labelledby="settings-theme-title">
                  {SETTINGS_THEME_MODES.map((m) => {
                    const icon = SETTINGS_THEME_ICONS[m];
                    return (
                      <Fragment key={m}>
                        {(m === "light" || m === "dark") && <li role="separator" />}
                        <li role="none">
                          <button type="button" role="radio" aria-checked={m === mode} data-item={m} className={icon ? "theme-head" : "theme-sub"} onClick={() => onPick(m)}>
                            {icon && <Glyph name={icon} size={16} className="theme-icon" />}
                            {m === "system" ? SYSTEM_NAME : THEMES[m].name}
                            <Glyph name="check" size={18} className="theme-check" />
                          </button>
                        </li>
                      </Fragment>
                    );
                  })}
                </ul>
              </section>
            )}
            {tab === "size" && (
              <section>
                <h3 id="settings-size-title">글자 크기</h3>
                <p className="settings-desc">화면 전체의 글자 크기를 조절합니다.</p>
                <div className="size-stepper" role="group" aria-labelledby="settings-size-title">
                  <button type="button" id="size-down" aria-label="작게" title={`작게 (${MOD_KEY} -)`} disabled={size === SIZE_STEPS[0]} onClick={() => onSize(stepSize(size, "down"))}><Glyph name="minus" /></button>
                  <output id="size-now">{size}%</output>
                  <button type="button" id="size-up" aria-label="크게" title={`크게 (${MOD_KEY} +)`} disabled={size === SIZE_STEPS.at(-1)} onClick={() => onSize(stepSize(size, "up"))}><Glyph name="plus" /></button>
                  <button type="button" id="size-reset" title={`기본값 (${MOD_KEY} 0)`} disabled={size === 100} onClick={() => onSize(100)}>기본값</button>
                </div>
                <p id="size-preview">Agent Office 가나다 123</p>
              </section>
            )}
            {tab === "update" && (
              <>
                <section>
                  <h3>버전</h3>
                  <div className="row settings-row">
                    <span id="settings-version">v{__APP_VERSION__}</span>
                    <button type="button" id="settings-update-check" disabled={checkDisabled} onClick={check}>지금 확인</button>
                    {updateLine}
                  </div>
                </section>
                <section>
                  <h3><label htmlFor="settings-update-auto">자동 확인</label></h3>
                  <p className="settings-desc">새 버전이 있는지 자동으로 확인하는 주기를 정합니다.</p>
                  <select id="settings-update-auto" value={auto} onChange={(e) => {
                    const next = e.target.value as AutoCheck;
                    saveAuto(next);
                    setAuto(next);
                    onAuto(next);
                  }}>
                    {Object.entries(AUTO_CHECK_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </section>
              </>
            )}
            {tab === "newroom" && <RoomSettings backend={backend} />}
            {tab === "allow" && <AllowSettings backend={backend} />}
            {tab === "control" && <ControlSettings backend={backend} />}
            {tab === "privacy" && (
              <section>
                <h3 id="settings-privacy-title">개인정보 처리 방침 및 보안 안내</h3>
                <div id="settings-privacy" className="md">
                  <Markdown skipHtml components={{ h2: "h4", h3: "h5" }}>{privacy}</Markdown>
                </div>
              </section>
            )}
            {tab === "notify" && (
              <>
                <section>
                  <h3 id="settings-notify-label">작업 알림</h3>
                  <p className="settings-desc">창이 뒤에 있을 때 작업이 끝나거나 확인이 필요하면 알립니다.</p>
                  <div className="views" role="group" aria-labelledby="settings-notify-label">
                    <button type="button" id="settings-notify-on" aria-pressed={notify} onClick={() => pickNotify(true)}>켬</button>
                    <button type="button" id="settings-notify-off" aria-pressed={!notify} onClick={() => pickNotify(false)}>끔</button>
                  </div>
                </section>
                <section>
                  <h3>알림 확인</h3>
                  <p className="settings-desc">알림이 보이지 않으면 시스템 설정에서 Agent Office의 알림을 허용합니다.</p>
                  <div className="row settings-row">
                    <button type="button" id="settings-notify-test" disabled={notifyLine === "waiting" || notifyLine === "sending"} onClick={testNotify}>테스트 알림 보내기</button>
                    <button type="button" id="settings-notify-system" onClick={() => void backend.openNotifySettings().catch(() => {})}>시스템 설정 열기</button>
                  </div>
                  <p id="settings-notify-line" className={notifyLine === "failed" ? "fail" : undefined} role={notifyLine === "failed" ? "alert" : "status"}>
                    {notifyLine === "waiting" ? "5초 뒤에 보냅니다." : notifyLine === "sent" ? "보냈습니다." : notifyLine === "failed" ? "알림을 보내지 못했습니다." : ""}
                  </p>
                </section>
              </>
            )}
          </div>
        </div>
        <div className="actions">
          <button type="button" id="settings-close" className="primary" onClick={onClose}>닫기</button>
        </div>
      </div>
    </Veil>
  );
}

/** 대화 칸의 크기를 한 줄로. 크기가 바뀌었는지 볼 때 쓴다. */
const boxOf = (el: HTMLElement) => `${el.clientWidth}x${el.clientHeight}`;
/** 대화 칸의 위쪽 끝(top)에 걸친 첫 말과, 그 말의 머리가 위쪽 끝에서 떨어진 거리. 말은 위에서 아래로 놓이므로 반씩 좁혀 찾는다. */
function anchorOf(el: HTMLElement, top: number): { el: Element; off: number } | null {
  const kids = el.children;
  let lo = 0, hi = kids.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (kids[mid].getBoundingClientRect().bottom > top) hi = mid;
    else lo = mid + 1;
  }
  return lo < kids.length ? { el: kids[lo], off: kids[lo].getBoundingClientRect().top - top } : null;
}

type MenuItem = { label: string; icon: GlyphName; run: () => void; disabled?: boolean };
type MenuAt = { x: number; y: number; items: MenuItem[] };
/** 오른쪽 버튼 메뉴. 밖을 누르거나 Esc를 누르면 닫힌다. */
function Menu({ menu, onClose }: { menu: MenuAt; onClose: () => void }) {
  const box = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("pointerdown", out, true);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", onClose);
    return () => { window.removeEventListener("pointerdown", out, true); window.removeEventListener("keydown", key); window.removeEventListener("blur", onClose); };
  }, [onClose]);
  // 창 밖으로 나가지 않게 한다.
  const left = Math.min(menu.x, window.innerWidth - 236);
  const top = Math.max(8, Math.min(menu.y, window.innerHeight - menu.items.length * 44 - 16));
  return (
    <ul className="menu" id="menu" role="menu" ref={box} style={{ left, top }}>
      {menu.items.map((item) => (
        <li key={item.label} role="none">
          <button type="button" role="menuitem" className="with-icon" disabled={item.disabled} onClick={() => { onClose(); item.run(); }}><Glyph name={item.icon} size={18} />{item.label}</button>
        </li>
      ))}
    </ul>
  );
}

function Quote({ to }: { to: Message }) {
  return (
    <button type="button" className="quote" data-quote={to.id} onClick={() => jump(to.id)}>
      <b>{speaker(to)}</b>
      <span>{snippet(to)}</span>
    </button>
  );
}

/**
 * 대화 맵: 대화창 오른쪽 끝에 내 말마다 눈금 하나. 지금 보고 있는 자리의 눈금은 길고 진하다.
 * 눈금에 포인터를 올리거나 키보드로 닿으면 내 말 목록이 뜨고, 찾기로 거를 수 있다. 누르면 그 말로 간다.
 */
function ChatMap({ users, spot, onGo }: { users: Message[]; spot: number; onGo: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const rows = filterMap(users, query);
  const list = useRef<HTMLUListElement>(null);
  // 눈금의 띠는 대화 칸 안에 머문다. 칸의 높이를 재서 위아래로 32px씩 남긴 만큼만 쓴다. 분할이나 작은 창에서는 눈금을 덜 그린다.
  const nav = useRef<HTMLElement>(null);
  const [room, setRoom] = useState(MAP_TICKS * MAP_PITCH);
  useLayoutEffect(() => {
    const box = nav.current?.parentElement;
    if (!box) return;
    const fit = () => setRoom(Math.max(0, box.clientHeight - 64));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  const max = mapMax(room);
  // 눈금은 지금 위치 둘레의 max개만 그린다. 구간은 지금 위치가 끝에 가까워질 때만 따라 움직인다.
  const [was, setWas] = useState(0);
  const from = mapFrom(users.length, spot, was, max);
  if (from !== was) setWas(from);
  const ticks = users.slice(from, from + max);
  // 목록이 뜨면 지금 위치가 보이게 한다.
  const show = () => list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  const go = (id: string) => {
    onGo(id);
    (document.activeElement as HTMLElement | null)?.blur();
  };
  return (
    <nav className="map" id="map" ref={nav} aria-label="대화 맵" style={{ "--map-room": `${room}px` } as React.CSSProperties} onMouseEnter={show} onFocus={show} onKeyDown={(e) => { if (e.key === "Escape") (document.activeElement as HTMLElement | null)?.blur(); }}>
      <div className="map-list" id="map-list">
        <label className="map-find">
          <Glyph name="search" size={18} />
          <input id="map-find" aria-label="찾기" placeholder="찾기" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <ul ref={list}>
          {rows.map(({ n, m }) => (
            <li key={m.id}>
              <button type="button" data-map-row={m.id} aria-current={n - 1 === spot} onClick={() => go(m.id)}>
                <span className="n">{n}</span>
                <span className="text">{oneLine(m)}</span>
                <time>{clock(m.createdAt)}</time>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="ticks" style={{ height: ticks.length * MAP_PITCH }}>
        {ticks.map((m, k) => (
          <button key={m.id} type="button" className="tick" data-map={m.id} aria-label={`${from + k + 1}`} aria-current={from + k === spot} tabIndex={from + k === spot ? 0 : -1} onClick={() => go(m.id)} />
        ))}
      </div>
    </nav>
  );
}

function AiSays({ ai, role, text, attachments, note, took, id, acts, onMenu, working, blocked, cut }: { ai: Ai; role?: Role | null; text: string; attachments?: string[]; note?: string; took?: React.ReactNode; id?: string; acts?: React.ReactNode; onMenu?: (e: React.MouseEvent) => void; working?: boolean; blocked?: string | null; cut?: boolean | null }) {
  return (
    <div className="line theirs" data-role={role} id={id && `m-${id}`} onContextMenu={onMenu}>
      <div className="said">
        <div className="by">
          <Who ai={ai} />
          {role && <span className="role"><RoleIcon role={role} size={16} />{ROLE_NAME[role]}</span>}
          {working && <i className="dot s-working" />}
          {note && <span className="note">{note}</span>}
          {took}
          {/* 답이 끝나기 전에 끊겼다. 끊기기 전까지 나온 글만 남은 것이다. */}
          {cut && <span className="cut icon-label" data-cut={id}><Glyph name="alert" size={14} />끊김</span>}
        </div>
        {text && <Md text={text} />}
        {!!attachments?.length && <div className="chips">{attachments.map((f) => <Chip key={f} path={f} />)}</div>}
        {/* 그 턴에 막힌 것의 원문. 말에는 짧게만 쓰게 했으므로 원인을 찾을 때 연다. 확인 카드의 "자세히"와 같은 예외다. */}
        {blocked && (
          <details className="blocked" data-blocked={id}>
            <summary>막힌 것</summary>
            <pre>{blocked}</pre>
          </details>
        )}
        {acts}
      </div>
    </div>
  );
}

function AiList({ statuses, action, busy }: { statuses: Partial<Statuses>; action?: (ai: Ai, status: AiStatus) => React.ReactNode; busy?: Partial<Record<Ai, string>> }) {
  return (
    <ul className="ais">
      {AIS.map((ai) => {
        const status = statuses?.[ai];
        return (
          <li key={ai} data-ai={ai} data-status={status ?? ""}>
            <Who ai={ai} off={status !== "ok"} />
            <span className="row">
              <span className={"status " + (status ?? "")}>{busy?.[ai] ?? (status ? STATUS_NAME[status] : "확인 중")}</span>
              {status && action?.(ai, status)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * 다른 방 실행 칩: 지금 보는 방 말고 일하는 방이 있으면 "다른 방 2개 실행 중". 누르면 방 목록(방, AI와 역할, 흐른 시간)이 뜨고, 누르면 그 방으로 간다.
 * 다른 방의 일이 끝나면 잠깐 "방: 완료"(또는 받지 못한 까닭)를 보이고, 누르면 그 방으로 간다.
 */
function Others({ running, done, onGo }: { running: { room: Room; live: Live }[]; done: { room: Room; problem: Problem | null } | null; onGo: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", out, true);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", out, true); window.removeEventListener("keydown", key); };
  }, [open]);
  const go = (id: string) => { setOpen(false); onGo(id); };
  const { head, tail } = othersBrief(running.length);
  return (
    <div className="others" ref={box}>
      {open && running.length > 0 && (
        <ul className="others-list" id="others-list">
          {running.map(({ room, live }) => (
            <li key={room.id}>
              <button type="button" data-other={room.id} onClick={() => go(room.id)}>
                <b>{room.topic}</b>
                <span className="row">
                  <Who ai={live.ai} />
                  {room.mode !== "solo" && <span className="role"><RoleIcon role={live.role} size={16} />{ROLE_NAME[live.role]}</span>}
                  <Elapsed since={live.began} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {running.length > 0 ? (
        <button type="button" className="chip-run" id="others" aria-expanded={open} onClick={() => setOpen(!open)}>
          <i className="dot s-working" />{head}<span className="tail">{tail}</span>
        </button>
      ) : done && (
        <button type="button" className="chip-run" id="others" data-done={done.room.id} onClick={() => go(done.room.id)}>
          <Glyph name={done.problem ? "alert" : "check"} size={16} className={done.problem ? "warn" : "ok"} />
          <b>{done.room.topic}</b>: {done.problem ? PROBLEM_NAME[done.problem] : "완료"}
        </button>
      )}
    </div>
  );
}

/**
 * 일하는 동안 보낸 말. 입력칸 위에 차례로 쌓이고, 앞의 일이 끝나면 하나씩 보내진다.
 * 먼저 보내기, 수정(연필: 쌓인 데서 빼서 입력칸으로 돌려놓는다), 삭제(휴지통).
 */
/** 차례를 기다리는 작업. 맡을 역할과 맡긴 일의 첫 줄. 누르면 맡긴 일 전체를 펼친다. */
function JobList({ items, onDelete }: { items: Waiting[]; onDelete: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ol className="queue jobs" id="jobs">
      {items.map((j, i) => (
        <li key={j.id} data-job={j.id} data-to={j.to}>
          <span className="n">{i + 1}</span>
          <span className="role">{j.to === "run" ? <Glyph name="terminal" size={16} /> : <RoleIcon role={j.to} size={16} />}{j.label}</span>
          <button type="button" className="text" aria-expanded={open === j.id} onClick={() => setOpen(open === j.id ? null : j.id)}>
            {open === j.id ? j.task.trim() : j.task.replace(/\s+/g, " ").trim()}
          </button>
          <button type="button" className="icon bare-icon" data-unjob={j.id} aria-label="삭제" title="삭제" onClick={() => onDelete(j.id)}>
            <Glyph name="trash" size={20} />
          </button>
        </li>
      ))}
    </ol>
  );
}

function QueueList({ items, onNow, onEdit, onDelete }: { items: Queued[]; onNow: (id: string) => void; onEdit: (id: string) => void; onDelete: (id: string) => void }) {
  return (
    <ol className="queue" id="queue">
      {items.map((q, i) => (
        <li key={q.id} data-queued={q.id} data-next={q.next || undefined}>
          <span className="n">{i + 1}</span>
          <span className="text">{q.body.replace(/\s+/g, " ").trim() || q.attachments.map(fileName).join(", ")}</span>
          {q.body && q.attachments.length > 0 && <span className="files">파일 {q.attachments.length}개</span>}
          {q.next ? <span className="soon">다음 차례</span> : <button type="button" className="icon bare-icon" data-now={q.id} aria-label="먼저 보내기" title="먼저 보내기" onClick={() => onNow(q.id)}><Glyph name="toFront" /></button>}
          <button type="button" className="icon bare-icon" data-edit={q.id} aria-label="수정" title="수정" onClick={() => onEdit(q.id)}>
            <Glyph name="pencil" size={20} />
          </button>
          <button type="button" className="icon bare-icon" data-unqueue={q.id} aria-label="삭제" title="삭제" onClick={() => onDelete(q.id)}>
            <Glyph name="trash" size={20} />
          </button>
        </li>
      ))}
    </ol>
  );
}

type UsageMap = Partial<Record<Ai, Usage | null>>;
function Bar({ ai, used }: { ai: Ai; used: number }) {
  return <span className="track"><span className={"fill " + ai} data-level={level(used) || undefined} style={{ width: `${Math.min(100, Math.max(0, used))}%` }} /></span>;
}

/**
 * "내 AI" 칸: AI마다 이름과, 연결됐으면 가장 많이 쓴 한도의 막대(%와 초기화까지). 연결되지 않았으면 상태.
 * 연결된 AI는 사용량을 열고, 연결이 필요한 AI는 AI 연결을 연다.
 */
function MyAis({ statuses, usage, open, onOpen, onManage }: { statuses: Partial<Statuses>; usage: UsageMap; open: boolean; onOpen: () => void; onManage: () => void }) {
  const firstConnected = AIS.find((ai) => statuses[ai] === "ok");
  return (
    <div className="usage-sum">
      {AIS.map((ai) => {
        const status = statuses[ai];
        const u = usage[ai];
        const top = status === "ok" ? topWindow(u) : null;
        const checking = !status || (status === "ok" && u === undefined);
        const text = checking ? "확인 중" : STATUS_NAME[status];
        return (
          <button key={ai} type="button" className="ai-row" id={ai === firstConnected ? "usage-open" : undefined}
            data-ai={ai} data-status={status ?? ""} data-used={top?.used}
            aria-label={`${AI_NAME[ai]} ${status === "ok" ? "사용량" : text}`}
            aria-haspopup="dialog" aria-expanded={status === "ok" ? open : undefined} disabled={!status}
            onClick={status === "ok" ? onOpen : onManage}>
            <span className="row1">
              <Who ai={ai} off={status !== "ok"} />
              {top ? <span className={"pct " + level(top.used)}>{pct(top.used)}</span> : <span className={"status " + (checking ? "" : status)}>{text}</span>}
            </span>
            {top && <Bar ai={ai} used={top.used} />}
            {top && <span className="sub"><span>{top.label}</span><span>{untilReset(top.resetsAt)}</span></span>}
          </button>
        );
      })}
    </div>
  );
}

/** 사용량 창: AI마다 플랜, 모든 한도의 막대와 초기화까지, 크레딧. "내 AI" 칸 옆에 붙어 뜬다. 밖을 누르거나 Esc로 닫힌다. */
function UsagePop({ statuses, usage, reading, at, onRefresh, onClose, onLogin }: { statuses: Partial<Statuses>; usage: UsageMap; reading: boolean; at: number | null; onRefresh: () => void; onClose: () => void; onLogin: (ai: Ai) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const out = (e: Event) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !(t instanceof Element && t.closest("#my-ais .usage-sum, #rail-ais .usage-sum"))) onClose();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("pointerdown", out, true);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", out, true); window.removeEventListener("keydown", key); };
  }, [onClose]);
  return (
    <div className="pop" id="usage-pop" role="dialog" aria-label="사용량" ref={box}>
      <div className="row between">
        <div className="pop-title">
          <h2>사용량</h2>
          {/* 읽는 동안은 "확인 중", 다 읽으면 그 시각. 새로 고침이 됐는지 여기서 보인다. */}
          <span id="usage-at" data-reading={reading || undefined}>{reading ? "확인 중" : at ? `${clock(new Date(at).toISOString())} 기준` : ""}</span>
        </div>
        <div className="row">
          <button type="button" className="icon bare-icon" id="usage-refresh" aria-label="새로 고침" aria-busy={reading} disabled={reading} onClick={onRefresh}><Glyph name="refresh" /></button>
          <button type="button" className="icon bare-icon" id="usage-close" aria-label="닫기" onClick={onClose}><Glyph name="x" /></button>
        </div>
      </div>
      {AIS.map((ai) => {
        const status = statuses[ai];
        const u = usage[ai];
        return (
          <section key={ai} className="sec" data-usage={ai}>
            <span className="who-line"><Who ai={ai} off={status !== "ok"} />{status === "ok" && u?.plan && <span className="plan">: {u.plan}</span>}</span>
            {status !== "ok" ? <div className="row">
                <span className={"status " + (status ?? "")}>{status ? STATUS_NAME[status] : "확인 중"}</span>
                {status === "login" && LOGIN[ai] && <button type="button" className="small" onClick={() => onLogin(ai)}>로그인</button>}
              </div>
              : u === undefined ? <span className="status">확인 중</span>
              : u === null ? <span className="status">사용량을 읽지 못했습니다.</span>
              : (
                <>
                  {u.windows.map((w) => (
                    <div key={w.label} className="wr" data-window={w.label}>
                      <span>{w.label}</span>
                      <Bar ai={ai} used={w.used} />
                      <span className={"pct " + level(w.used)}>{pct(w.used)}</span>
                      <span className="reset">{untilReset(w.resetsAt)}</span>
                    </div>
                  ))}
                  {u.credits && <div className="wr credits"><span>크레딧</span><span className="pct">{u.credits}</span></div>}
                </>
              )}
          </section>
        );
      })}
    </div>
  );
}

function AiSetup({ backend, statuses, onFind, onLoggedIn, onClose, focusLogin }: { backend: Backend; statuses: Partial<Statuses>; onFind: () => Promise<Statuses>; onLoggedIn: (ai: Ai) => void; onClose: () => void; focusLogin: Ai | null }) {
  // 로그인하는 중인 AI와 그 실행. 브라우저에서 허용하면 명령이 스스로 끝난다.
  const [login, setLogin] = useState<{ ai: Ai; runId: string; url?: string } | null>(null);
  const [loginFailed, setLoginFailed] = useState(false);
  const [verifying, setVerifying] = useState(false);
  // 인증 코드를 받는 중인 로그인(제미나이). 코드를 넣으면 그 실행의 입력으로 넘긴다.
  const [ask, setAsk] = useState<{ ai: Ai; runId: string; url: string } | null>(null);
  // 설치 중인 AI. 앱이 공식 설치 스크립트를 돌린다.
  const [installing, setInstalling] = useState<{ ai: Ai; runId: string } | null>(null);
  // 앱 안의 설치가 실패한 AI. 같은 명령을 사용자가 돌리는 방법을 보인다.
  const [guide, setGuide] = useState<Ai | null>(null);
  async function install(ai: Ai) {
    const runId = `install-${crypto.randomUUID()}`;
    setInstalling({ ai, runId });
    setGuide(null);
    const { cmd, args } = installCommand(ai, ON_WINDOWS);
    let ok = true;
    try {
      await backend.runCli({ runId, cmd, args, prompt: "" }, () => {});
    } catch {
      ok = false;
    }
    setInstalling(null);
    const found = await onFind();
    if (!ok || found?.[ai] === "missing") setGuide(ai);
  }
  async function start(ai: Ai) {
    const runId = `login-${crypto.randomUUID()}`;
    setLogin({ ai, runId });
    setLoginFailed(false);
    const code = !!LOGIN_CODE[ai];
    let cancelled = false;
    let opened = false;
    try {
      await backend.runCli({ runId, cmd: AI_CMD[ai], args: LOGIN[ai]!, prompt: "", keepStdin: code || ai === "claude", streamStderr: true }, (line) => {
        const url = !opened ? loginUrl(line, ai) : null;
        if (!url) return;
        opened = true;
        if (code) setAsk({ ai, runId, url });
        else setLogin({ ai, runId, url });
      });
    } catch (error) {
      cancelled = String(error) === "cancelled";
    }
    setAsk(null);
    setLogin(null);
    if (cancelled) return;
    setVerifying(true);
    try {
      const found = await onFind();
      if (found[ai] === "ok") onLoggedIn(ai);
      else setLoginFailed(true);
    } catch {
      setLoginFailed(true);
    } finally {
      setVerifying(false);
    }
  }
  function openBrowser(active: { ai: Ai; runId: string; url: string }) {
    // 클로드가 출력한 대체 주소는 code=true일 때 인증 코드를 돌려준다.
    if (active.ai === "claude" && new URL(active.url).searchParams.get("code") === "true") setAsk(active);
    void backend.openLoginUrl(active.url).catch(() => {});
  }
  const button = (ai: Ai, status: AiStatus) => {
    const url = login?.url;
    if (login?.ai === ai) return <>
      {url && <button type="button" className="small with-icon" data-login-open={ai} onClick={() => openBrowser({ ...login, url })}><Glyph name="external" size={18} />브라우저 열기</button>}
      <button type="button" className="small" data-login-cancel={ai} onClick={() => backend.cancel(login.runId)}>취소</button>
    </>;
    if (status === "login" && LOGIN[ai]) return <button type="button" className="small" data-login={ai} autoFocus={focusLogin === ai} disabled={!!login || verifying} onClick={() => start(ai)}>로그인</button>;
    // 연결됨이어도 저장된 로그인이 실제로는 쓸 수 없는 경우가 있다(상태 확인은 로그인 정보가 있는지만 본다). 다시 로그인할 길을 둔다.
    if (status === "ok" && LOGIN[ai]) return <button type="button" className="small" data-relogin={ai} disabled={!!login || verifying} onClick={() => start(ai)}>다시 로그인</button>;
    if (installing?.ai === ai) return <button type="button" className="small" data-install-cancel={ai} onClick={() => backend.cancel(installing.runId)}>취소</button>;
    if (status === "missing") return <button type="button" className="small" data-install={ai} disabled={!!installing || !!login} onClick={() => install(ai)}>설치</button>;
    return null;
  };
  const close = () => {
    if (login) void backend.cancel(login.runId);
    onClose();
  };
  return (
    <>
    <Veil onClose={close}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="ai-setup-title" onKeyDown={(e) => e.key === "Escape" && close()}>
        <h2 id="ai-setup-title">AI 연결</h2>
        <div id="ai-setup"><AiList statuses={statuses} action={button} busy={installing ? { [installing.ai]: "설치 중" } : undefined} /></div>
        {loginFailed && <p className="fail login-fail" role="alert">로그인을 완료하지 못했습니다.</p>}
        {guide && statuses?.[guide] === "missing" && (
          <ol className="guide" id="ai-guide">
            {installSteps(guide, ON_WINDOWS).map((step) => (
              <li key={step.text}>{step.text}{step.code && <pre>{step.code}</pre>}</li>
            ))}
          </ol>
        )}
        <div className="actions spread">
          <button className="with-icon" type="button" id="ai-find" onClick={onFind} disabled={AIS.some((ai) => !statuses[ai])}><Glyph name="refresh" size={18} />다시 찾기</button>
          <button type="button" id="ai-close" className="primary" autoFocus={!focusLogin} onClick={close}>닫기</button>
        </div>
      </div>
    </Veil>
    {ask && <LoginCode backend={backend} ai={ask.ai} onOpen={() => backend.openLoginUrl(ask.url).catch(() => {})} onSubmit={(code) => backend.cliInput(ask.runId, code)} onCancel={() => backend.cancel(ask.runId)} />}
    </>
  );
}

/** 인증 코드 창. 브라우저에서 로그인을 마치면 나오는 코드를 받는다. 입력은 가려서 보이고 어디에도 남기지 않는다. */
function LoginCode({ backend, ai, onOpen, onSubmit, onCancel }: { backend: Backend; ai: Ai; onOpen: () => void; onSubmit: (code: string) => Promise<void>; onCancel: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  // 브라우저가 앞으로 나와 이 창이 가려진다. 작업 표시줄(맥은 Dock) 아이콘으로 돌아올 곳만 알린다.
  // 코드는 사용자가 직접 붙여 넣는다. 클립보드에는 예전 코드가 남아 있을 수 있어 앱이 읽어 채우지 않는다.
  useEffect(() => { void backend.requestAttention(); }, [backend]);
  async function submit() {
    if (!code.trim() || busy) return;
    setBusy(true);
    try {
      await onSubmit(code.trim());
    } catch {
      setBusy(false);
    }
  }
  return (
    <Veil>
      <form
        className="sheet narrow"
        id="login-code"
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-code-title"
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}
      >
        <h2 id="login-code-title">{AI_NAME[ai]} 로그인</h2>
        <label className="field">
          <span>인증 코드</span>
          <input id="login-code-input" type="password" autoFocus autoComplete="off" spellCheck={false} disabled={busy} value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        <div className="actions">
          <button type="button" id="login-code-open" className="push with-icon" onClick={onOpen}><Glyph name="external" size={18} />브라우저 열기</button>
          <button type="button" id="login-code-cancel" onClick={onCancel}>취소</button>
          <button type="submit" id="login-code-ok" className="primary" disabled={!code.trim() || busy}>확인</button>
        </div>
      </form>
    </Veil>
  );
}

/** 접힘 상태 하나. 누를 때만 바뀌고, 이 기기에 남는다. */
function useFold(key: string): [boolean, () => void, (f: boolean) => void] {
  const [folded, setFolded] = useState(() => { try { return localStorage.getItem(key) === "1"; } catch { return false; } });
  const set = (f: boolean) => { try { localStorage.setItem(key, f ? "1" : "0"); } catch { /* 남기지 못해도 이번 실행에서는 바뀐다. */ } setFolded(f); };
  const toggle = () => set(!folded);
  return [folded, toggle, set];
}

function useWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const read = () => setWidth(window.innerWidth);
    // 웹뷰 배율 변경은 resize가 오지 않을 수 있어 기준 너비의 미디어 질의도 듣는다.
    const queries = [colMin(false, false), colMin(false, true), colMin(true, false), colMin(true, true)].map((n) => window.matchMedia(`(min-width: ${n}px)`));
    const viewport = new ResizeObserver(read);
    viewport.observe(document.documentElement);
    window.addEventListener("resize", read);
    queries.forEach((q) => q.addEventListener("change", read));
    return () => {
      viewport.disconnect();
      window.removeEventListener("resize", read);
      queries.forEach((q) => q.removeEventListener("change", read));
    };
  }, []);
  return width;
}

export default function App({ backend }: { backend: Backend }) {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  // 읽어 온 말과 카드. 방을 바꾼 직후에는 앞 방의 것이 잠깐 남아 있을 수 있어, 화면에는 지금 방의 것만 보인다.
  const [loaded, setMessages] = useState<Message[]>([]);
  // 이 방에서 이어가는 대화들의 크기. 팀장의 원그래프에 쓴다.
  const [talkUsage, setTalkUsage] = useState<SessionUsage[]>([]);
  const messages = useMemo(() => loaded.filter((m) => m.roomId === currentId), [loaded, currentId]);
  // 답글로 가리킨 말. 보내거나 방을 바꾸면 비운다.
  const [reply, setReply] = useState<Message | null>(null);
  // 쌓인 말을 고치려고 입력칸으로 돌려놓은 것. n이 바뀔 때마다 입력칸이 받는다.
  const [pull, setPull] = useState<{ n: number; body: string; files: string[] }>({ n: 0, body: "", files: [] });
  // AI마다 확인이 끝나는 대로 채운다. 제미나이는 5초 남짓 걸려 다른 AI를 기다리게 하지 않는다.
  const [checked, setStatuses] = useState<Partial<Statuses>>({});
  // 대화가 로그인 실패로 끝난 AI. 상태 확인은 저장된 로그인이 있는지만 봐서 "연결됨"으로 나올 수 있다.
  // 다시 로그인할 때까지 "로그인 필요"로 보여, AI 연결 창에 로그인 버튼이 나오게 한다.
  const [authBad, setAuthBad] = useState<Ai[]>([]);
  const statuses = useMemo<Partial<Statuses>>(() => ({ ...checked, ...Object.fromEntries(authBad.filter((ai) => checked[ai]).map((ai) => [ai, "login" as AiStatus])) }), [checked, authBad]);
  const findRun = useRef(0);
  const [sheet, setSheet] = useState<"room" | "ai" | "roles" | "solo" | "toteam" | "delete" | "help" | "settings" | null>(null);
  const [initialTour] = useState(() => {
    try {
      return { saved: readTour(), keys: Object.keys(localStorage) };
    } catch {
      return null;
    }
  });
  const [welcome, setWelcome] = useState(false);
  const [connectionChecked, setConnectionChecked] = useState(false);
  const [tour, setTour] = useState<"first" | "replay" | null>(null);
  const seedingTour = useRef(false);
  const [, redraw] = useState(0);
  // 대화 화면과 오피스 화면.
  const [view, setView] = useState<"chat" | "office">("chat");
  // 방의 가운데에 보이는 것(대화, 터미널)과 지금 방의 터미널.
  const room = rooms?.find((r) => r.id === currentId) ?? null;
  const sample = room?.kind === "sample";
  const [chosenPane, setPane] = useState<Pane>("talk");
  const pane = sample ? "talk" : chosenPane;
  const [terms, setTerms] = useState<TermInfo[]>([]);
  const loadTermsFor = (roomId: string) => backend.listTerms(roomId).then((list) => roomId === current.current && setTerms(list)).catch(() => {});
  // 창 위로 파일을 끌고 들어온 동안에는 대화 영역 전체가 놓는 곳이 된다.
  const [dragging, setDragging] = useState(false);
  const [allCards, setCards] = useState<Confirm[]>([]);
  const cards = useMemo(() => allCards.filter((c) => c.roomId === currentId), [allCards, currentId]);
  // 각 AI에서 고를 수 있는 모델. 한 번만 묻는다. 대화를 띄울 때의 추천과 역할 화면이 같은 목록을 쓴다.
  // 목록은 앱을 켤 때, 역할을 고르는 창을 열 때, 고른 모델이 거절됐을 때 다시 읽는다. 로그인하거나 다시 찾을 때, 다른 곳에 다녀와 앱으로 돌아왔을 때도
  // 다시 읽는다(아래 accountsChanged). 플랜이 바뀌어도 앱을 다시 켜지 않고 맞춰진다. AI를 부르지 않는다.
  const [catalog, setCatalog] = useState<Catalog>(EMPTY);
  const catalogNow = useRef<Promise<Catalog> | null>(null);
  /** 마지막으로 화면에 반영한 목록. 다시 읽은 목록과 견주어 계정이 바뀐 AI를 안다. */
  const catalogShown = useRef<Catalog>(EMPTY);
  const reloadCatalog = useCallback(() => {
    const p = loadCatalog(backend).catch(() => EMPTY);
    catalogNow.current = p;
    // 늦게 온 앞의 답이 새 답을 덮지 않게 한다.
    void p.then((c) => { if (catalogNow.current === p) { catalogShown.current = c; setCatalog(c); } });
    return p;
  }, [backend]);
  // 대화가 첫 말부터 같은 목록을 쓰도록, 그리기 전에 읽기 시작한다.
  if (!catalogNow.current) reloadCatalog();
  useEffect(() => { if (sheet === "room" || sheet === "roles" || sheet === "solo" || sheet === "toteam") void reloadCatalog(); }, [sheet, reloadCatalog]);
  const log = useRef<HTMLDivElement | null>(null);
  /** 대화 칸의 크기(마지막으로 자리를 맞춘 때의 것)와 그 크기를 지켜보는 것. */
  const box = useRef("");
  const watch = useRef<ResizeObserver | null>(null);
  // 방마다 마지막으로 보던 자리. 오피스에 다녀오거나 방을 바꿨다 돌아와도 그 자리로 간다. end면 맨 아래에 있었다.
  const spots = useRef(new Map<string, { top: number; end: boolean }>());
  // 방마다 입력칸에 쓰다 만 것.
  const drafts = useRef(new Map<string, Draft>());
  // 맨 아래에 있는 동안만 새 글을 따라 내려간다. 위로 올려 읽는 중이면 자리를 지킨다.
  const stick = useRef(true);
  const [atEnd, setAtEnd] = useState(true);
  // 대화 맵에서 지금 위치인 내 말의 차례.
  const [spot, setSpot] = useState(0);
  // 방마다 마지막으로 본 말의 순번. 대화 화면에 그 방이 떠 있는 동안 늘어난다.
  const seen = useRef(new Map<string, number>());
  // 방(또는 대화 화면)에 들어온 때 그 방의 seen. 그 뒤에 온 AI의 말 앞에 "새 메시지" 선을 긋는다.
  // 터미널만 보는 동안에는 대화가 화면에서 빠진다. 오피스에 가 있는 것과 같다.
  const entryKey = view === "chat" && pane !== "term" && currentId ? currentId : "";
  const [entry, setEntry] = useState<{ key: string; seen: number | null }>({ key: "", seen: null });
  if (entry.key !== entryKey) setEntry({ key: entryKey, seen: entryKey ? (seen.current.get(entryKey) ?? null) : null });
  // 들어온 뒤 말이 뜨면 자리를 한 번 맞춘다.
  const entering = useRef(true);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  // 접어 둔 것은 이 기기에 남긴다: 오른쪽의 오피스와 역할 묶음, 왼쪽의 내 AI.
  const [sideRailed, toggleSide, setSideRailed] = useFold("office.side.rail");
  const [aisFolded, toggleAis] = useFold("office.ais.folded");
  // 오른쪽 칸을 옆으로 접은 것. 접으면 좁은 띠(역할의 그림과 상태 점, 카드의 수)만 남고 대화 칸이 넓어진다.
  const [railed, toggleRail, setRailed] = useFold("office.info.rail");
  const width = useWidth();
  // 테마: 시스템을 따르거나 색 구성 하나로 고정한다. 창의 제목줄도 그 구성의 밝기에 맞춘다.
  const [mode, setModeState] = useState<ThemeMode>(savedMode);
  useEffect(() => { void backend.setWindowTheme(mode === "system" ? null : THEMES[mode].kind).catch(() => {}); }, [backend, mode]);
  const pickTheme = useCallback((m: ThemeMode) => { setMode(m); setModeState(m); }, []);
  const closeMenu = useCallback(() => setMenu(null), []);
  // 삭제를 물을 방. 방 머리의 삭제는 지금 방을, 방 목록의 오른쪽 버튼 메뉴는 누른 방을 가리킨다.
  const [doomedId, setDoomedId] = useState<string | null>(null);
  const doomed = rooms?.find((r) => r.id === doomedId) ?? null;
  const askDelete = (id: string) => { setDoomedId(id); setSheet("delete"); };
  const openMenu = (e: React.MouseEvent, items: MenuItem[]) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items }); };
  // 글에서 가리킨 다른 방의 말. 아이디(앞 여덟 글자)로 찾아 둔다. 없으면 null.
  const [found, setFound] = useState<Record<string, Message | null>>({});
  // 다른 방의 말로 가려고 방을 바꾼 경우, 그 방의 말이 뜬 뒤에 갈 말.
  const pending = useRef<string | null>(null);
  const current = useRef<string | null>(null);
  current.current = currentId;

  const noticeRooms = useRef(rooms);
  noticeRooms.current = rooms;
  useEffect(() => backend.onNoticeOpen((id) => {
    if (id && noticeRooms.current?.some((r) => r.id === id)) setCurrentId(id);
  }), [backend]);

  const talk = useMemo(
    () => {
      const engine = createTalk(backend, (roomId, what) => {
        if (what === "settled") {
          if (!shouldNotify(savedNotify(), document.hasFocus())) return;
          const room = noticeRooms.current?.find((r) => r.id === roomId);
          const ended = engine.ended(roomId);
          if (room && ended) {
            const { title, body } = noticeText(room.topic, ended);
            void backend.notify(title, body, roomId).catch(() => {});
          }
          return;
        }
        if (what === "live") return redraw((n) => n + 1);
        if (what === "terms") return void (roomId === current.current && loadTermsFor(roomId));
        if (what === "models") return void reloadCatalog();
        if (what === "usage") {
          if (roomId === current.current) backend.listUsage(roomId).then((list) => roomId === current.current && setTalkUsage(list));
          return;
        }
        backend.listRooms().then(setRooms);
        if (roomId !== current.current) return;
        backend.listMessages(roomId).then((list) => roomId === current.current && setMessages(list));
        backend.listConfirms(roomId).then((list) => roomId === current.current && setCards(list));
      }, () => catalogNow.current ?? Promise.resolve(EMPTY));
      return engine;
    },
    [backend, reloadCatalog],
  );

  // 사용량. 아직 읽지 않은 AI는 없고(undefined), 읽지 못하면 null이다. 다시 읽는 동안에는 앞의 값을 그대로 보인다.
  const [usage, setUsage] = useState<UsageMap>({});
  // 마지막으로 다 읽은 때. 사용량 창 머리에 "오후 4:12 기준"으로 보인다.
  const [usageAt, setUsageAt] = useState<number | null>(null);
  const [reading, setReading] = useState<Ai[]>([]);
  const readingNow = useRef(new Set<Ai>());
  const [usageOpen, setUsageOpen] = useState(false);
  const [focusLogin, setFocusLogin] = useState<Ai | null>(null);
  const closeUsage = useCallback(() => setUsageOpen(false), []);
  const openAiSetup = (ai: Ai | null = null) => {
    closeUsage();
    setFocusLogin(ai);
    setSheet("ai");
  };
  const refreshUsage = useCallback((ais: Ai[]) => {
    for (const ai of ais) {
      if (readingNow.current.has(ai)) continue;
      readingNow.current.add(ai);
      setReading([...readingNow.current]);
      readUsage(backend, ai)
        .catch(() => null)
        .then((u) => setUsage((prev) => ({ ...prev, [ai]: u })))
        .finally(() => {
          readingNow.current.delete(ai);
          setReading([...readingNow.current]);
          if (readingNow.current.size === 0) setUsageAt(Date.now());
        });
    }
  }, [backend]);

  /** 마지막으로 로그인 상태를 확인한 때. 앱으로 돌아올 때마다 확인하지 않도록 간격을 둔다. */
  const checkedAt = useRef(0);
  const find = useCallback(() => {
    const run = ++findRun.current;
    checkedAt.current = Date.now();
    setStatuses({});
    return checkAll(backend, (ai, status) => run === findRun.current && setStatuses((prev) => ({ ...prev, [ai]: status })));
  }, [backend]);
  // 계정이 바뀌었을 수 있을 때(로그인, 다시 찾기, 앱으로 돌아옴) 모델 목록을 다시 읽는다. 유료에서 무료로 바꿔 로그인하면 고를 수 있는 모델과 한도가 달라진다.
  // 사용량은 all이면 연결된 AI 모두, 아니면 목록이나 연결 상태가 달라진 AI만 다시 읽는다. AI를 부르지 않는다.
  const accountsChanged = useCallback(async (found: Partial<Statuses>, before: Partial<Statuses>, all: boolean) => {
    const was = catalogShown.current;
    const now = await reloadCatalog();
    const moved = changedAis(was, now);
    refreshUsage(AIS.filter((ai) => found[ai] === "ok" && (all || moved.includes(ai) || before[ai] !== "ok")));
  }, [reloadCatalog, refreshUsage]);
  /** 다시 찾기와 로그인 뒤. 상태를 처음부터 다시 확인하고 계정에 딸린 것을 다시 읽는다. */
  const findAgain = useCallback(async () => {
    const found = await find();
    void accountsChanged(found, found, true);
    return found;
  }, [find, accountsChanged]);
  // 다른 곳(터미널, 공식 앱, 브라우저)에서 로그인하거나 계정을 바꾸고 돌아오면 맞춘다. 화면을 비우지 않고 조용히 확인한다. 15초 안에 다시 확인하지 않는다.
  const checkedNow = useRef(checked);
  checkedNow.current = checked;
  useEffect(() => {
    const back = () => {
      if (Date.now() - checkedAt.current < 15000) return;
      checkedAt.current = Date.now();
      const run = ++findRun.current;
      const before = checkedNow.current;
      void checkAll(backend).then((found) => {
        if (run !== findRun.current) return;
        setStatuses(found);
        void accountsChanged(found, before, false);
      });
    };
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [backend, accountsChanged]);

  // 방 목록을 읽지 못하면 가운데에 알리고 다시 읽을 단추를 둔다.
  const [loadFailed, setLoadFailed] = useState(false);
  const firstRooms = useRef<Promise<{ list: Room[]; id: string | null; welcome: boolean }> | null>(null);
  const loadRooms = useCallback(() => {
    setLoadFailed(false);
    firstRooms.current ??= backend.listRooms().then(async (list) => {
      const auto = initialTour && await backend.tourAuto().catch(() => false);
      const seed = auto && shouldSeed(list, initialTour.saved, true, initialTour.keys);
      if (seed === "old") writeTour("old");
      if (seed === true) {
        if (list[0]?.kind === "sample") return { list, id: list[0].id, welcome: true };
        try {
          const id = await seedSample(backend);
          const seeded = await backend.listRooms();
          return { list: seeded, id, welcome: true };
        } catch {
          // 다음 실행에 다시 시도한다.
        }
      }
      return { list, id: list[0]?.id ?? null, welcome: false };
    });
    firstRooms.current.then(({ list, id, welcome }) => {
      setRooms(list);
      setCurrentId(id);
      setWelcome(welcome);
    }).catch(() => {
      firstRooms.current = null;
      setLoadFailed(true);
    });
  }, [backend, initialTour]);
  useEffect(() => {
    loadRooms();
    // 쓸 수 있는 AI가 하나도 없으면 연결 화면부터 보여 준다.
    let stale = false;
    find().then((found) => {
      if (stale) return;
      if (usable(found).length === 0) setSheet("ai");
      setConnectionChecked(true);
    });
    return () => { stale = true; };
  }, [backend, find, loadRooms]);

  const replayTour = async () => {
    if (!rooms || seedingTour.current) return;
    seedingTour.current = true;
    try {
      const id = await seedSample(backend);
      setRooms(await backend.listRooms());
      setCurrentId(id);
      setView("chat");
      setSheet((open) => open === "help" ? null : open);
      setWelcome(false);
      setTour("replay");
    } catch {
      // 다시 보기 버튼으로 시드를 다시 시도할 수 있다.
    } finally {
      seedingTour.current = false;
    }
  };

  useEffect(() => backend.onDrag((e) => setDragging(e.type === "enter")), [backend]);

  useEffect(() => {
    setMessages([]);
    setCards([]);
    setReply(null);
    setTalkUsage([]);
    if (!currentId) return;
    let stale = false;
    backend.listMessages(currentId).then((list) => { if (!stale) setMessages(list); });
    backend.listConfirms(currentId).then((list) => { if (!stale) setCards(list); });
    backend.listUsage(currentId).then((list) => { if (!stale) setTalkUsage(list); });
    return () => { stale = true; };
  }, [backend, currentId]);

  // 지금 방의 터미널. 방을 바꾸면 다시 읽고, 터미널이 끝나면 다시 읽는다(끝남 표시).
  useEffect(() => {
    setTerms([]);
    if (currentId) void loadTermsFor(currentId);
  }, [backend, currentId]);
  useEffect(() => backend.onTerm((e) => { if ("exit" in e && current.current) void loadTermsFor(current.current); }), [backend]);
  const loadTerms = () => { if (current.current) void loadTermsFor(current.current); };

  const { live, work, problem, who, code } = talk.state(currentId ?? "");
  // 팀장이 답하는 중이거나 작업이 도는 중. 멈추기와 일하는 중 표시는 둘을 함께 본다.
  const busy = live ?? work;
  const busyOf = (id: string) => talk.state(id).live ?? talk.state(id).work;
  const applySize = useCallback((next: SizeId) => {
    saveSize(next);
    window.dispatchEvent(new CustomEvent(SIZE_EVENT, { detail: next }));
    void backend.setWindowZoom(sizeScale(next)).catch(() => {});
  }, [backend]);
  // 터미널이 키를 가져가기 전에 듣는다. 윈도우의 크기 조합은 터미널에도 뜻이 있어 그쪽에 맡긴다.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (settingsKey(e, ON_WINDOWS)) {
        if (document.querySelector("#update-ask, #settings-browser-confirm[open]")) return;
        if (sheet !== "settings" && (sheet || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]'))) return;
        e.preventDefault();
        if (!e.repeat) setSheet(sheet === "settings" ? null : "settings");
        return;
      }
      if (sheet === "settings" && !document.querySelector("#update-ask, #settings-browser-confirm[open]") && e.key === "Escape" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        setSheet(null);
        return;
      }
      const how = sizeKey(e, ON_WINDOWS);
      if (!how) return;
      if (ON_WINDOWS && (e.target as Element | null)?.closest?.(".xterm")) return;
      e.preventDefault();
      const now = savedSize();
      const next = stepSize(now, how);
      if (how === "reset" || next !== now) applySize(next);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [applySize, sheet]);
  // Esc로 멈춘다. 멈추기 단추가 보이는 동안에만 듣는다. Esc를 먼저 받을 것이 있으면 그쪽에 맡긴다:
  // 열려 있는 창과 메뉴와 목록, 답글 취소, 메시지 칸이 아닌 입력칸, 터미널, 대화 맵. 한글을 조합하는 중의 Esc는 조합을 지우는 것이다.
  // 창과 메뉴는 Esc를 받으면 바로 닫히므로, 닫히기 전에 보도록 잡는 단계(capture)에서 듣는다.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.repeat || e.isComposing || e.keyCode === 229 || !document.getElementById("stop")) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], #others-list, #replying')) return;
      const at = document.activeElement;
      if (at instanceof HTMLElement && at.id !== "msg" && (at.closest("#part-term, #map") || at.matches("input, textarea, select, [contenteditable]"))) return;
      if (current.current) void talk.stop(current.current);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [talk]);
  const meter = room && !sample && (
    <TalkMeter usage={talkUsage.find((u) => u.role === "lead" && u.ai === room.roles.lead) ?? null} busy={!!live} onRenew={() => talk.renew(room)} />
  );
  const okAis = useMemo(() => AIS.filter((ai) => statuses[ai] === "ok"), [statuses]);
  // 연결이 확인된 AI는 한 번 읽고, 어느 방이든 일이 끝나면 다시 읽고, 10분마다 다시 읽는다. 초기화까지 남은 시간은 1분마다 다시 그린다.
  const askedUsage = useRef(new Set<Ai>());
  useEffect(() => {
    const fresh = okAis.filter((ai) => !askedUsage.current.has(ai));
    fresh.forEach((ai) => askedUsage.current.add(ai));
    refreshUsage(fresh);
  }, [okAis, refreshUsage]);
  const isWorking = () => !!rooms?.some((r) => busyOf(r.id));
  const working = isWorking();
  const updater = useMemo(() => createUpdater(backend), [backend]);
  const update = useSyncExternalStore(updater.subscribe, updater.state);
  const modalOpen = !!sheet || update.kind === "ask";
  useLayoutEffect(() => {
    if (tour && (modalOpen || !sample)) setTour(null);
    if (welcome && connectionChecked && !modalOpen && sample && !tour) {
      setWelcome(false);
      setTour("first");
    }
  }, [welcome, connectionChecked, modalOpen, sample, tour]);
  const autoTimer = useRef<ReturnType<typeof scheduleAuto> | null>(null);
  useEffect(() => {
    const timer = scheduleAuto(() => void updater.check(false), savedAuto());
    autoTimer.current = timer;
    return () => { timer.stop(); autoTimer.current = null; };
  }, [updater]);
  const checkUpdate = () => void updater.check(true);
  const checkDisabled = (update.kind === "checking" && update.manual) || update.kind === "ask" || update.kind === "downloading" || update.kind === "installing";
  const updateLineProps = { state: update, working, updater, backend, isWorking };
  useEffect(() => {
    if (update.kind !== "latest") return;
    const timer = setTimeout(() => updater.expire(update), 4000);
    return () => clearTimeout(timer);
  }, [update, updater]);
  // 다른 방에서 돌고 있는 일과, 방금 끝난 다른 방의 일(6초 동안 보인다).
  const running = (rooms ?? []).filter((r) => r.id !== currentId && busyOf(r.id)).map((r) => ({ room: r, live: busyOf(r.id)! }));
  const [done, setDone] = useState<{ room: Room; problem: Problem | null } | null>(null);
  const liveRooms = useRef(new Set<string>());
  useEffect(() => {
    const now = new Set((rooms ?? []).filter((r) => busyOf(r.id)).map((r) => r.id));
    for (const id of liveRooms.current) {
      const r = rooms?.find((x) => x.id === id);
      if (now.has(id) || id === currentId || !r) continue;
      const problem = talk.state(id).problem;
      setDone({ room: r, problem });
    }
    liveRooms.current = now;
  });
  useEffect(() => {
    if (!done) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pause = () => clearTimeout(timer);
    const start = () => {
      pause();
      if (document.hasFocus()) timer = setTimeout(() => {
        if (document.hasFocus()) setDone(null);
      }, 6000);
    };
    window.addEventListener("focus", start);
    window.addEventListener("blur", pause);
    start();
    return () => {
      pause();
      window.removeEventListener("focus", start);
      window.removeEventListener("blur", pause);
    };
  }, [done]);
  // 그 방으로 가면 끝났다는 표시는 필요 없다.
  useEffect(() => { if (done && done.room.id === currentId) setDone(null); }, [currentId, done]);
  const wasWorking = useRef(false);
  useEffect(() => {
    if (wasWorking.current && !working) refreshUsage(okAis);
    wasWorking.current = working;
  }, [working, okAis, refreshUsage]);
  useEffect(() => {
    const t = setInterval(() => refreshUsage(okAis), 600000);
    const m = setInterval(() => redraw((n) => n + 1), 60000);
    return () => { clearInterval(t); clearInterval(m); };
  }, [okAis, refreshUsage]);
  // 로그인 실패로 끝났으면 그 AI를 로그인 필요로 둔다.
  useEffect(() => { if (problem === "auth" && who) setAuthBad((list) => (list.includes(who) ? list : [...list, who])); }, [problem, who]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  // 지금 방의 역할마다의 상태: 진행 중, 완료, 대기, 슬립, 꺼짐.
  const states = room ? statesOf(room, usable(statuses), [work, live], sample ? [] : spokeAfterUser(messages)) : null;
  const refMsg = (key: string) => messages.find((m) => m.id.startsWith(key)) ?? found[key] ?? null;
  useEffect(() => {
    const keys = messages.flatMap((m) => (m.author === "user" ? parseRefs(m.body) : [])).filter((r) => r.kind === "msg" && !(r.key in found) && !messages.some((m) => m.id.startsWith(r.key))).map((r) => r.key);
    for (const key of new Set(keys)) backend.findMessage(key).then((m) => setFound((f) => ({ ...f, [key]: m })));
  }, [backend, messages, found]);
  const goMsg = (m: Message) => {
    if (m.roomId === currentId) return void jump(m.id);
    pending.current = m.id;
    setCurrentId(m.roomId);
  };
  /** 내 말의 글. 가리킨 말과 방은 누를 수 있게 그린다. 찾지 못한 것은 적힌 그대로 둔다. */
  const withRefs = (text: string) =>
    splitRefs(text).map((part, i) => {
      if (typeof part === "string") return part;
      if (part.kind === "room") {
        const r = rooms?.find((x) => x.id.startsWith(part.key));
        return r ? <button key={i} type="button" className="ref" data-ref={part.token} onClick={() => setCurrentId(r.id)}>방: {r.topic}</button> : part.token;
      }
      const m = refMsg(part.key);
      return m ? <button key={i} type="button" className="ref" data-ref={part.token} onClick={() => goMsg(m)}>{speaker(m)}: {snippet(m, 30)}</button> : part.token;
    });
  const users = useMemo(() => messages.filter((m) => m.author === "user"), [messages]);
  const fresh = firstNew(messages, entry.key === entryKey ? entry.seen : null);
  /** 스크롤할 때마다: 맨 아래인지, 대화 맵의 지금 위치, 이 방의 자리를 적어 둔다. */
  const onScroll = () => {
    const el = log.current;
    if (!el || !currentId || entering.current) return;
    // 칸의 크기가 바뀌는 사이에 난 스크롤은 사용자가 움직인 것이 아니다. 크기를 지켜보는 쪽이 자리를 맞춘 뒤 다시 부른다.
    if (boxOf(el) !== box.current) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stick.current = bottom;
    setAtEnd(bottom);
    spots.current.set(currentId, { top: el.scrollTop, end: bottom });
    const top = el.getBoundingClientRect().top;
    anchor.current = bottom ? null : anchorOf(el, top);
    setSpot(spotOf(users.map((m) => (document.getElementById(`m-${m.id}`)?.getBoundingClientRect().top ?? 0) - top), el.clientHeight));
  };
  // 창의 크기나 글자 크기가 바뀌거나 오른쪽 칸을 옆으로 접으면 대화 칸의 크기와 글의 높이가 함께 바뀐다. 맨 아래를 보고 있었으면 맨 아래를, 올려 읽는 중이었으면 보던 말을 지킨다.
  const anchor = useRef<{ el: Element; off: number } | null>(null);
  const scrolled = useRef(onScroll);
  scrolled.current = onScroll;
  const setLog = useCallback((el: HTMLDivElement | null) => {
    log.current = el;
    watch.current?.disconnect();
    watch.current = null;
    if (!el) return;
    box.current = boxOf(el);
    watch.current = new ResizeObserver(() => {
      if (boxOf(el) === box.current) return;
      box.current = boxOf(el);
      // 방에 들어서는 중이면 들어서는 쪽이 자리를 정한다.
      const at = anchor.current;
      if (entering.current) { /* 그대로 둔다 */ }
      else if (stick.current) el.scrollTop = el.scrollHeight;
      // 위로 올려 읽는 중이면 보던 말이 같은 높이에 오게 한다. 칸의 너비가 바뀌면 줄이 다시 나뉘어 위의 글의 높이가 달라진다.
      else if (at?.el.isConnected) el.scrollTop += at.el.getBoundingClientRect().top - el.getBoundingClientRect().top - at.off;
      scrolled.current();
    });
    watch.current.observe(el);
  }, []);
  const toEnd = () => log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  // 답의 웹 링크는 브라우저로 연다. 앱 창은 어떤 링크로도 다른 페이지로 넘어가지 않는다.
  useEffect(() => {
    const openLink = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute("href") ?? "";
      if (WEB.test(href)) void backend.openWebUrl(href).catch(() => {});
    };
    document.addEventListener("click", openLink);
    return () => document.removeEventListener("click", openLink);
  }, [backend]);
  // 오른쪽 버튼을 누르는 순간의 선택. 맥은 선택 없이 오른쪽 버튼을 누르면 그 자리의 단어를 골라 버리므로 메뉴가 뜬 뒤에는 읽지 않는다.
  const picked = useRef<{ text: string; node: Node } | null>(null);
  useEffect(() => {
    const keep = (e: MouseEvent) => {
      if (e.button !== 2 && !e.ctrlKey) return;
      const s = window.getSelection();
      picked.current = s && !s.isCollapsed && s.rangeCount ? { text: s.toString(), node: s.getRangeAt(0).commonAncestorContainer } : null;
    };
    document.addEventListener("mousedown", keep, true);
    return () => document.removeEventListener("mousedown", keep, true);
  }, []);
  // 복사: 그 말 안에서 끌어 고른 글이 있으면 그것만, 없으면 말 전체.
  const deleteItem = (id: string): MenuItem => ({ label: "삭제", icon: "trash", disabled: !!busyOf(id), run: () => askDelete(id) });
  const msgMenu = (m: Message) => (e: React.MouseEvent) => {
    if (sample) {
      openMenu(e, [deleteItem(m.roomId)]);
      return;
    }
    const p = picked.current;
    const part = p && (e.currentTarget as HTMLElement).contains(p.node) ? p.text : "";
    openMenu(e, [
      { label: "답글", icon: "reply", run: () => setReply(m) },
      { label: "복사", icon: "copy", run: () => void backend.copyText(part || m.body) },
      { label: "메시지 아이디 복사", icon: "copy", run: () => void backend.copyText(msgRef(m.id)) },
    ]);
  };
  // 방을 바꾸거나 오피스, 터미널에서 돌아오면 자리를 다시 맞춘다.
  useLayoutEffect(() => { entering.current = true; }, [entryKey]);
  // 대화 화면에 떠 있는 방의 말은 본 것으로 친다.
  useEffect(() => {
    const last = messages.at(-1);
    if (entryKey && last) seen.current.set(entryKey, last.seq);
  }, [entryKey, messages]);
  // 그리기 전에 맞춘다. 그린 뒤에 맞추면 방을 열 때 맨 위가 잠깐 보였다가 내려간다.
  useLayoutEffect(() => {
    const el = log.current;
    if (!el || !currentId) return;
    // 여기서 자리를 맞추므로 칸의 크기도 지금 것으로 적는다(분할을 켜고 끄면 높이가, 글이 늘어 스크롤 막대가 생기면 너비가 바뀐다).
    // 적지 않으면 크기를 지켜보는 쪽이 알아채기 전(같은 프레임)에 난 스크롤을 버리고, 뒤늦게 맨 아래로 되돌린다.
    box.current = boxOf(el);
    if (entering.current) {
      // 방의 말이 아직 뜨지 않았다.
      if (messages.length === 0 && !live && !problem) return;
      entering.current = false;
      const was = spots.current.get(currentId);
      // 다른 방의 말을 찾아온 것이면 그 말로 간다.
      if (pending.current && jump(pending.current)) pending.current = null;
      // 위로 올려 읽던 방이면 그 자리로.
      else if (was && !was.end) el.scrollTop = was.top;
      // 맨 아래에 있었는데(또는 처음 여는데) 그 뒤에 새 말이 왔으면 새 말의 처음으로.
      else if (fresh) document.getElementById(`m-${fresh}`)?.scrollIntoView({ block: "start" });
      else el.scrollTop = el.scrollHeight;
      onScroll();
      return;
    }
    if (pending.current && jump(pending.current)) return void (pending.current = null);
    // 분할을 켜고 끄면 대화 칸의 높이가 바뀐다. 맨 아래를 보고 있었으면 맨 아래를 지킨다.
    if (stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, live?.text, !!live, live?.detail, work?.text, !!work, work?.detail, problem, entryKey, pane]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveTopic(topic: string) {
    await backend.setTopic(room!.id, topic);
    setRooms((list) => list!.map((r) => (r.id === room!.id ? { ...r, topic } : r)));
  }

  // 좁은 창에서 띠로 접어 둔 동안 이 방에 새 확인 카드가 오면 펼친다. 카드는 사용자가 답해야 일이 이어진다. 방을 바꿔 생긴 차이는 새 카드로 치지 않는다.
  const waitingCards = cards.filter((c) => c.status === "pending").length;
  const brief = roomBrief({ room: room ? { solo: room.mode === "solo", sample } : null, busy, problem, waiting: waitingCards });
  const lastWaiting = useRef<{ room: string | null; n: number }>({ room: null, n: 0 });
  useEffect(() => {
    const was = lastWaiting.current;
    lastWaiting.current = { room: currentId, n: waitingCards };
    if (was.room === currentId && waitingCards > was.n && railed && cardPlace(width, true, true, sideRailed) === "rail") setRailed(false);
  }, [currentId, waitingCards]); // eslint-disable-line react-hooks/exhaustive-deps

  const infoRailed = railed && !!room;
  const hasCards = view === "chat" && !!room && cards.length > 0;
  const place = cardPlace(width, infoRailed, hasCards, sideRailed);
  // 좌측 칸을 접고 펴도 방 머리와 첨부 파일 줄의 높이는 좁은 쪽을 기준으로 유지한다.
  const chatWidth = (folded: boolean) => width - (folded ? RAIL : SIDE) - (infoRailed ? RAIL : INFO)
    - (cardPlace(width, infoRailed, hasCards, folded) === "col" ? CARD_COL : 0);
  const minChatWidth = Math.min(chatWidth(false), chatWidth(true));
  // 넓은 창에서는 카드 칸, 좁은 창에서는 역할 아래, 좁은 창의 띠에서는 수만 보인다.
  const cardList = room && cards.length > 0 && (
            <ul className="cards" id="cards">
            {cards.map((card) => (
              <Card
                key={card.id}
                card={card}
                onDecide={async (approve, remember) => {
                  // 내보내기는 어디로 꺼낼지 사용자가 고른다. 고르지 않으면 아무 일도 하지 않는다.
                  const dest = approve && card.kind === "export" ? await backend.pickFolder() : undefined;
                  if (dest !== null) talk.decide(room, card, approve, dest, remember);
                }}
                onDismiss={() => talk.dismiss(room, card)}
              />
            ))}
          </ul>
  );

  const firstConnected = AIS.find((ai) => statuses[ai] === "ok");
  const onOpenUsage = () => {
    if (!usageOpen) refreshUsage(okAis);
    setUsageOpen(!usageOpen);
  };

  const layout = (
    <div className="app" data-side-rail={sideRailed || undefined} data-rail={(railed && !!room) || undefined} data-cardcol={place === "col" || undefined}>
      <nav className="side" data-rail={sideRailed || undefined} onClick={sideRailed ? (e) => {
        if (!(e.target as Element).closest("button, a, input, [role=dialog]")) setSideRailed(false);
      } : undefined}>
        <header className="side-head">
          <div className="brand">
            <button type="button" id="side-rail" className="icon" aria-label={sideRailed ? "왼쪽 칸 펼치기" : "왼쪽 칸 접기"} title={sideRailed ? "펼치기" : "접기"} aria-expanded={!sideRailed} onClick={(e) => { e.stopPropagation(); toggleSide(); }}><Glyph name={sideRailed ? "panelLeft" : "panelLeftOpen"} size={20} /></button>
            <span className="brand-name">Agent Office</span>
            <span className="row tools">
              <button type="button" id="settings" className="icon" aria-label="설정" title={`설정 (${MOD_KEY} ,)`} aria-haspopup="dialog" aria-expanded={sheet === "settings"} onClick={() => setSheet("settings")}><Glyph name="settings" size={22} /></button>
              <button type="button" id="help" className="icon" aria-label="도움말" title="도움말" onClick={() => setSheet("help")}><Glyph name="help" size={22} /></button>
            </span>
          </div>
          <div className="version-area">
            <button id="version" className="ver" type="button" aria-label="업데이트 확인" title="업데이트 확인"
              disabled={checkDisabled} onClick={checkUpdate}>v{__APP_VERSION__}<Glyph name="refresh" size={14} /></button>
            <UpdateLine {...updateLineProps} />
          </div>
        </header>
        <button id="new-room" className="wide with-icon" onClick={() => setSheet("room")}><Glyph name="plus" size={18} />새 방</button>
        <ul className="rooms" id="rooms">
          {rooms?.map((r) => (
            <li key={r.id}>
              <button className="room" data-room={r.id} aria-current={r.id === currentId} onClick={() => setCurrentId(r.id)} onContextMenu={(e) => openMenu(e, r.kind === "sample" ? [deleteItem(r.id)] : [{ label: "방 아이디 복사", icon: "copy", run: () => void backend.copyText(roomRef(r.id)) }, deleteItem(r.id)])}>
                <b>{r.topic}</b>
                {busyOf(r.id) && <i className="dot s-working busy" data-busy={busyOf(r.id)!.ai} />}
                {r.last && <small>{r.last.replace(/\*\*|`/g, "")}</small>}
              </button>
            </li>
          ))}
        </ul>
        {/* 방 목록과 내 AI 사이의 줄. 가운데의 단추로 내 AI를 접는다. 접으면 AI마다 점과 사용량만 한 줄로 남는다. */}
        <div className="fold-line">
          <button type="button" id="ais-fold" className="fold" aria-label={aisFolded ? "내 AI 펼치기" : "내 AI 접기"} title={aisFolded ? "펼치기" : "접기"} aria-expanded={!aisFolded} onClick={toggleAis}><Glyph name={aisFolded ? "chevUp" : "chevDown"} size={18} /></button>
        </div>
        <section className="mine" id="my-ais" data-folded={aisFolded}>
          <div className="row between">
            <h2>내 AI</h2>
            <button id="ai-manage" className="small with-icon" onClick={() => openAiSetup()}><Glyph name="plug" size={16} />관리</button>
          </div>
          <MyAis statuses={statuses} usage={usage} open={usageOpen} onManage={() => openAiSetup()} onOpen={onOpenUsage} />
        </section>
      </nav>

      {view === "office" ? (
        <Suspense fallback={<div className="office" />}>
          <Office roomId={room?.id ?? null} seats={room && states ? seatsOf(room, states) : []} look={lookOf(room?.id ?? "")} solo={room?.mode === "solo"} onBack={() => setView("chat")} />
        </Suspense>
      ) : (
        <>
      <main className="chat" data-pane={pane}
        data-head-wrap={minChatWidth <= 620 || undefined}
        data-head-tight={minChatWidth <= 400 || undefined}
        data-head-icons={minChatWidth <= 700 || undefined} style={{
        "--min-chat-width": `${minChatWidth}px`,
        "--head-width": minChatWidth <= 620 ? `${minChatWidth}px` : "100%",
      } as CSSProperties}>
        {loadFailed && (
          <div className="fail" id="load-failed">
            <span className="icon-label"><Glyph name="alert" size={18} className="warn" />불러오지 못했습니다.</span>
            <button className="with-icon" id="load-retry" onClick={loadRooms}><Glyph name="refresh" size={16} />다시</button>
          </div>
        )}
        {rooms && rooms.length === 0 && (
          <div className="empty" id="empty">
            <button className="primary with-icon" onClick={() => setSheet("room")}><Glyph name="plus" size={20} />새 방</button>
            <button type="button" id="empty-tour" onClick={replayTour}>시작 가이드</button>
          </div>
        )}
        {room && (
          <>
            <div className="head-slot">
              <div className="head-width">
              <Topic room={room} busy={!!live} panes={<Panes pane={pane} running={terms.filter((t) => t.running).length} onPane={setPane} />} onSave={saveTopic} onFolder={() => backend.openFolder(room.id)} onDelete={() => askDelete(room.id)} />
              </div>
            </div>
            {/* 가운데: 대화, 터미널, 또는 위아래로 나눠 둘 다(위에 대화, 아래에 터미널). */}
            {pane !== "term" && (
            <div className="part part-talk" id="part-talk">
            <div className="logwrap">
            <div className="log" id="log" ref={setLog} onScroll={onScroll}>
              {messages.map((m) => [
                m.id === fresh && <div key="new" className="new-line" id="new-line"><span>새 메시지</span></div>,
                m.author === "app" ? (
                  // 앱이 남긴 알림 한 줄. 말풍선이 아니고, 답글이나 복사도 없다.
                  <div key={m.id} className="app-line" id={`m-${m.id}`} data-app-line>{m.body}</div>
                ) : m.author === "ai" && m.ai ? (
                  <AiSays key={m.id} ai={m.ai} role={m.role} text={m.body} attachments={m.attachments} id={m.id} blocked={m.blocked} cut={m.cut} onMenu={msgMenu(m)} took={m.took != null && <span className="took" data-took={m.id}>{span(m.took)}</span>} acts={<Acts id={m.id} at={m.createdAt} onReply={sample ? undefined : () => setReply(m)} onCopy={() => backend.copyText(m.body)} />} />
                ) : (
                  <div key={m.id} className="line mine" id={`m-${m.id}`} onContextMenu={msgMenu(m)}>
                    <div className="sent">
                      {m.replyTo && byId.has(m.replyTo) && <Quote to={byId.get(m.replyTo)!} />}
                      {m.attachments.length > 0 && <div className="chips">{m.attachments.map((f) => <Chip key={f} path={f} />)}</div>}
                      {m.body && <p className="bubble">{withRefs(m.body)}</p>}
                      <Acts id={m.id} at={m.createdAt} onReply={sample ? undefined : () => setReply(m)} onCopy={() => backend.copyText(m.body)} />
                    </div>
                  </div>
                ),
              ])}
              {busy && (
                <div id="live">
                  {[work, live].filter((l): l is Live => !!l).map((l, i, all) => (
                    <AiSays key={l.runId} ai={l.ai} role={room.mode === "solo" ? null : l.role} text={l.text} note={doing(l)} working took={<Elapsed key={l.began} id={i === all.length - 1 ? "elapsed" : undefined} since={l.began} />} />
                  ))}
                </div>
              )}
              {problem && (
                <div className="problem" id="problem" data-problem={problem}>
                  <Glyph name="alert" size={18} />
                  {/* 어느 AI에서 난 문제인지. 팀 방에서는 역할마다 AI가 다르다. */}
                  {who && <b className="who" id="problem-who" data-ai={who}><i className={"dot " + who} />{AI_NAME[who]}</b>}
                  {/* 서버 오류면 서버가 낸 상태 코드를 붙인다(예: "서버 오류 (529)"). 원인을 찾아볼 때 쓴다. */}
                  <span>{PROBLEM_NAME[problem]}{code ? ` (${code})` : ""}</span>
                  {problem === "auth" && <button id="problem-login" className="small" onClick={() => setSheet("ai")}>로그인</button>}
                  <button id="retry" className="small with-icon" onClick={() => talk.retry(room)}><Glyph name="refresh" size={16} />다시</button>
                </div>
              )}
            </div>
            {users.length >= 2 && <ChatMap users={users} spot={spot} onGo={(id) => jump(id)} />}
            <div className="floaters">
              {!atEnd && (
                <button type="button" id="to-end" className="icon to-end" aria-label="맨 아래로" onClick={toEnd}>
                  <Glyph name="down" />
                </button>
              )}
            </div>
            </div>
            {!sample && dragging && <div className="drop" id="drop"><div><Glyph name="plus" size={40} /><b>여기에 놓기</b></div></div>}
            {talk.jobs(room.id).length > 0 && <JobList items={talk.jobs(room.id)} onDelete={(id) => void talk.unjob(room.id, id)} />}
            {talk.queue(room.id).length > 0 && <QueueList items={talk.queue(room.id)} onNow={(id) => { stick.current = true; void talk.sendNow(room, id); }} onEdit={(id) => {
              const q = talk.queue(room.id).find((x) => x.id === id);
              if (!q) return;
              talk.unqueue(room.id, id);
              if (q.replyTo) setReply(byId.get(q.replyTo) ?? null);
              setPull((n) => ({ n: n.n + 1, body: q.body, files: q.attachments }));
            }} onDelete={(id) => talk.unqueue(room.id, id)} />}
            {sample ? (
              <div className="sample-actions">
                <button type="button" id="sample-new" className="primary with-icon" onClick={() => setSheet("room")}><Glyph name="plus" size={20} />새 방</button>
              </div>
            ) : <Composer key={room.id} backend={backend} room={room} drafts={drafts.current} busy={!!busy} suggest={talk.next(room.id)} since={busy ? Math.min(...[live, work].filter((x) => x !== null).map((x) => x!.began)) : null} pull={pull} reply={reply} onReply={setReply} onSend={(body, files, replyTo) => { stick.current = true; talk.say(room, body, files, replyTo); }} onStop={() => talk.stop(room.id)} />}
            </div>
            )}
            {pane !== "talk" && (
              <div className="part part-term" id="part-term">
                <Suspense fallback={<div className="terms" />}>
                  <Terminals backend={backend} room={room} terms={terms} onChanged={loadTerms} />
                </Suspense>
              </div>
            )}
          </>
        )}
      </main>

      {place === "col" && <aside className="cardcol" id="card-col" aria-label="확인 카드">{cardList}</aside>}
      <aside className="info" id="info" data-rail={(railed && !!room) || undefined} onClick={railed && room ? toggleRail : undefined}>
        {/* 옆으로 접는 단추: 칸의 맨 위, 작은 오피스 위에 자리를 두고 오른쪽 끝에 둔다. 접어도 같은 자리에 있고, 방 머리줄의 단추들과 높이가 같다. */}
        {room && (
          <div className="info-top">
            <button type="button" id="info-side" className="icon" aria-label={railed ? "오른쪽 칸 펼치기" : "오른쪽 칸 접기"} title={railed ? "펼치기" : "접기"} aria-expanded={!railed} onClick={(e) => { e.stopPropagation(); toggleRail(); }}><Glyph name={railed ? "panelRight" : "panelRightOpen"} size={20} /></button>
          </div>
        )}
        {/* 옆으로 접은 띠: 역할의 그림과 상태 점을 세로로, 그 아래에 카드의 수. 어디를 눌러도 펼쳐진다. */}
        {railed && room && (
          <>
            {states && (
              <ul className="rail" id="info-rail">
                {(room.mode === "solo" ? (["lead"] as Role[]) : ROLES).map((role) => (
                  <li key={role} data-role={role} data-state={states[role]} title={`${ROLE_NAME[role]}: ${STATE_NAME[states[role]]}`}>
                    <RoleIcon role={role} />
                    <i className={"dot s-" + states[role]} role="img" aria-label={STATE_NAME[states[role]]} />
                  </li>
                ))}
              </ul>
            )}
            {place === "rail" && <button type="button" id="rail-cards" className="rail-cards" aria-label={`확인 카드 ${cards.length}`} title="확인 카드"><Glyph name="cards" />{cards.length}</button>}
          </>
        )}
        {!(railed && room) && (
          <>
        {room && (
          <Suspense fallback={<div className="office mini" />}>
            <Office roomId={room.id} seats={states ? seatsOf(room, states) : []} look={lookOf(room.id)} solo={room.mode === "solo"} onOpen={() => setView("office")} />
          </Suspense>
        )}
        {room && room.mode === "solo" && (
          <section id="room-solo">
            <div className="row between">
              <h2>역할</h2>
              <div className="row">
                <button id="to-team" className="small with-icon" disabled={!!live} onClick={() => setSheet("toteam")}><Glyph name="team" size={16} />팀으로</button>
                <button id="roles-edit" className="small" disabled={!!live} onClick={() => setSheet("solo")}>바꾸기</button>
              </div>
            </div>
            {/* 1:1 방의 역할은 팀장 하나다. 팀 방의 역할 줄과 같은 모양으로 보인다. */}
            <ul className="roles detailed">
              <li data-role="lead" data-state={states?.lead}>
                <span className="role"><RoleIcon role="lead" />{ROLE_NAME.lead}</span>
                <Who ai={room.roles.lead} />
                {states && <i className={"dot s-" + states.lead} role="img" aria-label={STATE_NAME[states.lead]} title={STATE_NAME[states.lead]} />}
                <small className="detail">{roleDetail(room, "lead", catalog)}</small>
                {meter}
              </li>
            </ul>
          </section>
        )}
        {room && room.mode !== "solo" && (
          <section id="room-roles">
            <div className="row between">
              <h2>역할</h2>
              {!sample && <button id="roles-edit" className="small" disabled={!!live} onClick={() => setSheet("roles")}>바꾸기</button>}
            </div>
            <RoleList roles={room.roles} detail={(role) => roleDetail(room, role, catalog)} states={states} extra={(role) => role === "lead" && meter} />
          </section>
        )}
        {place === "info" && cardList}
          </>
        )}
      </aside>
        </>
      )}

      {sheet === "room" && rooms && (
        <NewRoom
          backend={backend}
          rooms={rooms}
          statuses={statuses}
          catalog={catalog}
          onClose={() => setSheet(null)}
          onCreated={(created) => {
            setRooms([created, ...rooms]);
            setCurrentId(created.id);
            setSheet(null);
          }}
        />
      )}
      {sheet === "roles" && room && (
        <RoleSheet
          room={room}
          statuses={statuses}
          catalog={catalog}
          onClose={() => setSheet(null)}
          onSave={async (team) => {
            await backend.setTeam(room.id, team);
            setRooms((list) => list!.map((r) => (r.id === room.id ? { ...r, ...team } : r)));
            setSheet(null);
          }}
        />
      )}
      {sheet === "solo" && room && (
        <SoloSheet
          room={room}
          statuses={statuses}
          catalog={catalog}
          onClose={() => setSheet(null)}
          onSave={async (team) => {
            await backend.setTeam(room.id, team);
            setRooms((list) => list!.map((r) => (r.id === room.id ? { ...r, ...team } : r)));
            setSheet(null);
          }}
        />
      )}
      {sheet === "toteam" && room && (
        // 1:1 방을 팀으로 키운다. 역할을 정해 저장해야 바뀐다. 추론 수준과 모델은 팀의 추천에서 시작한다.
        <RoleSheet
          room={{ ...room, levels: recommendLevels(), models: {} }}
          statuses={statuses}
          catalog={catalog}
          onClose={() => setSheet(null)}
          onSave={async (team) => {
            await backend.toTeam(room.id);
            await backend.setTeam(room.id, team);
            setRooms((list) => list!.map((r) => (r.id === room.id ? { ...r, ...team, mode: "team" } : r)));
            setSheet(null);
          }}
        />
      )}
      {sheet === "delete" && doomed && (
        <DeleteRoom
          room={doomed}
          onClose={() => setSheet(null)}
          onDelete={async () => {
            await backend.deleteRoom(doomed.id);
            const left = await backend.listRooms();
            setRooms(left);
            // 보던 방을 지웠으면 남은 방 가운데 맨 위의 것을 연다. 다른 방을 지웠으면 보던 방에 그대로 있는다.
            if (doomed.id === currentId) setCurrentId(left[0]?.id ?? null);
            setSheet(null);
          }}
        />
      )}
      {sheet === "help" && <Help onClose={() => setSheet(null)} onTour={replayTour} />}
      {sheet === "ai" && <AiSetup backend={backend} statuses={statuses} focusLogin={focusLogin} onFind={findAgain} onLoggedIn={(ai) => setAuthBad((list) => list.filter((a) => a !== ai))} onClose={() => { setFocusLogin(null); setSheet(null); }} />}
      {menu && <Menu menu={menu} onClose={closeMenu} />}
      {sheet === "settings" && <Settings mode={mode} onPick={pickTheme} onSize={applySize} onClose={() => setSheet(null)}
        onAuto={(next) => autoTimer.current?.setMode(next)} check={checkUpdate} checkDisabled={checkDisabled} backend={backend}
        updateLine={<UpdateLine {...updateLineProps} prefix="settings-" />} />}
      {update.kind === "ask" && <UpdateAsk state={update} working={working} onConfirm={() => void updater.confirm(isWorking())} onClose={updater.cancel} />}
      {tour && sample && !modalOpen && <Tour first={tour === "first"} onExit={(done) => {
        if (done || tour === "first") writeTour(done ? "done" : "skipped");
        setTour(null);
        document.getElementById("help")?.focus();
      }} />}
    </div>
  );

  return (
    <div className="frame" data-side-rail={sideRailed || undefined}>
      {layout}
      <footer id="statusbar" className="statusbar">
        {sideRailed ? (
          <div id="rail-ais" className="bar-start" role="group" aria-label="내 AI">
            <div className="usage-sum">
              {AIS.map((ai) => {
                const status = statuses[ai];
                const b = aiBrief(ai, status, usage[ai]);
                const open = b.kind === "off" ? () => openAiSetup() : status === "ok" ? onOpenUsage : undefined;
                return (
                  <button key={ai} type="button" className="rail-ai" id={ai === firstConnected ? "rail-usage-open" : undefined}
                    data-ai={ai} data-status={status ?? ""} data-used={b.used ?? undefined}
                    aria-label={b.label} title={b.title} aria-haspopup={b.kind === "ok" ? "dialog" : undefined}
                    aria-expanded={b.kind === "ok" ? usageOpen : undefined} disabled={b.kind === "checking" && !status} onClick={open}>
                    {b.kind === "off" ? <Glyph name="ban" size={16} className={"mark " + ai} /> : <i className={"dot " + (b.kind === "checking" ? "wait" : "mark " + ai)} />}
                    <span className="name">{AI_NAME[ai]}</span>
                    {b.used != null && <Bar ai={ai} used={b.used} />}
                    {b.pct && <span className={"pct " + level(b.used!)}>{b.pct}</span>}
                    {b.window && <span className="win">{b.window}</span>}
                  </button>
                );
              })}
            </div>
            <button type="button" id="rail-ai-manage" className="small with-icon" onClick={() => openAiSetup()}><Glyph name="plug" size={16} />관리</button>
          </div>
        ) : (
          <div id="bar-room" className="bar-start">
            {brief.work && <span className="bar-work"><i className="dot s-working" />{brief.work}</span>}
            {brief.cards && <span className="bar-cards"><i className="dot s-waiting" />{brief.cards}</span>}
            {brief.problem && <span className="bar-problem"><Glyph name="alert" size={16} className="warn" />{brief.problem}</span>}
          </div>
        )}
        <div id="bar-global" className="bar-end">
          {(running.length > 0 || done) && <Others running={running} done={done} onGo={setCurrentId} />}
        </div>
      </footer>
      {usageOpen && <UsagePop statuses={statuses} usage={usage} reading={reading.length > 0} at={usageAt} onRefresh={() => refreshUsage(okAis)} onClose={closeUsage} onLogin={openAiSetup} />}
    </div>
  );
}
