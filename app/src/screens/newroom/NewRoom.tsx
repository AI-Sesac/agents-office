import { useT } from "../../hooks/useT";
import { useEffect, useState, type ReactNode } from "react";
import { roleDetail, type Catalog } from "../../models";
import type { Backend } from "../../backend";
import { Glyph } from "../../icons";
import { AIS, type Ai, type Team } from "../../roles";
import { dropAi, fill, newChoice, newTeam, release, setMode as setPick } from "../../recommend";
import { cleanTopic, defaultFolderName, hasHangul, showPath, uniqueFolder, type Room } from "../../rooms";
import { usable, type Statuses } from "../../status";
import { parseRoomMode, parseRoomPick, ROOM_MODE_KEY, ROOM_PICK_KEY } from "../../settings";
import { AiChecks, useAiToggle } from "../../components/AiChecks";
import { PickBar } from "../../components/PickBar";
import { RoleList } from "../../components/RoleList";
import { RoleRow } from "../../components/RoleRow";
import { Veil } from "../../components/Veil";
import { NoCross, SoloFields, TeamTable } from "../team/Team";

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
  const solo = mode === "solo";
  // 팀과 1:1의 배정을 따로 고친다. 추천 방식은 둘이 같다. AI 목록이나 모델 목록이 늦게 와도 맞도록, 그릴 때마다 채운다.
  const [raws, setRaws] = useState(() => {
    const start = newTeam(AIS, newChoice(parseRoomPick(localStorage.getItem(ROOM_PICK_KEY))));
    return { team: start, solo: start };
  });
  const [editing, setEditing] = useState(false);
  const raw = AIS.filter((ai) => !on.includes(ai)).reduce<Team>((next, ai) => dropAi(next, ai, solo), { ...raws[mode], ais: AIS });
  const team = fill(raw, solo, catalog);
  const setTeam = (next: Team) => setRaws({ team: setPick(raws.team, next.choice!.mode), solo: setPick(raws.solo, next.choice!.mode), [mode]: next } as typeof raws);
  /** 끈 AI의 직접 지정은 푼다. 다시 켜도 되살아나지 않는다. */
  function drop(ai: Ai) {
    setRaws({ ...raws, [mode]: dropAi({ ...raws[mode], ais: AIS }, ai, solo) } as typeof raws);
    setOff([...off, ai]);
  }
  const { toggle, ask } = useAiToggle({ id: "new", team, solo, onAdd: (ai) => setOff(off.filter((a) => a !== ai)), onDrop: drop });

  useEffect(() => {
    backend.baseFolder().then(setBase);
  }, [backend]);

  const name = cleanTopic(topic);
  const dir = dirName ?? defaultFolderName(name);
  const folder = picked ?? (dir.trim() && base ? uniqueFolder(base, dir, rooms.map((r) => r.folder)) : "");
  // 경로에 한글이 있으면 만들지 않는다. 이름을 고치거나 다른 자리를 고르게 한다.
  const hangul = hasHangul(folder);
  const ready = name !== "" && folder !== "" && !hangul && on.length > 0 && !busy;

  async function pick() {
    const p = await backend.pickFolder();
    if (p) setPicked(p);
  }
  async function create() {
    if (!ready) return;
    setBusy(true);
    const room: Room = { id: newId(), topic: name, folder, createdAt: now(), ...team, last: null, mode };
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
        className={"sheet new-team" + (editing && !solo ? " editing" : "")}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-room-title"
        onSubmit={(e) => { e.preventDefault(); create(); }}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <h2 id="new-room-title">{t.common.newRoom}</h2>
        {/* 팀 방은 좌우 두 칸으로 편다: 왼쪽에 방의 정보, 오른쪽에 역할. 세로로 길어 스크롤하던 것을 한 화면에 담는다. */}
        <div className="new-cols">
        <RoomFields topic={topic} setTopic={setTopic} picked={picked} dir={dir} setDirName={setDirName} hangul={hangul} folder={folder} pick={pick} mode={mode} setMode={setMode}>
          <fieldset className="field">
            <legend>AI</legend>
            <AiChecks on={on} can={found} onToggle={toggle} />
          </fieldset>
          {ask}
          <PickBar id="new-pick" team={team} setTeam={setTeam} solo={solo} />
        </RoomFields>
        {on.length > 0 && <NewRoles editing={editing} setEditing={setEditing} team={team} setTeam={setTeam} catalog={catalog} solo={solo} />}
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

function RoomFields({ topic, setTopic, picked, dir, setDirName, hangul, folder, pick, mode, setMode, children }: {
  topic: string; setTopic: (topic: string) => void; picked: string | null; dir: string;
  setDirName: (dir: string) => void; hangul: boolean; folder: string; pick: () => Promise<void>;
  mode: ReturnType<typeof parseRoomMode>; setMode: (mode: ReturnType<typeof parseRoomMode>) => void;
  children: ReactNode;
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
    {children}
    </div>
  );
}

/** 역할: 추천으로 채운 목록. 바꾸기를 누르면 팀은 역할 창과 같은 표로, 1:1은 답하는 AI와 추론 수준, 모델로 고친다. */
function NewRoles({ editing, setEditing, team, setTeam, catalog, solo }: {
  editing: boolean; setEditing: (editing: boolean) => void; team: Team; setTeam: (team: Team) => void; catalog: Catalog; solo: boolean;
}) {
  const t = useT();
  return (
    <div className="field new-col" id="new-roles">
      <div className="row between">
        <span>{t.common.roles}</span>
        {editing ? (
          // 고친 것은 그대로 두고 목록으로 돌아간다.
          <span className="row">
            <button type="button" className="small" id={solo ? "new-solo-recommend" : "new-team-recommend"} onClick={() => setTeam(release(team))}>{t.common.resetRecommended}</button>
            <button type="button" className="small" id="new-roles-done" onClick={() => setEditing(false)}>{t.common.done}</button>
          </span>
        ) : (
          <button type="button" className="small" id="new-roles-edit" onClick={() => setEditing(true)}>{t.common.change}</button>
        )}
      </div>
      {solo ? (
        <>
          <div className="panel">
            <ul className="roles detailed"><RoleRow role="lead" ai={team.roles.lead} detail={roleDetail(team, "lead", catalog)} /></ul>
          </div>
          {editing && <SoloFields id="new-solo" team={team} setTeam={setTeam} catalog={catalog} />}
        </>
      ) : editing ? (
        <TeamTable id="new-team" team={team} setTeam={setTeam} catalog={catalog} />
      ) : (
        <>
          <div className="panel"><RoleList roles={team.roles} detail={(role) => roleDetail(team, role, catalog)} /></div>
          <NoCross team={team} />
        </>
      )}
    </div>
  );
}
