import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Bar } from "./components/Bar";
import { Chip } from "./components/Chip";
import { RoleList } from "./components/RoleList";
import { Who } from "./components/Who";
import { ROLE_NAME } from "./roles";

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

it("Chip의 파일 이름과 빼기 버튼을 그린다", () => {
  expect(renderToStaticMarkup(createElement(Chip, { path: "/room/photo.png", onRemove: () => {} }))).toMatchSnapshot();
});

it("Bar의 사용량과 너비 상한을 그린다", () => {
  expect(renderToStaticMarkup(createElement(Bar, { ai: "codex", used: 105 }))).toMatchSnapshot();
});
