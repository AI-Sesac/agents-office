import { useT } from "../../hooks/useT";
/**
 * 방의 터미널 탭. 터미널마다 화면(xterm.js)을 하나씩 만들어 두고, 탭을 바꾸거나 방을 오가도 다시 쓴다.
 * 키는 화면에서 친 것도, 팀장이 보낸 것도 같은 터미널로 들어간다. (docs/기술명세.md 4.13)
 */
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Backend, TermEvent, TermInfo } from "../../backend";
import { Glyph } from "../../icons";
import type { Room } from "../../rooms";
import { THEME_EVENT, currentTheme, termColors } from "../../theme";

type View = { term: Terminal; fit: FitAddon; el: HTMLDivElement; end: number; ready: boolean; pending: { data: string; end: number }[]; opened: boolean };
const views = new Map<string, View>();
let listening: Backend | null = null;

// 터미널의 색은 지금 색 구성을 따른다(theme.ts).
const palette = () => termColors(currentTheme());
// 테마가 바뀌면 떠 있는 터미널의 색도 바꾼다.
window.addEventListener(THEME_EVENT, () => views.forEach((v) => { v.term.options.theme = palette(); }));

function listen(backend: Backend) {
  if (listening === backend) return;
  listening = backend;
  backend.onTerm((e: TermEvent) => {
    const v = views.get(e.id);
    if (!v || "exit" in e) return;
    if (!v.ready) return void v.pending.push(e);
    if (e.end <= v.end) return;
    v.term.write(e.data);
    v.end = e.end;
  });
}

/** 터미널 하나의 화면. 처음이면 만들고, 들고 있던 출력을 채운 뒤 이어지는 출력을 받는다. */
function view(backend: Backend, id: string): View {
  const had = views.get(id);
  if (had) return had;
  const el = document.createElement("div");
  el.className = "term-view";
  el.dataset.term = id;
  const term = new Terminal({ fontSize: 15, lineHeight: 1.2, fontFamily: 'Menlo, "SF Mono", Consolas, "D2Coding", "Malgun Gothic", monospace', theme: palette(), scrollback: 5000, cursorBlink: true });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const v: View = { term, fit, el, end: 0, ready: false, pending: [], opened: false };
  views.set(id, v);
  term.onData((d) => void backend.writeTerm(id, d).catch(() => {}));
  term.onResize(({ cols, rows }) => void backend.resizeTerm(id, cols, rows).catch(() => {}));
  backend
    .termBuffer(id)
    .then((b) => {
      term.write(b.data);
      v.end = b.end;
    })
    .catch(() => {})
    .finally(() => {
      v.ready = true;
      for (const e of v.pending) if (e.end > v.end) (term.write(e.data), (v.end = e.end));
      v.pending = [];
    });
  return v;
}

function drop(id: string) {
  views.get(id)?.term.dispose();
  views.delete(id);
}

export default function Terminals({ backend, room, terms, onChanged }: { backend: Backend; room: Room; terms: TermInfo[]; onChanged: () => void }) {
  const { terminal, common } = useT();
  listen(backend);
  const [sel, setSel] = useState<string | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const current = terms.find((t) => t.id === sel) ?? terms.at(-1) ?? null;

  // 고른 터미널의 화면을 붙이고 크기를 맞춘다.
  useLayoutEffect(() => {
    const box = host.current;
    if (!box || !current) return;
    const v = view(backend, current.id);
    box.replaceChildren(v.el);
    if (!v.opened) {
      v.term.open(v.el);
      v.opened = true;
    }
    const fit = () => {
      try {
        v.fit.fit();
      } catch {
        // 보이지 않을 때는 크기를 잴 수 없다.
      }
    };
    fit();
    v.term.focus();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, [backend, current?.id]);

  // 목록에서 빠진 터미널의 화면은 버린다.
  useEffect(() => {
    const alive = new Set(terms.map((t) => t.id));
    for (const id of [...views.keys()]) if (!alive.has(id) && views.get(id)?.el.isConnected === false) drop(id);
  }, [terms]);

  async function open() {
    const size = current ? views.get(current.id)?.term : null;
    const t = await backend.openTerm(room.id, room.folder, null, size?.cols ?? 100, size?.rows ?? 30);
    setSel(t.id);
    onChanged();
  }

  async function close(t: TermInfo) {
    await backend.closeTerm(t.id).catch(() => {});
    drop(t.id);
    setSel(null);
    onChanged();
  }

  if (!current) {
    return (
      <div className="empty" id="term-empty">
        <button className="primary with-icon" id="term-new" onClick={open}><Glyph name="plus" />{terminal.newTerminal}</button>
      </div>
    );
  }
  return (
    <div className="terms">
      <div className="term-bar">
        <div className="term-tabs" id="term-tabs" role="tablist">
          {terms.map((t) => (
            <button key={t.id} type="button" role="tab" className="small" data-term-tab={t.n} data-running={t.running} aria-selected={t.id === current.id} title={t.command ?? undefined} onClick={() => setSel(t.id)}>
              {`${t.n}: ${t.command ?? terminal.shell}`}
              {!t.running && terminal.ended}
            </button>
          ))}
          <button type="button" id="term-new" className="icon" aria-label={terminal.newTerminal} title={terminal.newTerminal} onClick={open}><Glyph name="plus" /></button>
        </div>
        <button type="button" id="term-close" className="small with-icon" onClick={() => close(current)}><Glyph name="x" size={16} />{common.close}</button>
      </div>
      <div className="term-host" id="term-host" ref={host} />
    </div>
  );
}
