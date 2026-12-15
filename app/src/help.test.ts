import { describe, expect, it } from "vitest";
import faq from "./help/faq.md?raw";
import faqEn from "./help/faq.en.md?raw";
import { HELP_FAQ, HELP_MANUAL, HELP_TABS, helpDocs, parseFaq, searchHelp } from "./help";
import { shortcuts } from "./shortcuts";

const docs = helpDocs(false);

describe("도움말", () => {
  it("여덟 탭마다 소제목과 본문이 있다", () => {
    expect(Object.keys(HELP_TABS)).toEqual(["start", "rooms", "chat", "confirm", "office", "settings", "keys", "faq"]);
    for (const tab of Object.keys(HELP_TABS)) {
      const entries = docs.filter((entry) => entry.tab === tab);
      expect(entries.length).toBeGreaterThan(0);
      expect(entries.every(({ title, text }) => title.trim() && text.trim())).toBe(true);
    }
    expect(new Set(docs.map(({ id }) => id)).size).toBe(docs.length);
  });

  it("질문 34개를 일곱 묶음 안에 담는다", () => {
    expect(HELP_FAQ.map(({ title }) => title)).toEqual([
      "요금과 AI", "연결과 로그인", "오류와 답", "방과 파일", "화면과 설정", "업데이트", "오피스",
    ]);
    const groups = faq.trim().split(/(?=^# )/m);
    expect(groups.every((group) => /^# .+\r?\n\r?\n## /m.test(group) && group.startsWith("# "))).toBe(true);
    expect(HELP_FAQ.every(({ questions }) => questions.length >= 2 && questions.length <= 7)).toBe(true);
    const titles = HELP_FAQ.flatMap(({ questions }) => questions.map(({ title }) => title));
    expect(titles).toEqual([...faq.matchAll(/^## (.+)$/gm)].map((match) => match[1]));
    expect(new Set(titles).size).toBe(34);
  });

  it.each([["한국어", faq], ["영어", faqEn]])("%s FAQ의 CRLF 원고도 LF와 동일하게 파싱한다", (_, markdown) => {
    const lf = markdown.replace(/\r\n/g, "\n");
    expect(parseFaq(lf.replace(/\n/g, "\r\n"))).toEqual(parseFaq(lf));
  });

  it("띄어쓰기와 대소문자, 마크다운 기호를 무시한다", () => {
    expect(searchHelp("글자크기", docs)[0]).toMatchObject({ tab: "settings", title: "글자 크기" });
    expect(searchHelp("**agentoffice**", docs)[0]).toMatchObject({ tab: "start", match: "Agent Office" });
    const result = searchHelp("계속허용", docs).find(({ title }) => title === "권한");
    expect(result?.match).toBe("계속 허용");
    expect(result?.after).not.toContain("**");
    expect(result?.after.length).toBeLessThanOrEqual(41);
  });

  it("단축키 이름과 키를 찾는다", () => {
    expect(searchHelp("설정열기", docs)[0]).toMatchObject({ tab: "keys", title: "설정 열기/닫기" });
    expect(searchHelp("shift enter", docs)[0]).toMatchObject({ tab: "keys", match: "Shift Enter" });
  });

  it("검색어가 없거나 일치하지 않으면 빈 목록을 돌려준다", () => {
    expect(searchHelp("  ", docs)).toEqual([]);
    expect(searchHelp("찾을 수 없는 문장 987654", docs)).toEqual([]);
  });

  it("맥과 윈도우에 맞는 단축키 14개를 제공한다", () => {
    const mac = shortcuts(false);
    const win = shortcuts(true);
    expect(mac).toHaveLength(14);
    expect(win).toEqual(mac.map((row) => ({ ...row, keys: row.keys.map((keys) => keys.map((key) => key === "⌘" ? "Ctrl" : key)) })));
    expect(mac.filter(({ keys }) => keys[0][0] === "⌘").map(({ keys }) => keys[0][1])).toEqual([",", "+", "-", "0"]);
  });

  it("원고에서 안내하는 키 조합과 표가 일치한다", () => {
    const keys = (label: string, windows = false) => shortcuts(windows).find((row) => row.label === label)?.keys;
    const body = (tab: string, title: string) => HELP_MANUAL[tab].find((entry) => entry.title === title)?.text;
    for (const [windows, mod] of [[false, "Cmd"], [true, "Ctrl"]] as const) {
      const setting = keys("설정 열기/닫기", windows)![0].join("+").replace("⌘", mod);
      expect(body("settings", "설정")).toContain(`\`${setting}\``);
      for (const label of ["글자 크게", "글자 작게", "글자 100%"]) {
        const [modifier, key] = keys(label, windows)![0];
        expect(modifier).toBe(windows ? "Ctrl" : "⌘");
        expect(body("settings", "글자 크기")).toContain(mod);
        expect(body("settings", "글자 크기")).toContain(`\`${key}\``);
      }
    }
    for (const [tab, title, label] of [
      ["settings", "설정", "창 닫기"], ["office", "오피스", "오피스에서 대화로"], ["chat", "대화하기", "답 멈추기"],
      ["chat", "스킬 쓰기", "스킬 목록 (맨 앞)"], ["chat", "파일과 이미지 넣기", "방 폴더의 파일 목록"],
    ]) {
      expect(body(tab, title)).toContain(keys(label)![0][0]);
    }
  });

  it("가운뎃점과 줄표를 쓰지 않는다", () => {
    const copy = [...Object.values(HELP_TABS), faq, ...docs.flatMap(({ title, text }) => [title, text])].join("\n");
    expect(copy).not.toMatch(/[·—]/);
  });
});
