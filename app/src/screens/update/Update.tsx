import { useT } from "../../hooks/useT";
import type { ComponentProps } from "react";
import type { Dict } from "../../i18n/ko";
import type { Backend } from "../../backend";
import { Glyph, type GlyphName } from "../../icons";
import { ON_WINDOWS } from "../../platform";
import { askCopy, createUpdater, DOWNLOAD_URL, line, type UpdateState } from "../../update";
import { Veil } from "../../components/Veil";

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

export function UpdateLine({ state, working, updater, backend, isWorking, prefix = "", copy }: {
  prefix?: string; copy?: Dict["settings"]["updateLine"]; state: UpdateState; working: boolean; updater: ReturnType<typeof createUpdater>; backend: Backend; isWorking: () => boolean;
}) {
  const view = line(state, working, copy);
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
        <span id={prefix + "update-progress"} className="track" role="progressbar" aria-label={copy?.downloading ?? "받는 중"} aria-valuenow={percent}>
          <span className="fill" style={{ width: `${percent}%` }} />
        </span>
      )}
    </div>
  );
}

export function SettingsUpdateLine(props: Omit<ComponentProps<typeof UpdateLine>, "prefix" | "copy">) {
  const t = useT().settings;
  return <UpdateLine {...props} prefix="settings-" copy={t.updateLine} />;
}

export function UpdateAsk({ state, working, onConfirm, onClose }: {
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
