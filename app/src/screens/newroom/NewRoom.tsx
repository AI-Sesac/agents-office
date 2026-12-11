import { useT } from "../../hooks/useT";
import { useEffect, useState } from "react";
import { levelOf, modelName, resolveModel, roleDetail, type Catalog } from "../../models";
import type { Backend } from "../../backend";
import { Glyph } from "../../icons";
import { AIS, LEVELS, LEVEL_NAME, ROLES, recommendLevels, recommendRoles, type Ai, type Level, type Role, type Team } from "../../roles";
import { cleanTopic, defaultFolderName, hasHangul, showPath, uniqueFolder, type Room } from "../../rooms";
import { usable, type Statuses } from "../../status";
import { parseRoomMode, ROOM_MODE_KEY } from "../../settings";
import { RoleList } from "../../components/RoleList";
import { RoleRow } from "../../components/RoleRow";
import { Veil } from "../../components/Veil";
import { Who } from "../../components/Who";
import { useTeam, TeamTable } from "../team/Team";

const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

export function NewRoom({ backend, rooms, statuses, catalog, onClose, onCreated }: { backend: Backend; rooms: Room[]; statuses: Partial<Statuses>; catalog: Catalog; onClose: () => void; onCreated: (room: Room) => void }) {
  const t = useT();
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
        <h2 id="new-room-title">{t.common.newRoom}</h2>
        {/* 팀 방은 좌우 두 칸으로 편다: 왼쪽에 방의 정보, 오른쪽에 역할. 세로로 길어 스크롤하던 것을 한 화면에 담는다. */}
        <div className="new-cols">
        <RoomFields topic={topic} setTopic={setTopic} picked={picked} dir={dir} setDirName={setDirName} hangul={hangul} folder={folder} pick={pick} mode={mode} setMode={setMode} solo={solo} found={found} setChosen={setChosen} on={on} off={off} setOff={setOff} />
        {mode === "team" && on.length > 0 && <NewTeamRoles editing={editing} resetTeam={resetTeam} recommended={recommended} on={on} setEditing={setEditing} team={team} setTeam={setTeam} catalog={catalog} />}
        {mode === "solo" && solo && (
          // 1:1: 역할은 팀장 하나다. 바꾸기로 그 AI의 추론 수준과 모델을 고른다.
          <NewSoloRoles editing={editing} setSoloLevel={setSoloLevel} setSoloModel={setSoloModel} setEditing={setEditing} solo={solo} all={all} soloShown={soloShown} soloModel={soloModel} catalog={catalog} />
        )}
        </div>
        {failed && <p id="new-failed" className="problem" role="alert">{t.newroom.createFailed}</p>}
        <div className="actions">
          <button type="button" id="new-cancel" onClick={onClose}>{t.common.cancel}</button>
          <button type="submit" id="new-create" className="primary" disabled={!ready}>{t.newroom.create}</button>
        </div>
      </form>
    </Veil>
  );
}

function RoomFields({ topic, setTopic, picked, dir, setDirName, hangul, folder, pick, mode, setMode, solo, found, setChosen, on, off, setOff }: {
  topic: string; setTopic: (topic: string) => void; picked: string | null; dir: string;
  setDirName: (dir: string) => void; hangul: boolean; folder: string; pick: () => Promise<void>;
  mode: ReturnType<typeof parseRoomMode>; setMode: (mode: ReturnType<typeof parseRoomMode>) => void;
  solo: Ai | null; found: Ai[]; setChosen: (ai: Ai) => void; on: Ai[]; off: Ai[]; setOff: (off: Ai[]) => void;
}) {
  const t = useT();
  return (
    <div className="new-col">
    <label className="field">
      <span>{t.common.topic}</span>
      <input id="new-topic" autoFocus value={topic} onChange={(e) => setTopic(e.target.value)} />
    </label>
    {picked === null && (
      <label className="field">
        <span>{t.newroom.folderName}</span>
        <input id="new-folder-name" value={dir} onChange={(e) => setDirName(e.target.value)} aria-invalid={hangul} />
      </label>
    )}
    <div className="field">
      <span id="new-folder-label">{t.common.folder}</span>
      <div className="row">
        <output id="new-folder" className="box path" aria-labelledby="new-folder-label">{showPath(folder)}</output>
        <button className="with-icon" type="button" id="new-folder-pick" onClick={pick}><Glyph name="folder" size={16} />{t.common.change}</button>
      </div>
      {hangul && <p id="new-folder-error" className="problem" role="alert">{t.common.folderHangul}</p>}
    </div>
    <div className="field">
      <span id="new-mode-label">{t.newroom.mode}</span>
      <div className="views" role="group" aria-labelledby="new-mode-label">
        <button type="button" id="new-mode-team" aria-pressed={mode === "team"} onClick={() => setMode("team")}>{t.common.team}</button>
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
  );
}

function NewTeamRoles({ editing, resetTeam, recommended, on, setEditing, team, setTeam, catalog }: {
  editing: boolean; resetTeam: (team: Team) => void; recommended: (ais: Ai[]) => Team; on: Ai[];
  setEditing: (editing: boolean) => void; team: Team; setTeam: (team: Team) => void; catalog: Catalog;
}) {
  const t = useT();
  return (
    <div className="field new-col" id="new-roles">
      <div className="row between">
        <span>{t.common.roles}</span>
        {editing ? (
          // 고친 것은 그대로 두고 목록으로 돌아간다.
          <span className="row">
            <button type="button" className="small" id="new-team-recommend" onClick={() => resetTeam(recommended(on))}>{t.common.resetRecommended}</button>
            <button type="button" className="small" id="new-roles-done" onClick={() => setEditing(false)}>{t.common.done}</button>
          </span>
        ) : (
          <button type="button" className="small" id="new-roles-edit" onClick={() => setEditing(true)}>{t.common.change}</button>
        )}
      </div>
      {editing ? (
        <TeamTable id="new-team" team={team} setTeam={setTeam} catalog={catalog} />
      ) : (
        <div className="panel"><RoleList roles={team.roles} detail={(role) => roleDetail(team, role, catalog)} /></div>
      )}
    </div>
  );
}

function NewSoloRoles({ editing, setSoloLevel, setSoloModel, setEditing, solo, all, soloShown, soloModel, catalog }: {
  editing: boolean; setSoloLevel: (level: Level) => void; setSoloModel: (model: string | null) => void;
  setEditing: (editing: boolean) => void; solo: Ai; all: <T>(value: T) => Record<Role, T>;
  soloShown: Level; soloModel: string | null; catalog: Catalog;
}) {
  const t = useT();
  return (
    <div className="field new-col" id="new-roles">
      <div className="row between">
        <span>{t.common.roles}</span>
        {editing ? (
          <span className="row">
            <button type="button" className="small" id="new-solo-recommend" onClick={() => { setSoloLevel(recommendLevels().lead); setSoloModel(null); }}>{t.common.resetRecommended}</button>
            <button type="button" className="small" id="new-roles-done" onClick={() => setEditing(false)}>{t.common.done}</button>
          </span>
        ) : (
          <button type="button" className="small" id="new-roles-edit" onClick={() => setEditing(true)}>{t.common.change}</button>
        )}
      </div>
      <div className="panel">
        <ul className="roles detailed">
          <RoleRow role="lead" ai={solo} detail={roleDetail({ roles: all(solo), levels: all(soloShown), models: all(soloModel) }, "lead", catalog)} />
        </ul>
      </div>
      {editing && (
        <>
          <label className="field">
            <span>{t.common.reasoning}</span>
            <select id="new-solo-level" disabled={solo === "gemini"} value={soloShown} onChange={(e) => setSoloLevel(e.target.value as Level)}>
              {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_NAME[l]}</option>)}
            </select>
          </label>
          <label className="field">
            <span>{t.common.model}</span>
            <select id="new-solo-model" value={soloModel ?? ""} onChange={(e) => setSoloModel(e.target.value || null)}>
              <option value="">{[t.common.recommend, modelName(solo, resolveModel(solo, soloShown, null, catalog), catalog)].filter(Boolean).join(": ")}</option>
              {catalog[solo].map((m) => <option key={m.id} value={m.id}>{[m.name, m.note].filter(Boolean).join(": ")}</option>)}
            </select>
          </label>
        </>
      )}
    </div>
  );
}
