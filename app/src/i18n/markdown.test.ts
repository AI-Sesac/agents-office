import { expect, it, vi } from "vitest";
import { helpContent, helpDocs, searchHelp } from "../help";

const files = import.meta.glob(["../help/*.md", "../privacy*.md"], { eager: true, query: "?raw", import: "default" }) as Record<string, string>;
const headings = (text: string) => [...text.matchAll(/^(#{1,2}) .+$/gm)].map((match) => match[1]);

it("영어 도움말과 개인정보 안내는 한국어의 제목 수준과 순서를 따른다", () => {
  const originals = Object.keys(files).filter((path) => !path.endsWith(".en.md"));
  expect(originals).toHaveLength(8);
  for (const path of originals) {
    const english = files[path.replace(/\.md$/, ".en.md")];
    expect(english, path).toBeDefined();
    expect(english, path).not.toMatch(/[\p{Script=Hangul}·—–]/u);
    expect(headings(english), path).toEqual(headings(files[path]));
  }
  for (const section of ["Privacy policy", "Security notes", "User responsibilities"]) {
    expect(files["../privacy.en.md"].split(/\r?\n/)).toContain("## " + section);
  }
});

it("영어 도움말 목차와 FAQ를 열고 영어 본문만 검색한다", () => {
  const korean = helpDocs(false);
  vi.stubGlobal("navigator", { languages: ["en-US"] });
  const { manual, faq } = helpContent();
  const english = helpDocs(false);
  expect(english.every(({ title, text }) => !/\p{Script=Hangul}/u.test(title + text))).toBe(true);
  expect(english.find(({ tab }) => tab === "start")?.title).toBe(manual.start[0].title);
  expect(english.find(({ tab }) => tab === "faq")?.title).toBe(faq[0].questions[0].title);
  expect(searchHelp(korean[0].title, english)).toEqual([]);
  expect(searchHelp(manual.start[0].title, english)).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: manual.start[0].id }),
  ]));
});
