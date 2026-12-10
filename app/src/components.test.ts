import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Bar } from "./components/Bar";
import { Chip } from "./components/Chip";
import { CloseButton } from "./components/CloseButton";
import { RoleList } from "./components/RoleList";
import { RoleRow } from "./components/RoleRow";
import { StateDot } from "./components/StateDot";
import { Switch } from "./components/Switch";
import { Who } from "./components/Who";
import { RoleIcon } from "./icons";
import { ROLE_NAME } from "./roles";

it("CloseButton은 닫기 이름표와 글자 없는 28px SquareX를 그린다", () => {
  const markup = renderToStaticMarkup(createElement(CloseButton, { id: "x", onClose: () => {} }));
  expect(markup).toMatch(/aria-label="닫기"/);
  expect(markup.replace(/<[^>]+>/g, "")).toBe("");
  expect(markup).toMatchSnapshot();
});

it("Who의 AI 이름과 꺼짐 표시를 그린다", () => {
  expect(renderToStaticMarkup(createElement(Who, { ai: "claude", off: true }))).toMatchSnapshot();
});

it("RoleList의 역할별 AI, 상태, 모델과 추가 내용을 그린다", () => {
  expect(renderToStaticMarkup(createElement(RoleList, {
    roles: { lead: "gemini", design: "claude", build: "codex", review: "claude" },
    states: { lead: "working", design: "done", build: "waiting", review: "off" },
    detail: (role) => `${ROLE_NAME[role]} 모델`,
    extra: (role) => role === "lead" ? createElement("button", { type: "button" }, "바꾸기") : null,
  }))).toMatchSnapshot();
});

it("StateDot은 접힌 띠에서는 제목 없이, 역할 줄에서는 제목과 함께 상태를 그린다", () => {
  expect(renderToStaticMarkup(createElement(StateDot, { state: "sleep" })))
    .toBe('<i class="dot s-sleep" role="img" aria-label="슬립"></i>');
  expect(renderToStaticMarkup(createElement(StateDot, { state: "sleep", titled: true })))
    .toBe('<i class="dot s-sleep" role="img" aria-label="슬립" title="슬립"></i>');
});

it("RoleRow는 1:1 팀장 줄의 모델과 추가 내용을 기존 순서로 그린다", () => {
  const icon = renderToStaticMarkup(createElement(RoleIcon, { role: "lead" }));
  const who = renderToStaticMarkup(createElement(Who, { ai: "claude" }));
  const row = { role: "lead", ai: "claude", detail: "Opus (높음)" } as const;
  expect(renderToStaticMarkup(createElement(RoleRow, row)))
    .toBe(`<li data-role="lead"><span class="role">${icon}팀장</span>${who}<small class="detail">Opus (높음)</small></li>`);
  expect(renderToStaticMarkup(createElement(RoleRow, { ...row, state: "sleep" }, createElement("button", { type: "button" }, "바꾸기"))))
    .toBe(`<li data-role="lead" data-state="sleep"><span class="role">${icon}팀장</span>${who}<i class="dot s-sleep" role="img" aria-label="슬립" title="슬립"></i><small class="detail">Opus (높음)</small><button type="button">바꾸기</button></li>`);
});

it("RoleRow는 팀 역할 줄에서 모델이 생략된 경우와 빈 문자열인 경우를 구분한다", () => {
  const icon = renderToStaticMarkup(createElement(RoleIcon, { role: "design" }));
  const who = renderToStaticMarkup(createElement(Who, { ai: "codex" }));
  const row = { role: "design", ai: "codex" } as const;
  const start = `<li data-role="design"><span class="role">${icon}${ROLE_NAME.design}</span>${who}`;
  expect(renderToStaticMarkup(createElement(RoleRow, row))).toBe(`${start}</li>`);
  expect(renderToStaticMarkup(createElement(RoleRow, { ...row, detail: "" }))).toBe(`${start}<small class="detail"></small></li>`);
});

it("Chip의 파일 이름과 빼기 버튼을 그린다", () => {
  expect(renderToStaticMarkup(createElement(Chip, { path: "/room/photo.png", onRemove: () => {} }))).toMatchSnapshot();
});

it("Bar의 사용량과 너비 상한을 그린다", () => {
  expect(renderToStaticMarkup(createElement(Bar, { ai: "codex", used: 105 }))).toMatchSnapshot();
});

it.each([
  ["켬", { on: true, label: "클로드" }],
  ["끔", { on: false, label: "코덱스" }],
  ["비활성", { on: false, disabled: true, label: "코덱스" }],
  ["제목 참조", { on: true, labelledBy: "settings-browser-title" }],
  ["MCP", { on: true, label: "pencil", "data-mcp-ai": "codex", "data-mcp-name": "pencil" }],
] as const)("Switch (%s)는 글자 없이 네이티브 단추를 그린다", (_, props) => {
  const markup = renderToStaticMarkup(createElement(Switch, { ...props, onToggle: () => {} }));
  expect(markup).toMatch(/^<button type="button" role="switch" class="switch" [^>]+><\/button>$/);
  expect(markup).toMatchSnapshot();
});
