import { useT } from "./hooks/useT";
import { lang, startLang, subscribe } from "./i18n/lang";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { inTauri, memoryBackend, tauriBackend, type Backend } from "./backend";
import "./styles.css";
import { ON_WINDOWS } from "./platform";
import { savedSize, sizeScale, startTheme } from "./theme";

// 그리기 전에 테마를 정한다. 밝은 화면이 잠깐 보였다가 바뀌지 않게.
startTheme();
startLang();
document.documentElement.classList.toggle("windows", ON_WINDOWS);

/** 화면을 그리다 멈췄거나 뒤쪽에 붙지 못했을 때. 빈 창으로 두지 않고 다시 열 단추를 둔다. */
function Crash() {
  const t = useT();
  return (
    <div className="fail whole" id="crash" role="alert">
      <span>{t.common.crash}</span>
      <button className="primary" id="crash-reload" onClick={() => location.reload()}>{t.common.reopen}</button>
    </div>
  );
}

class Guard extends React.Component<{ children: React.ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    return this.state.broken ? <Crash /> : this.props.children;
  }
}

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
let backend: Backend | null = null;
try {
  backend = inTauri() ? await tauriBackend() : memoryBackend();
} catch {
  root.render(<Crash />);
}
if (backend) {
  const readyBackend = backend;
  const syncNativeLanguage = () => readyBackend.setLang(lang()).catch(() => {});
  subscribe(() => void syncNativeLanguage());
  await syncNativeLanguage();
  // 남겨 둔 글자 크기를 건다. 걸지 못해도 원래 크기로 뜬다.
  await backend.setWindowZoom(sizeScale(savedSize())).catch(() => {});
  root.render(
    <React.StrictMode>
      <Guard>
        <App backend={backend} />
      </Guard>
    </React.StrictMode>,
  );
}
