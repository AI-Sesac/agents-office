/**
 * 마크다운을 화면에 그린다(GFM: 표, 취소선, 할 일 목록, 각주까지). 날 HTML은 그리지 않고 글자로 둔다.
 * 웹 링크(http, https)만 누를 수 있게 그리고(앱이 브라우저로 연다, App의 openLink), 나머지 링크는 글자만 남긴다. 그림은 대체 글만 남긴다.
 */
import { memo } from "react";
import { useT } from "./hooks/useT";
import Markdown, { type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { Glyph } from "./icons";
import { WEB } from "./links";

export { WEB } from "./links";

const BASE: Components = {
  // 각주에서 본문으로 돌아가는 링크(↩)는 글자로 남기면 뜻이 없어 뺀다.
  a: ({ children, href, ...p }) => ("data-footnote-backref" in p ? null : href && WEB.test(href) ? <a href={href} data-web>{children}</a> : <>{children}</>),
  img: ({ alt }) => <>{alt}</>,
  // 할 일 목록의 칸. 브라우저의 누를 수 없는 체크 칸은 끝난 것과 남은 것의 모양이 달라 직접 그린다.
  input: ({ checked }) => (
    <span className="check" role="checkbox" aria-checked={!!checked} aria-disabled>
      {checked && <Glyph name="check" size={13} />}
    </span>
  ),
  table: ({ children }) => <div className="table-wrap"><table>{children}</table></div>,
};
/** 대화: 제목은 단계와 상관없이 같은 크기로, 줄바꿈은 쓴 그대로. */
const CHAT: Components = { ...BASE, h1: "h3", h2: "h3", h4: "h3", h5: "h3", h6: "h3" };
/** 도움말: 큰 제목과 작은 제목 두 단계. 원문의 줄바꿈은 이어 쓴다. */
const DOC: Components = { ...BASE, h1: "h3", h2: "h4", h3: "h4", h5: "h4", h6: "h4" };

// "• "로 시작하는 줄도 목록으로 본다(AI가 가끔 쓴다).
const bullets = (s: string) => s.replace(/^(\s*)•\s/gm, "$1- ");

/** AI의 답. */
export const Md = memo(function Md({ text }: { text: string }) {
  const t = useT();
  return (
    <div className="bubble md">
      <Markdown remarkPlugins={[remarkGfm, remarkBreaks]} remarkRehypeOptions={{ footnoteLabel: t.common.footnote }} components={CHAT}>{bullets(text)}</Markdown>
    </div>
  );
});

/** 도움말의 설명서와 자주 묻는 질문. */
export function Doc({ text }: { text: string }) {
  const t = useT();
  return <Markdown remarkPlugins={[remarkGfm]} remarkRehypeOptions={{ footnoteLabel: t.common.footnote }} components={DOC}>{text}</Markdown>;
}
