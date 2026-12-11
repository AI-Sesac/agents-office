import { expect, test, vi } from "vitest";
import { listen } from "./listen";

test("리스너는 등록된 동안에만 불린다", () => {
  const target = new EventTarget();
  const fn = vi.fn();
  const unlisten = listen(target, "test", fn);

  target.dispatchEvent(new Event("test"));
  expect(fn).toHaveBeenCalledTimes(1);
  unlisten();
  target.dispatchEvent(new Event("test"));
  expect(fn).toHaveBeenCalledTimes(1);
});

test("캡처 옵션으로 등록한 리스너만 해제한다", () => {
  const target = new EventTarget();
  const fn = vi.fn();
  target.addEventListener("test", fn);
  const unlisten = listen(target, "test", fn, true);

  target.dispatchEvent(new Event("test"));
  expect(fn).toHaveBeenCalledTimes(2);
  unlisten();
  target.dispatchEvent(new Event("test"));
  expect(fn).toHaveBeenCalledTimes(3);
  target.removeEventListener("test", fn);
  target.dispatchEvent(new Event("test"));
  expect(fn).toHaveBeenCalledTimes(3);
});

test("해제 함수를 두 번 불러도 오류가 없다", () => {
  const target = new EventTarget();
  const fn = vi.fn();
  const unlisten = listen(target, "test", fn);

  unlisten();
  expect(unlisten).not.toThrow();
  target.dispatchEvent(new Event("test"));
  expect(fn).not.toHaveBeenCalled();
});
