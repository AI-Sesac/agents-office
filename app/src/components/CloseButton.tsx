import { useT } from "../hooks/useT";
import { Glyph } from "../icons";

/** 열람 창의 오른쪽 위 닫기. 결정 창(취소가 있는 창)에는 쓰지 않는다. */
export function CloseButton({ id, onClose, autoFocus, label, title, disabled }: { id: string; onClose: () => void; autoFocus?: boolean; label?: string; title?: string; disabled?: boolean }) {
  const t = useT();
  return (
    <button type="button" id={id} className="icon bare-icon sheet-close" aria-label={label ?? t.common.close} title={title ?? t.common.closeTitle}
      autoFocus={autoFocus} disabled={disabled} onClick={onClose}>
      <Glyph name="squareX" size={28} />
    </button>
  );
}
