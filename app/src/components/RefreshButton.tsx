import { useT } from "../hooks/useT";
import { Glyph } from "../icons";

type DataAttrs = { [key: `data-${string}`]: string | undefined };

export function RefreshButton({ id, label, title, busy, disabled, onClick, ...data }: {
  id?: string; label: string; title?: string; busy: boolean; disabled?: boolean; onClick: () => void;
} & DataAttrs) {
  const t = useT();
  return (
    <button type="button" className="icon bare-icon refresh" id={id} aria-label={label} title={title ?? t.common.refresh}
      aria-busy={busy} disabled={busy || disabled} onClick={onClick} {...data}>
      <Glyph name="refresh" />
    </button>
  );
}
