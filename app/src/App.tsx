import { useEffect, useRef, useState } from "react";
import type { Backend } from "./backend";
import { Glyph, RoleIcon } from "./icons";
import { AIS, AI_CMD, AI_NAME, ROLES, ROLE_NAME, recommendRoles, type Ai, type Roles } from "./roles";
import { cleanTopic, leaf, uniqueFolder, type Message, type Room } from "./rooms";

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

function NewRoom({ backend, rooms, onClose, onCreated }: { backend: Backend; rooms: Room[]; onClose: () => void; onCreated: (room: Room) => void }) {
  const [topic, setTopic] = useState("");
  const [base, setBase] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [found, setFound] = useState<Ai[] | null>(null);
  const [on, setOn] = useState<Ai[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    backend.baseFolder().then(setBase);
    Promise.all(AIS.map((ai) => backend.which(AI_CMD[ai]))).then((paths) => {
      const have = AIS.filter((_, i) => paths[i]);
      setFound(have);
      setOn(have);
    });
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
    const room: Room = { id: newId(), topic: name, folder, createdAt: now(), ais: on, roles: recommendRoles(on), last: null };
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
              const missing = !found?.includes(ai);
              return (
                <label key={ai} className="pick">
                  <input
                    type="checkbox"
                    data-ai={ai}
                    checked={checked}
                    disabled={missing || (checked && on.length === 1)}
                    onChange={() => setOn(AIS.filter((a) => (a === ai ? !checked : on.includes(a))))}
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

function Composer({ onSend }: { onSend: (body: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const body = text.trim();
  async function send() {
    if (!body) return;
    setText("");
    await onSend(body);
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
          <button type="submit" id="send" className="icon primary" aria-label="보내기" disabled={!body}>
            <Glyph name="up" />
          </button>
        </div>
      </div>
    </form>
  );
}

export default function App({ backend }: { backend: Backend }) {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [creating, setCreating] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    backend.listRooms().then((list) => {
      setRooms(list);
      setCurrentId(list[0]?.id ?? null);
    });
  }, [backend]);

  useEffect(() => {
    setMessages([]);
    if (!currentId) return;
    let stale = false;
    backend.listMessages(currentId).then((list) => { if (!stale) setMessages(list); });
    return () => { stale = true; };
  }, [backend, currentId]);

  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [messages]);

  const room = rooms?.find((r) => r.id === currentId) ?? null;
  const patch = (id: string, change: Partial<Room>) => setRooms((list) => list!.map((r) => (r.id === id ? { ...r, ...change } : r)));

  async function saveTopic(topic: string) {
    await backend.setTopic(room!.id, topic);
    patch(room!.id, { topic });
  }
  async function say(body: string) {
    const draft = { id: newId(), roomId: room!.id, author: "user" as const, ai: null, role: null, body, createdAt: now() };
    const seq = await backend.addMessage(draft);
    setMessages((list) => (draft.roomId === currentId ? [...list, { ...draft, seq }] : list));
    patch(draft.roomId, { last: body });
  }

  return (
    <div className="app">
      <nav className="side">
        <div className="brand">택권 비서실</div>
        <button id="new-room" className="wide" onClick={() => setCreating(true)}>새 방</button>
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
      </nav>

      <main className="chat">
        {room && (
          <>
            <Topic room={room} onSave={saveTopic} />
            <div className="log" id="log">
              {messages.map((m) => (
                <div key={m.id} className={"line " + (m.author === "user" ? "mine" : "theirs")}>
                  <p className="bubble">{m.body}</p>
                </div>
              ))}
              <div ref={end} />
            </div>
            <Composer key={room.id} onSend={say} />
          </>
        )}
      </main>

      <aside className="info">
        {room && (
          <section id="room-roles">
            <h2>역할</h2>
            <RoleList roles={room.roles} />
          </section>
        )}
      </aside>

      {creating && rooms && (
        <NewRoom
          backend={backend}
          rooms={rooms}
          onClose={() => setCreating(false)}
          onCreated={(created) => {
            setRooms([created, ...rooms]);
            setCurrentId(created.id);
            setCreating(false);
          }}
        />
      )}
    </div>
  );
}
