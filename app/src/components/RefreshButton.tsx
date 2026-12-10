import { Glyph } from "../icons";

type DataAttrs = { [key: `data-${string}`]: string | undefined };

export function RefreshButton({ id, label, busy, disabled, onClick, ...data }: {
  id?: string; label: string; busy: boolean; disabled?: boolean; onClick: () => void;
} & DataAttrs) {
  return (
    <button type="button" className="icon bare-icon refresh" id={id} aria-label={label} title="새로 고침"
      aria-busy={busy} disabled={busy || disabled} onClick={onClick} {...data}>
      <Glyph name="refresh" />
    </button>
  );
}
