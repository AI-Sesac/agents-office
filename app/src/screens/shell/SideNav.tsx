import { useT } from "../../hooks/useT";
import type { ComponentProps, MouseEvent } from "react";
import type { Backend } from "../../backend";
import type { MenuItem } from "../../components/Menu";
import { Glyph } from "../../icons";
import { MOD_KEY } from "../../platform";
import { roomRef } from "../../ref";
import type { Room } from "../../rooms";
import { alertLabel } from "../../settings";
import type { Statuses } from "../../status";
import type { Live } from "../../talk";
import type { UsageMap } from "../../usage";
import { MyAis } from "../ai/Ai";
import { UpdateLine } from "../update/Update";

export function SideNav({
  sideRailed, setSideRailed, toggleSide, settingsAlert, sheet, setSheet, hooksAlert, mcpAlert, checkDisabled, checkUpdate,
  updateLineProps, rooms, currentId, setCurrentId, openMenu, deleteItem, backend, busyOf, aisFolded, toggleAis,
  openAiSetup, statuses, usage, usageOpen, onOpenUsage,
}: {
  sideRailed: boolean;
  setSideRailed: (folded: boolean) => void;
  toggleSide: () => void;
  settingsAlert: boolean;
  sheet: string | null;
  setSheet: (sheet: "settings" | "help" | "room") => void;
  hooksAlert: boolean;
  mcpAlert: boolean;
  checkDisabled: boolean;
  checkUpdate: () => void;
  updateLineProps: ComponentProps<typeof UpdateLine>;
  rooms: Room[] | null;
  currentId: string | null;
  setCurrentId: (id: string) => void;
  openMenu: (e: MouseEvent, items: MenuItem[]) => void;
  deleteItem: (id: string) => MenuItem;
  backend: Pick<Backend, "copyText">;
  busyOf: (id: string) => Live | null;
  aisFolded: boolean;
  toggleAis: () => void;
  openAiSetup: () => void;
  statuses: Partial<Statuses>;
  usage: UsageMap;
  usageOpen: boolean;
  onOpenUsage: () => void;
}) {
  const t = useT();
  return (
      <nav className="side" data-rail={sideRailed || undefined} onClick={sideRailed ? (e) => {
        if (!(e.target as Element).closest("button, a, input, [role=dialog]")) setSideRailed(false);
      } : undefined}>
        <header className="side-head">
          <div className="brand">
            <button type="button" id="side-rail" className="icon" aria-label={sideRailed ? t.shell.expandLeft : t.shell.collapseLeft} title={sideRailed ? t.common.expand : t.common.collapse} aria-expanded={!sideRailed} onClick={(e) => { e.stopPropagation(); toggleSide(); }}><Glyph name={sideRailed ? "panelLeft" : "panelLeftOpen"} size={20} /></button>
            <span className="brand-name">Agent Office</span>
            <span className="row tools">
              <button type="button" id="settings" className="icon" aria-label={t.settings.title} title={t.shell.settingsShortcut(MOD_KEY)}
                data-alert={settingsAlert || undefined} aria-describedby={settingsAlert ? "settings-alert" : undefined}
                aria-haspopup="dialog" aria-expanded={sheet === "settings"} onClick={() => setSheet("settings")}>
                <Glyph name="settings" size={22} />
                {settingsAlert && <span id="settings-alert" className="alert-dot" role="img" aria-label={alertLabel(hooksAlert, mcpAlert)} />}
              </button>
              <button type="button" id="help" className="icon" aria-label={t.common.help} title={t.common.help} onClick={() => setSheet("help")}><Glyph name="help" size={22} /></button>
            </span>
          </div>
          <div className="version-area">
            <button id="version" className="ver" type="button" aria-label={t.shell.checkUpdates} title={t.shell.checkUpdates}
              disabled={checkDisabled} onClick={checkUpdate}>v{__APP_VERSION__}<Glyph name="refresh" size={14} /></button>
            <UpdateLine {...updateLineProps} />
          </div>
        </header>
        <button id="new-room" className="wide with-icon" onClick={() => setSheet("room")}><Glyph name="plus" size={18} />{t.common.newRoom}</button>
        <ul className="rooms" id="rooms">
          {rooms?.map((r) => (
            <li key={r.id}>
              <button className="room" data-room={r.id} aria-current={r.id === currentId} onClick={() => setCurrentId(r.id)} onContextMenu={(e) => openMenu(e, r.kind === "sample" ? [deleteItem(r.id)] : [{ label: t.shell.copyRoomId, icon: "copy", run: () => void backend.copyText(roomRef(r.id)) }, deleteItem(r.id)])}>
                <b>{r.topic}</b>
                {busyOf(r.id) && <i className="dot s-working busy" data-busy={busyOf(r.id)!.ai} />}
                {r.last && <small>{r.last.replace(/\*\*|`/g, "")}</small>}
              </button>
            </li>
          ))}
        </ul>
        {/* 방 목록과 내 AI 사이의 줄. 가운데의 단추로 내 AI를 접는다. 접으면 AI마다 점과 사용량만 한 줄로 남는다. */}
        <div className="fold-line">
          <button type="button" id="ais-fold" className="fold" aria-label={aisFolded ? t.shell.expandAis : t.shell.collapseAis} title={aisFolded ? t.common.expand : t.common.collapse} aria-expanded={!aisFolded} onClick={toggleAis}><Glyph name={aisFolded ? "chevUp" : "chevDown"} size={18} /></button>
        </div>
        <section className="mine" id="my-ais" data-folded={aisFolded}>
          <div className="row between">
            <h2>{t.common.myAis}</h2>
            <button id="ai-manage" className="small with-icon" onClick={() => openAiSetup()}><Glyph name="plug" size={16} />{t.common.manage}</button>
          </div>
          <MyAis statuses={statuses} usage={usage} open={usageOpen} onManage={() => openAiSetup()} onOpen={onOpenUsage} />
        </section>
      </nav>
  );
}
