import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error 실제 AI 시험의 확인 함수. 타입 선언이 없는 mjs다.
import { jobs, toldEarly } from "../e2e/daily-work.mjs";

// 실제 AI를 부르지 않고, 일상 업무 시험이 결과를 가르는 기준만 본다.
const [first, second] = jobs.codex.steps.map((s: [string, (body: string, previous?: string) => void]) => s[1]);
const list = "바자회 준비 할 일\n\n- 담당: 민지 / 기한: 수요일 / 할 일: 포스터 인쇄\n- 담당: 준호 / 기한: 금요일 / 할 일: 의자 대여\n- 담당: 미정 / 기한: 미정 / 할 일: 주차 안내\n";
const listDone = list.replace("담당: 미정 / 기한: 미정", "담당: 소라 / 기한: 목요일");
const table = "| 담당 | 할 일 | 기한 |\n| --- | --- | --- |\n| 민지 | 포스터 인쇄 | 수요일 |\n| 준호 | 의자 대여 | 금요일 |\n| 미정 | 주차 안내 | 미정 |\n";
const tableDone = "| 담당 | 할 일      | 기한   |\n| ---- | --------- | ------ |\n| 민지 | 포스터 인쇄 | 수요일 |\n| 준호 | 의자 대여   | 금요일 |\n| 소라 | 주차 안내   | 목요일 |\n";
const nested = "1. 포스터 인쇄\n   - 담당: 민지\n   - 기한: 수요일\n2. 의자 대여\n   - 담당: 준호\n   - 기한: 금요일\n3. 주차 안내\n   - 담당: 미정\n   - 기한: 미정\n";
const nestedDone = nested.replace("담당: 미정", "담당: 소라").replace("기한: 미정", "기한: 목요일까지");

describe("할 일 정리의 확인 기준", () => {
  it.each([["목록", list, listDone], ["표", table, tableDone], ["여러 줄 목록", nested, nestedDone]])("%s에서 주차 안내만 바뀌면 통과한다", (_name, before, after) => {
    expect(() => first(before)).not.toThrow();
    expect(() => second(after, before)).not.toThrow();
  });
  it("하지 않기로 한 경품 추첨을 본문에 적으면 잡는다", () => {
    expect(() => first(`${list}\n(경품 추첨은 하지 않기로 해서 제외했습니다.)\n`)).toThrow("하지 않기로 한 일");
  });
  it.each([
    ["목록의 다른 기한", listDone.replace("금요일", "토요일, 금요일"), list],
    ["목록의 다른 줄 삭제", listDone.replace("바자회 준비 할 일\n", ""), list],
    ["목록에 새 줄", `${listDone}- 확인 필요\n`, list],
    ["표의 다른 칸", tableDone.replace("의자 대여", "의자 20개 대여"), table],
    ["표의 다른 행 순서", table.replace("| 민지 | 포스터 인쇄 | 수요일 |\n| 준호 | 의자 대여 | 금요일 |", "| 준호 | 의자 대여 | 금요일 |\n| 민지 | 포스터 인쇄 | 수요일 |").replace("| 미정 | 주차 안내 | 미정 |", "| 소라 | 주차 안내 | 목요일 |"), table],
    ["여러 줄 목록의 다른 담당", nestedDone.replace("담당: 준호", "담당: 준호, 소라"), nested],
  ])("%s가 바뀌면 잡는다", (_name, after, before) => expect(() => second(after, before)).toThrow("주차 안내 밖의 내용이 바뀜"));
  it("주차 안내를 고치지 않고 덧붙이기만 하면 잡는다", () => {
    expect(() => second(`${list}- 담당: 소라 / 기한: 목요일 / 할 일: 주차 안내\n`, list)).toThrow("미정이 남음");
  });
});

describe("마지막 답보다 먼저 보인 글자 수", () => {
  afterEach(() => vi.restoreAllMocks());
  const request = "같은 파일에 100자 이내로 줄여 줘.";
  const body = "가".repeat(80);
  const turns = (lead: string, build = "줄였습니다.", review = "고칠 것이 없습니다.") => [["lead", lead], ["build", build], ["review", review], ["lead", "끝"]].map(([role, said]) => ({ role, body: said }));
  const told = (...said: Parameters<typeof turns>) => () => toldEarly(turns(...said), request, body);
  it("확인되지 않은 수치를 그대로 보이면 잡고, 앱이 밝힌 것과 맞는 값은 통과한다", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(told("총 62자이며 줄이겠습니다.")).toThrow("먼저 보인 답");
    expect(told("만들기에게 맡기겠습니다.", "67자로 줄였습니다.")).toThrow("먼저 보인 답");
    expect(told("아직 저장 전입니다. 아래 글자 수는 저장한 글을 센 값이 아닙니다.\n\n총 62자이며 줄이겠습니다.")).not.toThrow();
    expect(told("100자 이내로 줄이겠습니다.", "80자로 줄였습니다.", "글자 수 정정: 저장한 글 전체는 80자입니다 (공백 포함, 앞뒤 공백 제외).\n\nAI가 쓴 원문:\n\n67자입니다.")).not.toThrow();
  });
});
