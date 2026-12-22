import { useState } from "react";
import { useT } from "../../hooks/useT";
import { Glyph } from "../../icons";
import { modelName, type Catalog } from "../../models";
import { COMPANY, type Issue } from "../../recommend";
import { AI_NAME, LEVEL_NAME, ROLE_NAME, type Ai } from "../../roles";
import type { Approval } from "../../talk";

/**
 * AI를 띄우기 직전의 확인: 다른 회사로 자료 보내기, 모델 바꾸기. 그 방의 입력칸 위에 뜬다.
 * 방을 옮기거나 멈출 수 있게 화면을 덮지 않는다. 실행할 명령이 아니라서 확인 카드와 따로 둔다.
 */
export function Ask({ ask, catalog, onAnswer }: { ask: Approval; catalog: Catalog; onAnswer: (value: number | boolean) => void }) {
  const t = useT();
  const [chosen, setChosen] = useState(0);
  const name = (ai: Ai, id: string) => modelName(ai, id, catalog).replace(/\s*\([^)]*\)$/, "");
  const reason = ({ reason, ai, label, level }: Issue) =>
    reason === "offline" || reason === "list" ? t.approval[reason](AI_NAME[ai])
    : reason === "level" ? t.approval.level(label, LEVEL_NAME[level])
    : t.approval[reason](label || AI_NAME[ai]);
  const title = `ask-${ask.id}`;
  return (
    <section className="card ask" data-ask={ask.kind} role="alertdialog" aria-labelledby={title}>
      <b id={title}><Glyph name="alert" size={20} className="warn" />{ask.kind === "send" ? t.approval.send : reason(ask.issue)}</b>
      {ask.kind === "send" ? (
        <table>
          <thead><tr><th scope="col">{t.approval.from}</th><th scope="col">{t.approval.to}</th><th scope="col">{t.common.roles}</th><th scope="col">{t.common.model}</th></tr></thead>
          <tbody>
            {ask.routes.map((r) => (
              <tr key={r.role}><td data-label={t.approval.from}>{r.from.map((a) => COMPANY[a]).join(", ")}</td><td data-label={t.approval.to}>{COMPANY[r.ai]}</td><td data-label={t.common.roles}>{ROLE_NAME[r.role]}</td><td data-label={t.common.model}>{name(r.ai, r.model)}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <fieldset className="field">
          <legend>{t.approval.instead} ({ROLE_NAME[ask.role]})</legend>
          {ask.options.map((o, i) => (
            <label key={`${o.model}:${o.level}`} className="pick">
              <input type="radio" className={"radio " + o.ai} name={title} data-option={o.model} checked={chosen === i} onChange={() => setChosen(i)} />
              <span>{AI_NAME[o.ai]}: {name(o.ai, o.model)} ({LEVEL_NAME[o.level]})</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="row">
        <button type="button" className="primary" data-ask-ok onClick={() => onAnswer(ask.kind === "send" ? true : chosen)}>{ask.kind === "send" ? t.approval.sendNow : t.common.change}</button>
        <button type="button" data-ask-no onClick={() => onAnswer(false)}>{t.common.cancel}</button>
      </div>
    </section>
  );
}
