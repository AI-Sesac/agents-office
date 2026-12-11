import { useT } from "../hooks/useT";
import { fileName, isImage } from "../attach";
import { Glyph } from "../icons";

/** 붙인 파일 하나. onRemove가 있으면 빼기 버튼이 붙는다. */
export function Chip({ path, onRemove }: { path: string; onRemove?: () => void }) {
  const t = useT();
  return (
    <span className="chip" data-file={path}>
      <Glyph name={isImage(path) ? "image" : "file"} />
      <b>{fileName(path)}</b>
      {onRemove && (
        <button type="button" className="bare" aria-label={t.common.removeFile(fileName(path))} onClick={onRemove}>
          <Glyph name="x" size={16} />
        </button>
      )}
    </span>
  );
}
