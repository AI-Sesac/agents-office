import { useEffect, useRef, type RefObject } from "react";
import type { Backend } from "../backend";
import { WEB } from "../links";
import { ON_WINDOWS } from "../platform";
import { settingsKey } from "../settings";
import type { Talk } from "../talk";
import { savedSize, sizeKey, stepSize, type SizeId } from "../theme";

export function useGlobalKeys({ backend, sheet, setSheet, applySize, talk, current }: {
  backend: Backend;
  sheet: string | null;
  setSheet: (sheet: "settings" | null) => void;
  applySize: (next: SizeId) => void;
  talk: Talk;
  current: RefObject<string | null>;
}) {
  // 터미널이 키를 가져가기 전에 듣는다. 윈도우의 크기 조합은 터미널에도 뜻이 있어 그쪽에 맡긴다.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (settingsKey(e, ON_WINDOWS)) {
        if (document.querySelector("#update-ask, #settings-browser-confirm[open]")) return;
        if (sheet !== "settings" && (sheet || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]'))) return;
        e.preventDefault();
        if (!e.repeat) setSheet(sheet === "settings" ? null : "settings");
        return;
      }
      if (sheet === "settings" && !document.querySelector("#update-ask, #settings-browser-confirm[open]") && e.key === "Escape" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        setSheet(null);
        return;
      }
      const how = sizeKey(e, ON_WINDOWS);
      if (!how) return;
      if (ON_WINDOWS && (e.target as Element | null)?.closest?.(".xterm")) return;
      e.preventDefault();
      const now = savedSize();
      const next = stepSize(now, how);
      if (how === "reset" || next !== now) applySize(next);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [applySize, sheet]);
  // Esc로 멈춘다. 멈추기 단추가 보이는 동안에만 듣는다. Esc를 먼저 받을 것이 있으면 그쪽에 맡긴다:
  // 열려 있는 창과 메뉴와 목록, 답글 취소, 메시지 칸이 아닌 입력칸, 터미널, 대화 맵. 한글을 조합하는 중의 Esc는 조합을 지우는 것이다.
  // 창과 메뉴는 Esc를 받으면 바로 닫히므로, 닫히기 전에 보도록 잡는 단계(capture)에서 듣는다.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.repeat || e.isComposing || e.keyCode === 229 || !document.getElementById("stop")) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], #others-list, #replying')) return;
      const at = document.activeElement;
      if (at instanceof HTMLElement && at.id !== "msg" && (at.closest("#part-term, #map") || at.matches("input, textarea, select, [contenteditable]"))) return;
      if (current.current) void talk.stop(current.current);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [talk]);
  // 답의 웹 링크는 브라우저로 연다. 앱 창은 어떤 링크로도 다른 페이지로 넘어가지 않는다.
  useEffect(() => {
    const openLink = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute("href") ?? "";
      if (WEB.test(href)) void backend.openWebUrl(href).catch(() => {});
    };
    document.addEventListener("click", openLink);
    return () => document.removeEventListener("click", openLink);
  }, [backend]);
  // 오른쪽 버튼을 누르는 순간의 선택. 맥은 선택 없이 오른쪽 버튼을 누르면 그 자리의 단어를 골라 버리므로 메뉴가 뜬 뒤에는 읽지 않는다.
  const picked = useRef<{ text: string; node: Node } | null>(null);
  useEffect(() => {
    const keep = (e: MouseEvent) => {
      if (e.button !== 2 && !e.ctrlKey) return;
      const s = window.getSelection();
      picked.current = s && !s.isCollapsed && s.rangeCount ? { text: s.toString(), node: s.getRangeAt(0).commonAncestorContainer } : null;
    };
    document.addEventListener("mousedown", keep, true);
    return () => document.removeEventListener("mousedown", keep, true);
  }, []);
  return { picked };
}
