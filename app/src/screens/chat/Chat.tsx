import { useT } from "../../hooks/useT";
import { memo, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { atQuery, dropAt, fileName, isImage, matchFiles } from "../../attach";
import { Md } from "../../markdown";
import type { Backend } from "../../backend";
import { ACTION, EFFECT, allowKey, shownKind, takesFiles, type Confirm, type ConfirmKind, type DeletePreview } from "../../confirm";
import { Glyph, RoleIcon, type GlyphName } from "../../icons";
import { ROLE_NAME, type Ai, type Role } from "../../roles";
import { type Message, type Room } from "../../rooms";
import { snippet, speaker } from "../../reply";
import { matchSkills, putSkill, slashQuery, type Skill } from "../../skills";
import { type Queued, type Waiting } from "../../talk";
import { clock, deleteFilePaths, filterMap, jump, mapFrom, mapLayout, oneLine, span } from "../../chatview";
import { Chip } from "../../components/Chip";
import { Elapsed } from "../../components/Elapsed";
import { CloseButton } from "../../components/CloseButton";
import { Veil } from "../../components/Veil";
import { Who } from "../../components/Who";

/** 입력칸에 쓰다 만 글과 붙인 파일. */
export type Draft = { text: string; files: string[] };
const NO_DRAFT: Draft = { text: "", files: [] };

/**
 * 입력창. 상자 하나에 붙인 파일, 글, + 버튼, 보내기 버튼이 있다. (docs/기획서.md 7.1)
 * 파일을 넣는 길은 넷이다: + 버튼, 끌어다 놓기, @로 방 폴더의 파일 고르기, 붙여넣기.
 */
export function Composer({ backend, room, drafts, busy, since, suggest, pull, reply, onReply, onSend, onStop }: { backend: Backend; room: Room; drafts: Map<string, Draft>; busy: boolean; since: number | null; suggest: string | null; pull: { n: number; body: string; files: string[] }; reply: Message | null; onReply: (m: Message | null) => void; onSend: (body: string, files: string[], replyTo: string | null) => void; onStop: () => void }) {
  const t = useT();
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
      {skillHits.length > 0 && <SkillChoices skillHits={skillHits} active={active} pickSkill={pickSkill} />}
      {skillHits.length === 0 && matches.length > 0 && <FileChoices matches={matches} active={active} pickAt={pickAt} />}
      <div className="inbox">
        {reply && <Replying reply={reply} onReply={onReply} />}
        {files.length > 0 && <AttachmentChips files={files} change={change} />}
        <textarea
          id="msg"
          ref={input}
          aria-label={t.chat.message}
          placeholder={suggest ?? t.chat.message}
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
        <ComposerTools attach={attach} backend={backend} text={text} suggest={suggest} busy={busy} since={since} body={body} files={files} onStop={onStop} />
      </div>
    </form>
  );
}

function SkillChoices({ skillHits, active, pickSkill }: { skillHits: Skill[]; active: number; pickSkill: (name: string) => void; }) {
  return (
    <ul className="at skills" id="slash-list" role="listbox">
      {skillHits.map((s, i) => (
        <li key={s.name} role="option" aria-selected={i === active % skillHits.length} data-skill={s.name} onMouseDown={(e) => { e.preventDefault(); pickSkill(s.name); }}>
          <b>/{s.name}</b>
          {s.description && <span>{s.description}</span>}
        </li>
      ))}
    </ul>
  );
}

function FileChoices({ matches, active, pickAt }: { matches: string[]; active: number; pickAt: (path: string) => void; }) {
  return (
    <ul className="at" id="at-list" role="listbox">
      {matches.map((n, i) => (
        <li key={n} role="option" aria-selected={i === active % matches.length} data-file={n} onMouseDown={(e) => { e.preventDefault(); pickAt(n); }}>
          <Glyph name={isImage(n) ? "image" : "file"} />
          {fileName(n)}
        </li>
      ))}
    </ul>
  );
}

function Replying({ reply, onReply }: { reply: Message; onReply: (m: Message | null) => void; }) {
  const t = useT();
  return (
    <div className="replying" id="replying" data-reply-to={reply.id}>
      <Glyph name="reply" size={18} />
      <div><b>{speaker(reply)}</b><span>{snippet(reply)}</span></div>
      <button type="button" className="bare" id="reply-cancel" aria-label={t.chat.cancelReply} onClick={() => onReply(null)}>
        <Glyph name="x" size={16} />
      </button>
    </div>
  );
}

function AttachmentChips({ files, change }: { files: string[]; change: (f: (d: Draft) => Partial<Draft>) => void; }) {
  return (
    <div className="chips" id="chips">
      {files.map((f) => <Chip key={f} path={f} onRemove={() => change((d) => ({ files: d.files.filter((x) => x !== f) }))} />)}
    </div>
  );
}

function ComposerTools({ attach, backend, text, suggest, busy, since, body, files, onStop }: {
  attach: (sources: string[]) => Promise<void>; backend: Backend; text: string; suggest: string | null;
  busy: boolean; since: number | null; body: string; files: string[]; onStop: () => void;
}) {
  const t = useT();
  return (
    <div className="row between">
      <button type="button" id="attach" className="icon" aria-label={t.chat.attach} onClick={async () => attach(await backend.pickFiles())}>
        <Glyph name="plus" />
      </button>
      {!text && suggest && <kbd className="tab-hint" id="next-tab">Tab</kbd>}
      <div className="row">
        {/* 일하는 동안: 도는 표시, "작업 중", 흐른 시간. 대화를 위로 올려 읽는 중이어도 여기서 보인다. */}
        {busy && since !== null && (
          <span className="working" id="working">
            <i className="dot s-working" />{t.chat.working}<Elapsed key={since} since={since} />
          </span>
        )}
        {busy && (
          <button type="button" id="stop" className={"icon" + (body || files.length > 0 ? "" : " primary")} aria-label={t.chat.stop} title={t.chat.stop} onClick={onStop}>
            <Glyph name="stop" />
          </button>
        )}
        {(!busy || body || files.length > 0) && (
          <button type="submit" id="send" className="icon primary" aria-label={t.chat.send} disabled={!body && files.length === 0}>
            <Glyph name="up" />
          </button>
        )}
      </div>
    </div>
  );
}

const CARD_GLYPH: Record<Exclude<ConfirmKind, "plan">, GlyphName> = {
  delete: "trash", export: "external", install: "download", uninstall: "trash",
  publish: "upgrade", pay: "alert", run: "terminal", start: "terminal", halt: "stop", browse: "external",
};

function DeleteFiles({ folder, detail, summary, preview }: { folder: string; detail: string; summary: string; preview: DeletePreview | null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const files = useMemo(() => deleteFilePaths(folder, detail), [folder, detail]);
  const linkOnly = (i: number) => preview?.links.includes(i) && <> <small data-delete-link>{t.chat.deleteLinkOnly}</small></>;
  return (
    <>
      <ul className="files">{files.map(({ short }, i) => <li key={i}>{short}{linkOnly(i)}</li>)}</ul>
      {!!preview?.affected.length && <span data-delete-affected>{t.chat.deleteAffected(preview.affected.length)}</span>}
      <button type="button" className="small" data-file-details aria-label={t.common.actionOn(t.chat.fileDetails, summary)} aria-haspopup="dialog"
        onClick={(e) => { e.currentTarget.focus(); setOpen(true); }}>{t.chat.fileDetails}</button>
      {open && createPortal(
        <Veil onClose={close}>
          <div id="file-details" className="sheet" role="dialog" aria-modal="true" aria-labelledby="file-details-title"
            onKeyDown={(e) => {
              if (e.key !== "Escape" || e.nativeEvent.isComposing || e.keyCode === 229) return;
              e.stopPropagation();
              close();
            }}>
            <div className="sheet-head">
              <h2 id="file-details-title">{t.chat.filesToDelete}</h2>
              <CloseButton id="file-details-close" onClose={close} />
            </div>
            <ul tabIndex={0}>
              {files.map(({ full, short }, i) => (
                <li key={i}>{full.endsWith(short) && short
                  ? <>{full.slice(0, -short.length)}<strong>{short}</strong></>
                  : full}{linkOnly(i)}</li>
              ))}
            </ul>
            {!!preview?.affected.length && (
              <>
                <h3 id="file-details-affected-title">{t.chat.deleteAffectedTitle}</h3>
                <ul id="file-details-affected" aria-labelledby="file-details-affected-title" tabIndex={0}>
                  {preview.affected.map((path) => <li key={path}>{path}</li>)}
                </ul>
              </>
            )}
          </div>
        </Veil>,
        document.body,
      )}
    </>
  );
}

/** 확인 카드 하나. 무엇을 하는지, 하면 어떻게 되는지, 실행과 나중에. 나중에로 둔 카드는 삭제할 수 있다. (docs/기획서.md 6.5) */
export function Card({ card, folder, previewDelete, onDecide, onDismiss }: {
  card: Confirm;
  folder: string;
  previewDelete: Backend["previewDelete"];
  onDecide: (approve: boolean, remember?: boolean, deleteStamp?: string) => void;
  onDismiss: () => void;
}) {
  const t = useT();
  const waiting = card.status === "pending" || card.status === "later";
  const checkingDelete = waiting && card.kind === "delete";
  const [value, setPreview] = useState<DeletePreview | string>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!checkingDelete) return;
    let stale = false;
    void previewDelete(card.id).then(
      (preview) => { if (!stale) setPreview(preview); },
      (error) => { if (!stale) setPreview(String(error)); },
    );
    return () => { stale = true; };
  }, [card.id, checkingDelete, previewDelete, attempt]);
  const checked = value && typeof value !== "string" ? value : null;
  // 실행 카드의 프로그램을 이 방에서 계속 허용한다. 무엇이든 돌릴 수 있는 프로그램은 고를 수 없다.
  const key = allowKey(card);
  const kind = shownKind(card);
  const remember = key && (kind === "browse" ? t.chat.allow : t.chat.allowCommand(key));
  return (
    <li className={"card " + card.status} data-card={card.id} data-kind={card.kind} data-status={card.status}>
      <b>{kind === "plan" ? <RoleIcon role="lead" size={18} /> : <Glyph name={CARD_GLYPH[kind]} size={18} />}<span>{card.summary}</span></b>
      <span className="effect">{EFFECT[kind]}</span>
      {card.kind === "delete" ? (
        <DeleteFiles folder={folder} detail={card.detail} summary={card.summary} preview={checked} />
      ) : takesFiles(card.kind) ? (
        <ul className="files">{card.detail.split("\n").map((f) => <li key={f}>{fileName(f)}</li>)}</ul>
      ) : card.kind === "plan" || card.kind === "halt" || card.kind === "browse" ? (
        <details>
          <summary>{kind === "browse" ? t.chat.address : t.chat.details}</summary>
          <pre>{card.detail}</pre>
        </details>
      ) : (
        <pre>{card.detail}</pre>
      )}
      {checkingDelete && card.result === "delete_changed" && <span role="status" data-delete-changed>{t.chat.deleteChanged}</span>}
      {checkingDelete && !checked && (
        <>
          <span role="status" data-delete-preview={value === undefined ? "checking" : value === "linked_parent" ? "linked_parent" : "failed"}>
            {value === undefined ? t.chat.deleteChecking : value === "linked_parent" ? t.chat.deleteLinkedParent : t.chat.deleteCheckFailed}
          </span>
          {value !== undefined && <button type="button" className="small" data-delete-retry aria-label={t.common.actionOn(t.common.retry, card.summary)} onClick={() => { setPreview(undefined); setAttempt((n) => n + 1); }}>{t.common.retry}</button>}
        </>
      )}
      {waiting ? (
        <div className="row">
          <button className="primary grow" data-approve aria-label={t.common.actionOn(ACTION[kind], card.summary)} disabled={checkingDelete && !checked?.stamp}
            onClick={() => onDecide(true, undefined, checked?.stamp)}>{ACTION[kind]}</button>
          {remember && <button data-remember aria-label={t.common.actionOn(remember, card.summary)} onClick={() => onDecide(true, true)}>{remember}</button>}
          {card.status === "pending" && <button data-later aria-label={t.common.actionOn(t.common.later, card.summary)} onClick={() => onDecide(false)}>{t.common.later}</button>}
          {card.status === "later" && <button data-dismiss aria-label={t.common.actionOn(t.common.delete, card.summary)} onClick={onDismiss}>{t.common.delete}</button>}
        </div>
      ) : (
        // 승인한 실행 카드는 작업 줄에서 차례를 기다린다.
        <span className="note"><i className={card.status === "approved" ? "dot s-waiting" : "dot s-working"} />{card.status === "approved" ? t.chat.waiting : t.chat.running}</span>
      )}
    </li>
  );
}

/** 말 아래의 버튼 줄: 답글, 복사, 남긴 시각. 평소에는 숨어 있다가 그 말에 포인터를 올리거나 키보드로 닿으면 보인다. */
export function Acts({ id, number, at, onReply, onCopy }: { id: string; number: number; at: string; onReply?: () => void; onCopy: () => Promise<void> }) {
  const t = useT();
  const description = `message-action-${id}`;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <div className="acts">
      <span className="sr-only" id={description}>{t.chat.messageNumber(number)}</span>
      {onReply && <button type="button" className="bare act" aria-label={t.common.reply} aria-describedby={description} data-reply={id} onClick={onReply}>
        <Glyph name="reply" size={18} />
      </button>}
      <button type="button" className="bare act" aria-label={t.common.copy} aria-describedby={description} data-copy={id} data-copied={copied || undefined} onClick={() => onCopy().then(() => setCopied(true))}>
        <Glyph name={copied ? "check" : "copy"} size={18} />
      </button>
      {clock(at, new Date(), true) && <time className="when" data-when={id} dateTime={at}>{clock(at, new Date(), true)}</time>}
    </div>
  );
}

export { anchorOf, boxOf, jump } from "../../chatview";

/** 답글이 가리킨 말. 누르면 그 말로 간다. */
export function Quote({ to, onGo = jump }: { to: Message; onGo?: (id: string) => void }) {
  return (
    <button type="button" className="quote" data-quote={to.id} onClick={() => onGo(to.id)}>
      <b>{speaker(to)}</b>
      <span>{snippet(to)}</span>
    </button>
  );
}

const MapRow = memo(function MapRow({ m, n, active, go }: {
  m: Message; n: number; active: boolean; dayTick: string; go: (id: string) => void;
}) {
  useT();
  return (
    <li>
      <button type="button" data-map-row={m.id} aria-current={active} onClick={() => go(m.id)}>
        <span className="n">{n}</span>
        <span className="text">{oneLine(m)}</span>
        <time>{clock(m.createdAt)}</time>
      </button>
    </li>
  );
});

/**
 * 대화 맵: 대화창 오른쪽 끝에 내 말마다 눈금 하나. 지금 보고 있는 자리의 눈금은 길고 진하다.
 * 눈금에 포인터를 올리거나 키보드로 닿으면 내 말 목록이 뜨고, 찾기로 거를 수 있다. 누르면 그 말로 간다.
 */
export const ChatMap = memo(function ChatMap({ users, spot, onGo, dayTick }: { users: Message[]; spot: number; onGo: (id: string) => void; dayTick: string }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => {
    clearTimeout(openTimer.current);
    clearTimeout(closeTimer.current);
  }, []);
  // 긴 방에서는 숨겨진 목록의 줄을 처음 열 때 그린다.
  const showRows = users.length <= 100 || opened;
  const rows = useMemo(() => showRows ? filterMap(users, query) : [], [users, query, showRows]);
  const list = useRef<HTMLUListElement>(null);
  // 눈금의 띠는 대화 칸 안에 머문다. 칸의 높이를 재서 위아래로 32px씩 남긴 만큼만 쓴다. 분할이나 작은 창에서는 눈금을 덜 그린다.
  const nav = useRef<HTMLElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const box = nav.current?.parentElement;
    if (!box) return;
    const fit = () => setRoom(Math.max(0, box.clientHeight - 64));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  const { max, pitch } = mapLayout(room, users.length);
  // 눈금은 지금 위치 둘레의 max개만 그린다. 구간은 지금 위치가 끝에 가까워질 때만 따라 움직인다.
  const [was, setWas] = useState(0);
  const from = mapFrom(users.length, spot, was, max);
  if (from !== was) setWas(from);
  const ticks = users.slice(from, from + max);
  // 목록이 뜨면 지금 위치가 보이게 한다.
  const scrollCurrent = useCallback(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, []);
  const visible = hovered || focused;
  useLayoutEffect(() => {
    if (visible && showRows) scrollCurrent();
  }, [visible, showRows, scrollCurrent]);
  const go = useCallback((id: string) => {
    onGo(id);
    (document.activeElement as HTMLElement | null)?.blur();
  }, [onGo]);
  return (
    <nav className="map" id="map" ref={nav} aria-label={t.chat.map} style={{ "--map-room": `${room}px` } as React.CSSProperties}
      onMouseEnter={() => {
        clearTimeout(closeTimer.current);
        if (visible) {
          setHovered(true);
        } else {
          openTimer.current = setTimeout(() => {
            setHovered(true);
            setOpened(true);
          }, 150);
        }
      }}
      onMouseLeave={() => {
        clearTimeout(openTimer.current);
        clearTimeout(closeTimer.current);
        closeTimer.current = setTimeout(() => setHovered(false), 320);
      }}
      onFocus={() => { setFocused(true); setOpened(true); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}
      onKeyDown={(e) => { if (e.key === "Escape") (document.activeElement as HTMLElement | null)?.blur(); }}>
      <div className="map-list" id="map-list" style={{ display: visible ? "flex" : undefined }}>
        <label className="map-find">
          <Glyph name="search" size={18} />
          <input id="map-find" aria-label={t.chat.find} placeholder={t.chat.find} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <ul ref={list}>
          {rows.map(({ n, m }) => <MapRow key={m.id} m={m} n={n} active={n - 1 === spot} dayTick={dayTick} go={go} />)}
        </ul>
      </div>
      <div className="ticks" style={{ height: ticks.length * pitch }}>
        {ticks.map((m, k) => (
          <button key={m.id} type="button" className="tick" data-map={m.id} aria-label={t.chat.messageNumber(from + k + 1)} aria-current={from + k === spot} tabIndex={from + k === spot ? 0 : -1} onClick={() => go(m.id)} />
        ))}
      </div>
    </nav>
  );
});

export function AiSays({ ai, role, text, attachments, note, took, id, acts, onMenu, working, blocked, cut }: { ai: Ai; role?: Role | null; text: string; attachments?: string[]; note?: string; took?: React.ReactNode; id?: string; acts?: React.ReactNode; onMenu?: (e: React.MouseEvent) => void; working?: boolean; blocked?: string | null; cut?: boolean | null }) {
  const t = useT();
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
          {cut && <span className="cut icon-label" data-cut={id}><Glyph name="alert" size={14} />{t.chat.interrupted}</span>}
        </div>
        {text && <Md text={text} />}
        {!!attachments?.length && <div className="chips">{attachments.map((f) => <Chip key={f} path={f} />)}</div>}
        {/* 그 턴에 막힌 것의 원문. 말에는 짧게만 쓰게 했으므로 원인을 찾을 때 연다. 확인 카드의 "자세히"와 같은 예외다. */}
        {blocked && (
          <details className="blocked" data-blocked={id}>
            <summary>{t.chat.blocked}</summary>
            <pre>{blocked}</pre>
          </details>
        )}
        {acts}
      </div>
    </div>
  );
}

/**
 * 일하는 동안 보낸 말. 입력칸 위에 차례로 쌓이고, 앞의 일이 끝나면 하나씩 보내진다.
 * 먼저 보내기, 수정(연필: 쌓인 데서 빼서 입력칸으로 돌려놓는다), 삭제(휴지통).
 */
/** 차례를 기다리는 작업. 맡을 역할과 맡긴 일의 첫 줄. 누르면 맡긴 일 전체를 펼친다. */
export type RowHands = {
  menu: (m: Message, e: React.MouseEvent) => void;
  reply: (m: Message) => void;
  copy: (m: Message) => Promise<void>;
  go: (id: string) => void;
  refs: (text: string) => React.ReactNode;
};

export const MessageRow = memo(function MessageRow({ m, number, quote, sample, h, refsTick }: {
  m: Message; number: number; quote: Message | null; sample: boolean; h: RefObject<RowHands>;
  refsTick: object | null; dayTick: string;
}) {
  useT();
  if (m.author === "app") return <div className="app-line" id={`m-${m.id}`} data-app-line>{m.body}</div>;
  const menu = (e: React.MouseEvent) => h.current.menu(m, e);
  const acts = <Acts id={m.id} number={number} at={m.createdAt} onReply={sample ? undefined : () => h.current.reply(m)} onCopy={() => h.current.copy(m)} />;
  if (m.author === "ai" && m.ai) return (
    <AiSays ai={m.ai} role={m.role} text={m.body} attachments={m.attachments} id={m.id} blocked={m.blocked} cut={m.cut} onMenu={menu} took={m.took != null && <span className="took" data-took={m.id}>{span(m.took)}</span>} acts={acts} />
  );
  return (
    <div className="line mine" id={`m-${m.id}`} onContextMenu={menu}>
      <div className="sent">
        {quote && <Quote to={quote} onGo={(id) => h.current.go(id)} />}
        {m.attachments.length > 0 && <div className="chips">{m.attachments.map((f) => <Chip key={f} path={f} />)}</div>}
        {m.body && <p className="bubble">{refsTick ? h.current.refs(m.body) : m.body}</p>}
        {acts}
      </div>
    </div>
  );
});

export function JobList({ items, onDelete }: { items: Waiting[]; onDelete: (id: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ol className="queue jobs" id="jobs">
      {items.map((j, i) => (
        <li key={j.id} data-job={j.id} data-to={j.to}>
          <span className="n" id={`job-number-${j.id}`}>{i + 1}</span>
          <span className="role">{j.to === "run" ? <Glyph name="terminal" size={16} /> : <RoleIcon role={j.to} size={16} />}{j.label}</span>
          <button type="button" className="text" aria-describedby={`job-number-${j.id}`} aria-expanded={open === j.id} onClick={() => setOpen(open === j.id ? null : j.id)}>
            {open === j.id ? j.task.trim() : j.task.replace(/\s+/g, " ").trim()}
          </button>
          <button type="button" className="icon bare-icon" data-unjob={j.id} aria-describedby={`job-number-${j.id}`} aria-label={t.common.delete} title={t.common.delete} onClick={() => onDelete(j.id)}>
            <Glyph name="trash" size={20} />
          </button>
        </li>
      ))}
    </ol>
  );
}

export function QueueList({ items, onNow, onEdit, onDelete }: { items: Queued[]; onNow: (id: string) => void; onEdit: (id: string) => void; onDelete: (id: string) => void }) {
  const t = useT();
  return (
    <ol className="queue" id="queue">
      {items.map((q, i) => (
        <li key={q.id} data-queued={q.id} data-next={q.next || undefined}>
          <span className="n" id={`queue-number-${q.id}`}>{i + 1}</span>
          <span className="text">{q.body.replace(/\s+/g, " ").trim() || q.attachments.map(fileName).join(", ")}</span>
          {q.body && q.attachments.length > 0 && <span className="files">{t.chat.fileCount(q.attachments.length)}</span>}
          {q.next ? <span className="soon">{t.chat.nextInQueue}</span> : <button type="button" className="icon bare-icon" data-now={q.id} aria-describedby={`queue-number-${q.id}`} aria-label={t.chat.sendFirst} title={t.chat.sendFirst} onClick={() => onNow(q.id)}><Glyph name="toFront" /></button>}
          <button type="button" className="icon bare-icon" data-edit={q.id} aria-describedby={`queue-number-${q.id}`} aria-label={t.chat.edit} title={t.chat.edit} onClick={() => onEdit(q.id)}>
            <Glyph name="pencil" size={20} />
          </button>
          <button type="button" className="icon bare-icon" data-unqueue={q.id} aria-describedby={`queue-number-${q.id}`} aria-label={t.common.delete} title={t.common.delete} onClick={() => onDelete(q.id)}>
            <Glyph name="trash" size={20} />
          </button>
        </li>
      ))}
    </ol>
  );
}
