import { useEffect, useRef, useState, type ReactNode } from "react";

const FOCUSABLE = "button, input, select, textarea, a[href], details > summary:first-child, [tabindex]:not([tabindex='-1'])";

/** 대화 상자의 바탕. 떠 있는 동안 Tab이 상자 밖으로 나가지 않고, 닫히면 열기 전에 있던 자리로 포커스를 돌려준다. */
export function Veil({ onClose, children }: { onClose?: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // 상자 안의 칸이 포커스를 가져가기 전에 적어 둔다.
  const [back] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    const el = box.current;
    // 포커스를 받는 칸이 없는 상자는 상자 자체가 받는다. 그래야 Esc가 듣는다.
    if (el && !el.contains(document.activeElement)) {
      const sheet = el.firstElementChild as HTMLElement | null;
      sheet?.setAttribute("tabindex", "-1");
      sheet?.focus();
    }
    return () => back?.focus();
  }, [back]);
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !box.current) return;
    const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !(x as HTMLButtonElement).disabled && x.getClientRects().length > 0);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = e.shiftKey ? (at <= 0 ? items.at(-1) : null) : at === items.length - 1 || at === -1 ? items[0] : null;
    if (!to) return;
    e.preventDefault();
    to.focus();
  };
  return (
    <div className="veil" ref={box} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()} onKeyDown={trap}>
      {children}
    </div>
  );
}
