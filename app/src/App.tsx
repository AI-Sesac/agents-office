import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Backend } from "./backend";
import { Glyph, RoleIcon } from "./icons";
import { AIS, AI_CMD, AI_NAME, LEVELS, LEVEL_NAME, READY, ROLES, ROLE_NAME, otherReviewer, recommendLevels, recommendRoles, turnOff, type Ai, type Level, type Role, type Roles, type Team } from "./roles";
import { cleanTopic, leaf, uniqueFolder, type Message, type Room } from "./rooms";
import { checkAll, LOGIN, type AiStatus, type Statuses } from "./status";
import { createTalk, type Live, type Problem } from "./talk";

const STATUS_NAME: Record<AiStatus, string> = { ok: "연결됨", login: "로그인 필요", missing: "설치 필요" };
const PROBLEM_NAME: Record<Problem, string> = { auth: "로그인 필요", limit: "한도 초과", failed: "답을 받지 못했어요" };
/** 방에서 켤 수 있는 AI: 대화가 붙어 있고 연결된 것. */
const usable = (statuses: Statuses | null) => AIS.filter((ai) => READY.includes(ai) && statuses?.[ai] === "ok");

function doing(live: Live): string {
  if (live.text) return "";
  if (!live.tool) return "생각 중";
  if (/^(Read|Grep|Glob)$/.test(live.tool)) return "읽는 중";
  if (/^(Write|Edit|NotebookEdit)$/.test(live.tool)) return "고치는 중";
  if (/^Web/.test(live.tool)) return "찾는 중";
  return "작업 중";
}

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

function RoleList({ roles }: { roles: Roles }) {
  return (
    <ul className="roles">
      {ROLES.map((role) => (
        <li key={role} data-role={role}>
          <span className="role">
            <RoleIcon role={role} />
            {ROLE_NAME[role]}
          </span>
          <Who ai={roles[role]} />
        </li>
      ))}
    </ul>
  );
}

function NewRoom({ backend, rooms, statuses, onClose, onCreated }: { backend: Backend; rooms: Room[]; statuses: Statuses | null; onClose: () => void; onCreated: (room: Room) => void }) {
  const [topic, setTopic] = useState("");
  const [base, setBase] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const found = usable(statuses);
  const [off, setOff] = useState<Ai[]>([]);
  const on = found.filter((ai) => !off.includes(ai));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    backend.baseFolder().then(setBase);
  }, [backend]);

  const name = cleanTopic(topic);
  const folder = picked ?? (name && base ? uniqueFolder(base, name, rooms.map((r) => r.folder)) : "");
  const ready = name !== "" && folder !== "" && on.length > 0 && !busy;

  async function pick() {
    const p = await backend.pickFolder();
    if (p) setPicked(p);
  }
  async function create() {
    if (!ready) return;
    setBusy(true);
    const room: Room = { id: newId(), topic: name, folder, createdAt: now(), ais: on, roles: recommendRoles(on), levels: recommendLevels(), last: null };
    try {
      await backend.createRoom(room);
      onCreated(room);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-room-title"
        onSubmit={(e) => { e.preventDefault(); create(); }}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <h2 id="new-room-title">새 방</h2>
        <label className="field">
          <span>주제</span>
          <input id="new-topic" autoFocus value={topic} onChange={(e) => setTopic(e.target.value)} />
        </label>
        <div className="field">
          <span id="new-folder-label">폴더</span>
          <div className="row">
            <output id="new-folder" className="box" aria-labelledby="new-folder-label">{leaf(folder)}</output>
            <button type="button" id="new-folder-pick" onClick={pick}>바꾸기</button>
          </div>
        </div>
        <fieldset className="field">
          <legend>AI</legend>
          <div className="checks">
            {AIS.map((ai) => {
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
                  <span className="tick"><Glyph name="check" size={16} width={3} /></span>
                  <Who ai={ai} off={!checked} />
                </label>
              );
            })}
          </div>
        </fieldset>
        {on.length > 0 && (
          <div className="field">
            <span>역할</span>
            <div className="panel"><RoleList roles={recommendRoles(on)} /></div>
          </div>
        )}
        <div className="actions">
          <button type="button" id="new-cancel" onClick={onClose}>취소</button>
          <button type="submit" id="new-create" className="primary" disabled={!ready}>만들기</button>
        </div>
      </form>
    </div>
  );
}

/** 역할 화면: 역할을 행, AI를 열로 둔 표. 행마다 AI 하나와 생각 깊이를 고른다. 열 머리의 체크로 AI를 켜고 끈다. */
function RoleSheet({ room, statuses, onSave, onClose }: { room: Room; statuses: Statuses | null; onSave: (team: Team) => Promise<void>; onClose: () => void }) {
  const [team, setTeam] = useState<Team>({ ais: room.ais, roles: room.roles, levels: room.levels });
  const [busy, setBusy] = useState(false);
  const { ais: on, roles, levels } = team;
  // 이미 켠 AI는 지금 연결이 끊겼어도 끌 수 있어야 한다. 새로 켜는 것은 연결된 AI만.
  const can = usable(statuses);
  const suggest = otherReviewer(roles, on);

  function toggle(ai: Ai) {
    if (on.includes(ai)) {
      const next = turnOff(roles, on, ai);
      setTeam({ ais: next.on, roles: next.roles, levels });
    }
    else setTeam({ ...team, ais: AIS.filter((a) => a === ai || on.includes(a)) });
  }
  async function save() {
    setBusy(true);
    try {
      await onSave(team);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="sheet wide" role="dialog" aria-modal="true" aria-labelledby="roles-title" onSubmit={(e) => { e.preventDefault(); save(); }} onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h2 id="roles-title">역할</h2>
        <table className="team" id="team">
          <thead>
            <tr>
              <td />
              {AIS.map((ai) => {
                const checked = on.includes(ai);
                return (
                  <th key={ai} scope="col">
                    <label className="pick">
                      <input type="checkbox" data-ai={ai} checked={checked} disabled={checked ? on.length === 1 : !can.includes(ai)} onChange={() => toggle(ai)} />
                      <span className="tick"><Glyph name="check" size={16} width={3} /></span>
                      <Who ai={ai} off={!checked} />
                    </label>
                  </th>
                );
              })}
              <th scope="col" className="plain">생각 깊이</th>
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
                  <select aria-label={`${ROLE_NAME[role]} 생각 깊이`} value={levels[role]} onChange={(e) => setTeam({ ...team, levels: { ...levels, [role]: e.target.value as Level } })}>
                    {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_NAME[l]}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {suggest && (
          <div className="notice" id="team-notice">
            <span>만들기와 검토가 같아요</span>
            <button type="button" id="team-fix" onClick={() => setTeam({ ...team, roles: { ...roles, review: suggest } })}>검토를 {AI_NAME[suggest]}에게</button>
          </div>
        )}
        <div className="actions spread">
          <button type="button" id="team-recommend" onClick={() => setTeam({ ais: on, roles: recommendRoles(on), levels: recommendLevels() })}>추천으로</button>
          <div className="row">
            <button type="button" id="team-cancel" onClick={onClose}>취소</button>
            <button type="submit" id="team-save" className="primary" disabled={busy}>저장</button>
          </div>
        </div>
      </form>
    </div>
  );
}

function Topic({ room, onSave }: { room: Room; onSave: (topic: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => setDraft(null), [room.id]);

  if (draft === null) {
    return (
      <header className="head">
        <h1 id="topic">{room.topic}</h1>
        <button id="topic-edit" className="icon" aria-label="주제 바꾸기" onClick={() => setDraft(room.topic)}>
          <Glyph name="pencil" />
        </button>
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
        if (name !== room.topic) await onSave(name);
        setDraft(null);
      }}
      onKeyDown={(e) => e.key === "Escape" && setDraft(null)}
    >
      <input id="topic-input" aria-label="주제" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} />
      <button type="submit" id="topic-save" className="primary" disabled={!name}>저장</button>
      <button type="button" id="topic-cancel" onClick={() => setDraft(null)}>취소</button>
    </form>
  );
}

function Composer({ busy, onSend, onStop }: { busy: boolean; onSend: (body: string) => void; onStop: () => void }) {
  const [text, setText] = useState("");
  const body = text.trim();
  function send() {
    if (!body || busy) return;
    setText("");
    onSend(body);
  }
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <div className="inbox">
        <textarea
          id="msg"
          aria-label="메시지"
          placeholder="메시지"
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // 한글을 조합하는 중의 Enter는 글자를 확정하는 것이다. 보내지 않는다.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
          }}
        />
        <div className="row end">
          {busy ? (
            <button type="button" id="stop" className="icon primary" aria-label="멈추기" onClick={onStop}>
              <Glyph name="stop" />
            </button>
          ) : (
            <button type="submit" id="send" className="icon primary" aria-label="보내기" disabled={!body}>
              <Glyph name="up" />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

function AiSays({ ai, role, text, note }: { ai: Ai; role: Role; text: string; note?: string }) {
  return (
    <div className="line theirs">
      <div className="said">
        <div className="by">
          <Who ai={ai} />
          <span className="role"><RoleIcon role={role} size={16} />{ROLE_NAME[role]}</span>
          {note && <span className="note">{note}</span>}
        </div>
        {text && <p className="bubble">{text}</p>}
      </div>
    </div>
  );
}

function AiList({ statuses, action }: { statuses: Statuses | null; action?: (ai: Ai, status: AiStatus) => React.ReactNode }) {
  return (
    <ul className="ais">
      {AIS.map((ai) => {
        const status = statuses?.[ai];
        return (
          <li key={ai} data-ai={ai} data-status={status ?? ""}>
            <Who ai={ai} off={status !== "ok"} />
            <span className="row">
              <span className={"status " + (status ?? "")}>{status ? STATUS_NAME[status] : ""}</span>
              {status && action?.(ai, status)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function AiSetup({ backend, statuses, onFind, onClose }: { backend: Backend; statuses: Statuses | null; onFind: () => void; onClose: () => void }) {
  // 로그인하는 중인 AI와 그 실행. 브라우저에서 허용하면 명령이 스스로 끝난다.
  const [login, setLogin] = useState<{ ai: Ai; runId: string } | null>(null);
  async function start(ai: Ai) {
    const runId = `login-${crypto.randomUUID()}`;
    setLogin({ ai, runId });
    try {
      await backend.runCli({ runId, cmd: AI_CMD[ai], args: LOGIN[ai]!, prompt: "" }, () => {});
    } catch {
      // 취소했거나 실패했다. 어느 쪽이든 상태를 다시 보면 드러난다.
    }
    setLogin(null);
    onFind();
  }
  const button = (ai: Ai, status: AiStatus) => {
    if (login?.ai === ai) return <button type="button" className="small" data-login-cancel={ai} onClick={() => backend.cancel(login.runId)}>취소</button>;
    if (status === "login" && LOGIN[ai]) return <button type="button" className="small" data-login={ai} disabled={!!login} onClick={() => start(ai)}>로그인</button>;
    return null;
  };
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="ai-setup-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h2 id="ai-setup-title">AI 연결</h2>
        <div id="ai-setup"><AiList statuses={statuses} action={button} /></div>
        <div className="actions spread">
          <button type="button" id="ai-find" onClick={onFind} disabled={!statuses}>다시 찾기</button>
          <button type="button" id="ai-close" className="primary" autoFocus onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}

export default function App({ backend }: { backend: Backend }) {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [statuses, setStatuses] = useState<Statuses | null>(null);
  const [sheet, setSheet] = useState<"room" | "ai" | "roles" | null>(null);
  const [, redraw] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const current = useRef<string | null>(null);
  current.current = currentId;

  const talk = useMemo(
    () =>
      createTalk(backend, (roomId, what) => {
        if (what === "live") return redraw((n) => n + 1);
        backend.listRooms().then(setRooms);
        if (roomId === current.current) backend.listMessages(roomId).then((list) => roomId === current.current && setMessages(list));
      }),
    [backend],
  );

  const find = useCallback(() => {
    setStatuses(null);
    return checkAll(backend).then((found) => {
      setStatuses(found);
      return found;
    });
  }, [backend]);

  useEffect(() => {
    backend.listRooms().then((list) => {
      setRooms(list);
      setCurrentId(list[0]?.id ?? null);
    });
    // 쓸 수 있는 AI가 하나도 없으면 연결 화면부터 보여 준다.
    find().then((found) => usable(found).length === 0 && setSheet("ai"));
  }, [backend, find]);

  useEffect(() => {
    setMessages([]);
    if (!currentId) return;
    let stale = false;
    backend.listMessages(currentId).then((list) => { if (!stale) setMessages(list); });
    return () => { stale = true; };
  }, [backend, currentId]);

  const room = rooms?.find((r) => r.id === currentId) ?? null;
  const { live, problem } = talk.state(currentId ?? "");
  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [messages, live?.text, problem]);

  async function saveTopic(topic: string) {
    await backend.setTopic(room!.id, topic);
    setRooms((list) => list!.map((r) => (r.id === room!.id ? { ...r, topic } : r)));
  }

  return (
    <div className="app">
      <nav className="side">
        <div className="brand">택권 비서실</div>
        <button id="new-room" className="wide" onClick={() => setSheet("room")}>새 방</button>
        <ul className="rooms" id="rooms">
          {rooms?.map((r) => (
            <li key={r.id}>
              <button className="room" aria-current={r.id === currentId} onClick={() => setCurrentId(r.id)}>
                <b>{r.topic}</b>
                {r.last && <small>{r.last}</small>}
              </button>
            </li>
          ))}
        </ul>
        <section className="mine" id="my-ais">
          <div className="row between">
            <h2>내 AI</h2>
            <button id="ai-manage" className="small" onClick={() => setSheet("ai")}>관리</button>
          </div>
          <AiList statuses={statuses} />
        </section>
      </nav>

      <main className="chat">
        {room && (
          <>
            <Topic room={room} onSave={saveTopic} />
            <div className="log" id="log">
              {messages.map((m) =>
                m.author === "ai" && m.ai && m.role ? (
                  <AiSays key={m.id} ai={m.ai} role={m.role} text={m.body} />
                ) : (
                  <div key={m.id} className="line mine">
                    <p className="bubble">{m.body}</p>
                  </div>
                ),
              )}
              {live && <div id="live"><AiSays ai={live.ai} role={live.role} text={live.text} note={doing(live)} /></div>}
              {problem && (
                <div className="problem" id="problem" data-problem={problem}>
                  <span>{PROBLEM_NAME[problem]}</span>
                  <button id="retry" className="small" onClick={() => talk.retry(room)}>다시</button>
                </div>
              )}
              <div ref={end} />
            </div>
            <Composer key={room.id} busy={!!live} onSend={(body) => talk.say(room, body)} onStop={() => talk.stop(room.id)} />
          </>
        )}
      </main>

      <aside className="info">
        {room && (
          <section id="room-roles">
            <div className="row between">
              <h2>역할</h2>
              <button id="roles-edit" className="small" disabled={!!live} onClick={() => setSheet("roles")}>바꾸기</button>
            </div>
            <RoleList roles={room.roles} />
          </section>
        )}
      </aside>

      {sheet === "room" && rooms && (
        <NewRoom
          backend={backend}
          rooms={rooms}
          statuses={statuses}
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
          onClose={() => setSheet(null)}
          onSave={async (team) => {
            await backend.setTeam(room.id, team);
            setRooms((list) => list!.map((r) => (r.id === room.id ? { ...r, ...team } : r)));
            setSheet(null);
          }}
        />
      )}
      {sheet === "ai" && <AiSetup backend={backend} statuses={statuses} onFind={find} onClose={() => setSheet(null)} />}
    </div>
  );
}
