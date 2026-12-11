import { useT } from "../../hooks/useT";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { SIZE_EVENT } from "../../theme";
import { holePolygon, placeCard, type Rect } from "../../tour";
import { TOUR_STEPS } from "../../tour-steps";

function highlight(target: HTMLElement, width: number, height: number): Rect | null {
  const rect = target.getBoundingClientRect();
  let left = 0, top = 0, right = width, bottom = height;
  for (let parent = target.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (style.overflowX === "visible" && style.overflowY === "visible") continue;
    const bounds = parent.getBoundingClientRect();
    if (style.overflowX !== "visible") {
      left = Math.max(left, bounds.left);
      right = Math.min(right, bounds.right);
    }
    if (style.overflowY !== "visible") {
      top = Math.max(top, bounds.top);
      bottom = Math.min(bottom, bounds.bottom);
    }
  }
  if (rect.right <= left || rect.left >= right || rect.bottom <= top || rect.top >= bottom) return null;
  return {
    left: Math.max(left, rect.left - 6),
    top: Math.max(top, rect.top - 6),
    right: Math.min(right, rect.right + 6),
    bottom: Math.min(bottom, rect.bottom + 6),
  };
}

type Layout = { hole: Rect | null; left: number; top: number; radius?: string; clip?: string };

export function Tour({ first, onExit }: { first: boolean; onExit: (done: boolean) => void }) {
  const [index, setIndex] = useState(first ? 0 : 1);
  const [direction, setDirection] = useState(1);
  const [layout, setLayout] = useState<Layout | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLElement | null>(null);
  const exit = useRef(onExit);
  useLayoutEffect(() => { exit.current = onExit; }, [onExit]);
  const step = TOUR_STEPS[index];
  const last = TOUR_STEPS.length - 1;
  const move = (by: number) => {
    setDirection(by);
    setLayout(null);
    setIndex(index + by);
  };

  useLayoutEffect(() => {
    const el = card.current!;
    const start = performance.now();
    let frame = 0;
    let firstFrame = true;
    let previous = "";
    let scrolled: HTMLElement | null = null;
    target.current = null;
    el.focus({ preventScroll: true });

    const measure = () => {
      const viewport = { width: innerWidth, height: innerHeight };
      const elapsed = performance.now() - start;
      const candidates = step.selectors.slice(0, elapsed < 1200 ? 1 : undefined);
      let found: HTMLElement | null = null;
      let hole: Rect | null = null;
      for (const selector of candidates) {
        const candidate = Array.from(document.querySelectorAll<HTMLElement>(selector)).reverse().find((node) =>
          node.offsetWidth > 0 && node.offsetHeight > 0 && getComputedStyle(node).visibility === "visible");
        if (!candidate) continue;
        if (scrolled !== candidate) {
          candidate.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
          scrolled = candidate;
        }
        hole = highlight(candidate, viewport.width, viewport.height);
        if (!hole) continue;
        found = candidate;
        break;
      }
      if (!found && step.missing === "skip" &&
        (elapsed >= 2500 || !step.selectors.some((selector) => document.querySelector(selector)))) {
        setLayout(null);
        setIndex(index + direction);
        return;
      }
      if (!found && candidates.length && elapsed < 2500 && !previous) return;
      const direct = step.direct && found && hole;
      const next = {
        hole,
        ...placeCard(hole, el.getBoundingClientRect(), viewport),
        radius: found ? getComputedStyle(found).borderRadius : undefined,
        clip: direct ? holePolygon(direct, viewport) : undefined,
      };
      if (target.current !== found && direct) found?.focus({ preventScroll: true });
      target.current = found;
      const signature = JSON.stringify(next);
      if (signature !== previous) {
        previous = signature;
        setLayout(next);
      }
    };
    const track = () => {
      if (firstFrame) {
        firstFrame = false;
        if (!step.direct && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
      }
      measure();
      frame = requestAnimationFrame(track);
    };
    measure();
    frame = requestAnimationFrame(track);
    window.addEventListener("resize", measure);
    window.addEventListener(SIZE_EVENT, measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.removeEventListener(SIZE_EVENT, measure);
    };
  }, [index, step, direction]);

  useLayoutEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        event.stopImmediatePropagation();
        exit.current(false);
      }
      if (event.key !== "Tab") return;
      const buttons = [...(card.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
      if (step.direct && target.current) buttons.unshift(target.current as HTMLButtonElement);
      if (!buttons.length) return;
      const at = buttons.findIndex((button) => button === document.activeElement);
      const next = at < 0 ? (event.shiftKey ? buttons.length - 1 : 0) : (at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
      event.preventDefault();
      buttons[next].focus({ preventScroll: true });
    };
    const click = (event: MouseEvent) => {
      if (card.current?.contains(event.target as Node)) return;
      if (step.direct && target.current?.contains(event.target as Node)) {
        exit.current(true);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("click", click, true);
    };
  }, [step]);

  const hole = layout?.hole;
  return createPortal(
    <div className="tour">
      <div className={hole ? "tour-shield" : "tour-shield tour-scrim"} style={{ clipPath: layout?.clip }} />
      {hole && <div className="tour-hole" data-direct={!!layout.clip} style={{
        left: hole.left, top: hole.top, width: hole.right - hole.left, height: hole.bottom - hole.top, borderRadius: layout.radius,
      }} />}
      <TourCard index={index} layout={layout} card={card} last={last} step={step} onExit={onExit} move={move} />
    </div>,
    document.body,
  );
}

function TourCard({ index, layout, card, last, step, onExit, move }: {
  index: number; layout: Layout | null; card: RefObject<HTMLDivElement | null>; last: number;
  step: (typeof TOUR_STEPS)[number]; onExit: (done: boolean) => void; move: (by: number) => void;
}) {
  const t = useT();
  return (
    <div className="tour-card" data-step={index} data-waiting={!layout} role="dialog" aria-modal="true"
      aria-labelledby="tour-title" aria-describedby="tour-description" tabIndex={-1} ref={card} style={{ left: layout?.left, top: layout?.top }}>
      {index > 0 && <div className="tour-count">{index}/{last}</div>}
      <h2 id="tour-title">{step.title}</h2>
      <p id="tour-description">{step.body}</p>
      {layout?.clip && <p className="tour-direct">{step.direct}</p>}
      <div className="tour-actions">
        <button type="button" onClick={() => onExit(false)}>{index === 0 ? t.common.later : t.tour.skip}</button>
        {index > 1 && <button type="button" onClick={() => move(-1)}>{t.tour.back}</button>}
        <button type="button" className="primary" onClick={() => index === last ? onExit(true) : move(1)}>
          {index === 0 ? t.tour.start : index === last ? t.common.done : t.tour.next}
        </button>
      </div>
    </div>
  );
}
