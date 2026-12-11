import { tr } from "./i18n/lang";
/** 답글. 앞의 말 하나를 가리켜 답한다. 말에는 가리킨 말의 id만 남긴다. */
import { fileName } from "./attach";
import { ko, type Dict } from "./i18n/ko";
import type { Message } from "./rooms";

/** 그 말을 한 이. 화면에 보이는 이름이다. */
export function speaker(m: Pick<Message, "author" | "ai" | "role">, t: Dict = tr()): string {
  if (m.author !== "ai" || !m.ai) return t.refs.me;
  return m.role ? `${t.names[m.ai]} (${t.names[m.role]})` : t.names[m.ai];
}

/** 가리킨 말을 한 줄로 줄인 것. 글이 없으면 붙인 파일의 이름을 보인다. */
export function snippet(m: Pick<Message, "body" | "attachments">, max = 80): string {
  const text = m.body.replace(/```/g, " ").replace(/\*\*|`|^#+\s+/gm, "").replace(/\s+/g, " ").trim() || m.attachments.map(fileName).join(", ");
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

const QUOTE_MAX = 1500;
/** AI에게 건넬 글. 사용자가 가리킨 말을 앞에 인용으로 적는다. 긴 말은 앞부분만 적는다. */
export function withReply(body: string, target?: Message | null): string {
  if (!target) return body;
  const said = target.body.trim() || target.attachments.map(fileName).join(", ");
  const quote = (said.length > QUOTE_MAX ? `${said.slice(0, QUOTE_MAX)}…` : said).split("\n").map((l) => `> ${l}`).join("\n");
  const who = target.author === "ai" ? speaker(target, ko) : "사용자";
  return `[사용자가 앞의 말 하나를 가리켜 답한다. 가리킨 말: ${who}]\n${quote}\n\n${body}`.trim();
}
