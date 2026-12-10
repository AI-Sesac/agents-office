import { Glyph } from "../icons";

/** 열람 창의 오른쪽 위 닫기. 결정 창(취소가 있는 창)에는 쓰지 않는다. */
export function CloseButton({ id, onClose, autoFocus }: { id: string; onClose: () => void; autoFocus?: boolean }) {
  return (
    <button type="button" id={id} className="icon bare-icon sheet-close" aria-label="닫기" title="닫기 (Esc)"
      autoFocus={autoFocus} onClick={onClose}>
      <Glyph name="squareX" size={28} />
    </button>
  );
}
