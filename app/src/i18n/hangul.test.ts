/// <reference types="node" />
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, it } from "vitest";

const prompts: Record<string, readonly string[]> = {
  "ai/codex.ts": ["WINDOWS_CODEX_NOTE"], // CLI의 PowerShell 지시
  "attach.ts": ["withFiles"], // 모델에 파일 목록을 덧붙이는 문구
  "browser.ts": ["BROWSER_RULE", "formatBrowserResult"], // 모델에 넘기는 브라우저 규칙과 실행 보고
  "confirm.ts": ["CONFIRM_RULE", "resultPrompt"], // 모델에 넘기는 확인 카드 규칙과 결과
  "ref.ts": ["said", "who", "refNotes"], // 모델 프롬프트에 인용하는 대화
  "reply.ts": ["withReply"], // 모델에 인용하는 답글
  "talk.ts": ["workNote", "pastFor"], // 모델에 넘기는 진행 상태와 앞선 대화
  "team.ts": ["REPLY_RULE", "STRAY", "DELEGATES", "visibleLead", "DOC_RULE", "FILE_TOOL_RULE", "FACT_RULE", "SOURCE_RULE", "SPENT_RULE", "PERMISSION_RULE", "BLOCKED_RULE", "REPORT_RULE", "NEXT_RULE", "SOLO", "TEAM", "CODEX_RESULT", "CODEX_COMMAND_REMINDER", "WINDOWS_CODEX_REMINDER", "WINDOWS_AI", "WINDOWS_CARD_FORM", "WINDOWS_CARD_SCOPE", "WINDOWS_CARD", "WINDOWS_DIRECT", "windowsWorkRule", "INSTRUCTIONS", "instructionLanguageLine", "blockedNote", "lengthNote", "changeNote", "PROMPTS"], // 역할 지시와 역할 간 전달
  "terminal.ts": ["label", "termNote", "TERMINAL_RULE", "TERMINAL_REMINDER", "keysResult"], // 모델이 읽는 터미널 규칙과 보고
  "web.ts": ["formatPages"], // 모델에 참고 웹페이지를 붙일 때 쓰는 머리말
};

const literals: Record<string, readonly string[]> = {
  "backend.ts": ["첨부/"], // 디스크 폴더
  "screens/chat/Chat.tsx": ["/첨부", "첨부/", "붙여넣기.png"], // 디스크에 남는 이름
  "screens/settings/Settings.tsx": ["한국어"], // 어느 언어에서나 같은 언어 자체 이름
  "talk.ts": [
    "첨부/브라우저/", // 디스크 폴더
    // 모델에 전달하는 브라우저 실행 보고, 재개 지시, 터미널 결과 및 중단 기록.
    "[앱의 알림: 지시문이 바뀌었다. 앞의 지시문 대신 아래를 따른다.]",
    "지금", "작업에서 브라우저를 쓰고 있습니다.", "터미널",
    "명령을 실행하지 않았다. 시작 태그와 끝 태그가 다르다. <browser>와 </browser> 사이에 명령을 다시 써라.",
    "멈추기 전까지 바뀐 파일: 앱이 작업 전후의 폴더를 비교한 것", "작업을 멈췄다. 바뀐 파일은 그대로 있다.",
  ],
  "talk/tab.ts": [
    // 모델에 전달하는 브라우저 실행 보고.
    "묶음의 시간 제한에 도달했습니다.", "open 실패: 허용되지 않는 주소입니다.", "됨",
    "open 실패: 검토는 계속 허용된 사이트만 열 수 있습니다.", "open 대기: 사용자 확인이 필요합니다.",
    "실패:", "화면 읽기 실패:",
  ],
};

const parsers: Record<string, readonly string[]> = {
  "recommend.ts": ["HINTS"], // 사용자의 한국어와 영어 말에서 작업을 판단하는 표현
  "length.ts": ["asksLength", "counts"], // 글자 수를 정한 요청과 AI의 답에 적힌 글자 수
  "ref.ts": ["REF"], // 저장된 한국어 참조 키를 계속 읽는다.
  "team.ts": ["parseNext", "promisedHandoff"], // 기존 AI 출력의 추천·인계 판정
};

function inNamedScope(node: ts.Node, names: readonly string[] | undefined): boolean {
  if (!names) return false;
  for (let parent = node.parent; parent; parent = parent.parent) {
    if ((ts.isVariableDeclaration(parent) || ts.isFunctionDeclaration(parent))
      && parent.name && ts.isIdentifier(parent.name) && names.includes(parent.name.text)) return true;
  }
  return false;
}

it("src의 화면·로직 한글 리터럴은 사전에서 읽는다", () => {
  const base = new URL("../", import.meta.url);
  const files = globSync("**/*.{ts,tsx}", {
    cwd: fileURLToPath(base),
    exclude: ["**/*.test.*", "**/*.spec.*", "sample.ts", "i18n/ko*.ts"],
  });
  const violations: string[] = [];
  for (const path of files) {
    const name = path.replaceAll("\\", "/");
    const source = ts.createSourceFile(name, readFileSync(new URL(name, base), "utf8"), ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node) {
      const regex = ts.isRegularExpressionLiteral(node);
      const text = regex ? node.getText(source)
        : ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateLiteralToken(node) ? node.text.trim() : "";
      if (/\p{Script=Hangul}/u.test(text)
        && !inNamedScope(node, prompts[name])
        && !(regex && inNamedScope(node, parsers[name]))
        && !literals[name]?.includes(text)) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        violations.push(`${name}:${line + 1} ${text}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  expect(violations).toEqual([]);
});
