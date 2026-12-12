import { useEffect, useRef } from "react";
import { Glyph, type GlyphName } from "../icons";

export type MenuItem = { label: string; icon: GlyphName; run: () => void; disabled?: () => boolean };
export type MenuAt = { x: number; y: number; items: MenuItem[] };
/** 오른쪽 버튼 메뉴. 밖을 누르거나 Esc를 누르면 닫힌다. */
export function Menu({ menu, onClose }: { menu: MenuAt; onClose: () => void }) {
  const box = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("pointerdown", out, true);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", onClose);
    return () => { window.removeEventListener("pointerdown", out, true); window.removeEventListener("keydown", key); window.removeEventListener("blur", onClose); };
  }, [onClose]);
  // 창 밖으로 나가지 않게 한다.
  const left = Math.min(menu.x, window.innerWidth - 236);
  const top = Math.max(8, Math.min(menu.y, window.innerHeight - menu.items.length * 44 - 16));
  return (
    <ul className="menu" id="menu" role="menu" ref={box} style={{ left, top }}>
      {menu.items.map((item) => (
        <li key={item.label} role="none">
          <button type="button" role="menuitem" className="with-icon" disabled={item.disabled?.()} onClick={() => { onClose(); item.run(); }}><Glyph name={item.icon} size={18} />{item.label}</button>
        </li>
      ))}
    </ul>
  );
}
