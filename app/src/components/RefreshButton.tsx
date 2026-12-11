import { Glyph } from "../icons";

type DataAttrs = { [key: `data-${string}`]: string | undefined };

export function RefreshButton({ id, label, title = "새로 고침", busy, disabled, onClick, ...data }: {
  id?: string; label: string; title?: string; busy: boolean; disabled?: boolean; onClick: () => void;
} & DataAttrs) {
  return (
    <button type="button" className="icon bare-icon refresh" id={id} aria-label={label} title={title}
      aria-busy={busy} disabled={busy || disabled} onClick={onClick} {...data}>
      <Glyph name="refresh" />
    </button>
  );
}
