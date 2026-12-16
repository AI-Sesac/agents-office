import { useState } from "react";
import type { Backend, OcuPane, OcuPermissions } from "../../backend";
import { useT } from "../../hooks/useT";

export function OcuPermissionsPanel({ backend }: { backend: Backend }) {
  const t = useT().settings.ocu;
  const [status, setStatus] = useState<OcuPermissions>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"missing" | "unverified" | "failed" | "openFailed">();

  async function check() {
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    try {
      const result = await backend.ocuPermissions();
      if (result) setStatus(result);
      else setError("missing");
    } catch (reason) {
      setError(reason === "unverified" ? "unverified" : "failed");
    } finally {
      setBusy(false);
    }
  }

  function open(pane: OcuPane) {
    setError(undefined);
    void backend.openOcuSettings(pane).catch(() => setError("openFailed"));
  }

  function permission(pane: OcuPane, allowed: boolean) {
    return (
      <div className="settings-item" key={pane}>
        <div className="settings-item-text">
          <strong>{t[pane]}</strong> <span className="settings-item-state">{allowed ? t.granted : t.denied}</span>
          <p className="settings-desc">{pane === "accessibility" ? t.accessDesc : t.screenDesc}</p>
        </div>
        <button type="button" className="small" data-ocu-pane={pane}
          aria-label={`${t.open} (${t[pane]})`} onClick={() => open(pane)}>{t.open}</button>
      </div>
    );
  }

  return (
    <section id="settings-ocu" aria-labelledby="ocu-title">
      <div className="settings-item">
        <div className="settings-item-text">
          <h3 id="ocu-title">{t.title}</h3>
          <p className="settings-desc">{t.desc}</p>
        </div>
        <button id="ocu-check" type="button" className="small" disabled={busy} onClick={() => void check()}>
          {busy ? t.checking : status || error ? t.again : t.check}
        </button>
      </div>
      {status && <>
        {permission("accessibility", status.accessibilityTrusted)}
        {permission("screenRecording", status.screenCaptureGranted)}
        <p className="settings-desc" role="status">
          {status.accessibilityTrusted && status.screenCaptureGranted ? t.ready : t.guide}
        </p>
      </>}
      {error && <p className="settings-desc fail" role="alert">{t[error]}</p>}
    </section>
  );
}
