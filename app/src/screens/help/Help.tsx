import { useT } from "../../hooks/useT";
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Doc } from "../../markdown";
import { HELP_TABS, helpContent, helpDocs, helpKeys, searchHelp, type HelpTab } from "../../help";
import { Glyph } from "../../icons";
import { ON_WINDOWS } from "../../platform";
import { Veil } from "../../components/Veil";
import { CloseButton } from "../../components/CloseButton";

export function Help({ onClose, onTour }: { onClose: () => void; onTour: () => void }) {
  const t = useT();
  const { manual, faq } = helpContent();
  const [tab, setTab] = useState<HelpTab>("start");
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState<string | null>(null);
  const searching = query.trim().length > 0;
  const docs = useMemo(() => helpDocs(ON_WINDOWS), [t]);
  const keys = useMemo(() => helpKeys(ON_WINDOWS), [t]);
  const results = useMemo(() => searching ? searchHelp(query, docs) : [], [query, searching, docs]);
  const body = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (target && !searching) {
      const entry = document.getElementById(target);
      if (entry instanceof HTMLDetailsElement) entry.open = true;
      const focus = entry?.querySelector("summary") ?? entry;
      focus?.focus({ preventScroll: true });
      entry?.scrollIntoView({ block: "start" });
    } else {
      body.current?.scrollTo(0, 0);
    }
  }, [tab, target, query, searching]);

  const show = (next: HelpTab, id: string | null = null) => {
    setTab(next);
    setQuery("");
    setTarget(id);
    if (!id) body.current?.scrollTo(0, 0);
  };

  return (
    <Veil onClose={onClose}>
      <div className="sheet help" id="help-sheet" role="dialog" aria-modal="true" aria-labelledby="help-title"
        onKeyDown={(e) => {
          if (e.key !== "Escape" || e.nativeEvent.isComposing || e.keyCode === 229) return;
          e.preventDefault();
          e.stopPropagation();
          if (query) setQuery("");
          else if (!e.repeat) onClose();
        }}>
        <div className="sheet-head">
          <h2 id="help-title">{t.common.help}</h2>
          <CloseButton id="help-close" onClose={onClose} />
        </div>
        <div className="settings-content help-content">
          <div className="help-tabs">
            <input id="help-search" type="search" aria-label={t.help.searchLabel} placeholder={t.help.search} value={query}
              onChange={(e) => { setTarget(null); setQuery(e.target.value); }} />
            <div className="help-tab-list settings-tabs" role="group" aria-labelledby="help-title">
              {(Object.keys(HELP_TABS) as HelpTab[]).map((id) => (
                <button type="button" key={id} id={`help-tab-${id}`} aria-pressed={tab === id} onClick={() => show(id)}>{HELP_TABS[id]}</button>
              ))}
            </div>
            <button type="button" id="help-tour" onClick={onTour}>{t.help.replayTour}</button>
          </div>
          <div className="help-body md" id="help-body" data-tab={tab} ref={body} role="region"
            aria-labelledby={searching ? "help-search" : `help-tab-${tab}`}>
            {searching ? (
              results.length ? <ul className="help-results">
                {results.map((result) => (
                  <li key={result.id}>
                    <button type="button" onClick={() => show(result.tab, result.id)}>
                      <strong>{HELP_TABS[result.tab]} &gt; {result.title}</strong>
                      <span>{result.before}<mark>{result.match}</mark>{result.after}</span>
                    </button>
                  </li>
                ))}
              </ul> : <p role="status">{t.help.noResults}</p>
            ) : tab === "keys" ? (
              keys.map(({ group, rows }) => (
                <section className="help-keys" key={group}>
                  <h3 id={`${rows[0].id}-group`}>{group}</h3>
                  <table aria-labelledby={`${rows[0].id}-group`}>
                    <tbody>
                      {rows.map(({ label, keys, id }) => (
                        <tr key={id} id={id} tabIndex={-1}>
                          <th scope="row">{label}</th>
                          <td>{keys.map((chord, i) => (
                            <Fragment key={i}>
                              {i > 0 && <span className="help-key-or">{t.help.or}</span>}
                              <span className="help-chord">{chord.map((key) => <kbd key={key}>{key}</kbd>)}</span>
                            </Fragment>
                          ))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))
            ) : tab === "faq" ? (
              faq.map(({ title, questions }) => (
                <section key={title}>
                  <h3>{title}</h3>
                  {questions.map(({ id, title, text }) => (
                    <details key={id} id={id}>
                      <summary>{title}<Glyph name="chevDown" size={18} /></summary>
                      <div className="help-doc"><Doc text={text} /></div>
                    </details>
                  ))}
                </section>
              ))
            ) : manual[tab].map(({ id, level, title, text }) => {
              const Heading = level === 1 ? "h3" : "h4";
              return (
                <section className="help-doc" key={id}>
                  <Heading id={id} tabIndex={-1}>{title}</Heading>
                  <Doc text={text} />
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </Veil>
  );
}
