/**
 * AI의 답에 섞인 마크다운을 화면용 조각으로 나눈다. 굵게, 코드, 목록, 제목, 코드 덩어리, 표만 다룬다.
 * 그림 같은 나머지는 글자 그대로 둔다. 링크는 글자만 남긴다(주소와 경로는 보이지 않는다).
 */
export type Inline = { text: string; bold?: boolean; code?: boolean };
export type Block =
  | { kind: "p"; lines: Inline[][] }
  | { kind: "h"; text: Inline[]; level: number }
  | { kind: "ul"; items: Inline[][] }
  /** start: AI가 쓴 첫 번호. 번호 줄 사이에 다른 줄이 끼면 목록이 나뉘는데, 나뉜 뒤에도 1부터 다시 세지 않게 한다. */
  | { kind: "ol"; items: Inline[][]; start: number }
  | { kind: "pre"; text: string }
  /** align: 칸마다 구분 줄의 쌍점으로 정한 정렬. 행의 칸 수는 머리에 맞춘다. */
  | { kind: "table"; head: Inline[][]; align: Align[]; rows: Inline[][][] };
export type Align = "left" | "center" | "right" | null;

/** 표의 한 줄을 칸으로 나눈다. 양 끝의 세로줄은 떼고, 코드 안과 \| 의 세로줄은 칸을 나누지 않는다. */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let code = false;
  const t = line.trim().replace(/^\|/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "\\" && t[i + 1] === "|") { cur += "|"; i++; }
    else if (c === "`") { code = !code; cur += c; }
    else if (c === "|" && !code) { out.push(cur.trim()); cur = ""; }
    else cur += c;
  }
  if (cur.trim() || !t.endsWith("|")) out.push(cur.trim());
  return out;
}
const SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  const push = (text: string, style: Partial<Inline> = {}) => text && out.push({ text, ...style });
  // 코드, 굵게, 링크 순으로 찾는다. 코드 안의 별표는 건드리지 않는다.
  const re = /`([^`\n]+)`|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|\[([^\]\n]+)\]\([^)\n]*\)/g;
  let last = 0;
  for (const m of s.matchAll(re)) {
    push(s.slice(last, m.index));
    if (m[1] !== undefined) push(m[1], { code: true });
    else if (m[2] !== undefined || m[3] !== undefined) push(m[2] ?? m[3], { bold: true });
    else push(m[4]);
    last = m.index + m[0].length;
  }
  push(s.slice(last));
  return out;
}

export function parseMd(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "p", lines: para.map(parseInline) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^\s*```/.test(line);
    if (fence) {
      flush();
      const body: string[] = [];
      // 닫는 표시가 없으면(쓰는 중) 끝까지를 코드로 본다.
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) body.push(lines[i]);
      blocks.push({ kind: "pre", text: body.join("\n") });
      continue;
    }
    // 표: 세로줄이 든 머리 줄 바로 다음에 구분 줄(---, :---:)이 오고, 칸 수가 같아야 한다.
    if (line.includes("|") && i + 1 < lines.length && SEP.test(lines[i + 1]) && lines[i + 1].includes("-")) {
      const head = cells(line);
      const seps = cells(lines[i + 1]);
      if (head.length > 1 && seps.length === head.length) {
        flush();
        const align: Align[] = seps.map((c) => (c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : c.startsWith(":") ? "left" : null));
        const rows: Inline[][][] = [];
        for (i += 2; i < lines.length && lines[i].includes("|") && lines[i].trim(); i++) {
          const r = cells(lines[i]);
          rows.push(head.map((_, n) => parseInline(r[n] ?? "")));
        }
        i--;
        blocks.push({ kind: "table", head: head.map(parseInline), align, rows });
        continue;
      }
    }
    const h = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    const li = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/.exec(line);
    if (!line.trim()) flush();
    else if (h) { flush(); blocks.push({ kind: "h", level: h[1].length, text: parseInline(h[2]) }); }
    else if (li) {
      flush();
      const kind = li[1] ? "ul" : "ol";
      const prev = blocks.at(-1);
      if (prev && prev.kind === kind) prev.items.push(parseInline(li[3]));
      else blocks.push(kind === "ul" ? { kind, items: [parseInline(li[3])] } : { kind, items: [parseInline(li[3])], start: Number(li[2]) });
    } else if (/^\s{2,}\S/.test(line) && (blocks.at(-1)?.kind === "ul" || blocks.at(-1)?.kind === "ol") && !para.length) {
      // 목록 항목이 다음 줄로 이어진 것.
      const items = (blocks.at(-1) as { items: Inline[][] }).items;
      items[items.length - 1] = [...items[items.length - 1], { text: " " }, ...parseInline(line.trim())];
    } else para.push(line);
  }
  flush();
  return blocks;
}
