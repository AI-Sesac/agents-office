import { useEffect, useState } from "react";
import { useT } from "../../hooks/useT";
import noticesUrl from "../../notices.json?url";

type Catalog = typeof import("../../notices.json");

export function Licenses() {
  const t = useT().settings;
  const [catalog, setCatalog] = useState<Catalog | null>();
  const [query, setQuery] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch(noticesUrl, { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    }).then(setCatalog).catch(() => {
      if (!controller.signal.aborted) setCatalog(null);
    });
    return () => controller.abort();
  }, []);

  const term = query.trim().toLowerCase();
  const matches = catalog?.packages.filter(p => (p.name + " " + p.license).toLowerCase().includes(term));
  return (
    <section id="settings-licenses" aria-labelledby="licenses-title">
      <h3 id="licenses-title">{t.licensesTitle}</h3>
      <p className="settings-desc">{t.licensesDesc}</p>
      <input type="search" aria-label={t.licensesSearch} placeholder={t.licensesSearch}
        value={query} onChange={event => setQuery(event.target.value)} />
      <p role="status">{matches ? t.licensesCount(matches.length) : catalog === null ? t.licensesError : t.licensesLoading}</p>
      {catalog && matches?.map(pkg => (
        <details key={pkg.url} data-package={pkg.name}>
          <summary><strong>{pkg.name}</strong> <span>{pkg.version}</span> <span>{pkg.license}</span></summary>
          <a href={pkg.url}>{t.licensesSource} ({pkg.name})</a>
          {pkg.notices.map(index => <pre key={index}>{catalog.texts[index]}</pre>)}
        </details>
      ))}
    </section>
  );
}
