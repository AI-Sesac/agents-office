type DataAttrs = { [key: `data-${string}`]: string | undefined };

export function Switch({ id, on, disabled, onToggle, label, labelledBy, ...data }: {
  id?: string; on: boolean; disabled?: boolean; onToggle: () => void;
  /** 보이는 이름과 같은 글. 이름이 화면의 다른 요소에 있으면 labelledBy를 쓴다. */
  label?: string; labelledBy?: string;
} & DataAttrs) {
  return (
    <button type="button" role="switch" className="switch" id={id}
      aria-checked={on} aria-label={label} aria-labelledby={labelledBy}
      disabled={disabled} onClick={onToggle} {...data} />
  );
}
