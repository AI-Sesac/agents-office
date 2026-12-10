import { describe, expect, it } from "vitest";
import { ACTION, allowKey, EFFECT, parseConfirms, shownKind, type ConfirmKind } from "./confirm";
import { visible } from "./team";

describe("확인 요청 읽기", () => {
  const text = '옛 사진을 정리할게요.\n\n<confirm kind="delete" summary="옛 사진 2개를 지울까요?">\n old/a.jpg \n\nold/b.jpg\n</confirm>';
  it("종류, 물음, 내용을 읽는다", () => {
    expect(parseConfirms(text)).toEqual([{ kind: "delete", summary: "옛 사진 2개를 지울까요?", detail: "old/a.jpg\nold/b.jpg" }]);
    expect(parseConfirms("<confirm summary='도구를 설치할까요?' kind='install'>npm install</confirm>")).toEqual([{ kind: "install", summary: "도구를 설치할까요?", detail: "npm install" }]);
  });
  it("모르는 종류, 빈 물음, 빈 내용은 버린다", () => {
    expect(parseConfirms('<confirm kind="format" summary="밀까요?">rm -rf /</confirm>')).toEqual([]);
    expect(parseConfirms('<confirm kind="delete" summary="">a.txt</confirm>')).toEqual([]);
    expect(parseConfirms('<confirm kind="delete" summary="지울까요?">\n \n</confirm>')).toEqual([]);
    expect(parseConfirms("그냥 답")).toEqual([]);
  });
  it("화면에는 확인 요청의 모양을 보이지 않는다. 쓰는 중에도", () => {
    expect(visible(text)).toBe("옛 사진을 정리할게요.");
    expect(visible('정리할게요.\n<confirm kind="delete" summary="지울')).toBe("정리할게요.");
    expect(visible("정리할게요.\n<conf")).toBe("정리할게요.");
  });

  it("설치한 것을 지우는 일은 제거로 보인다. 설치로 적혀 와도 명령이 제거이면 제거다", () => {
    expect(parseConfirms('<confirm kind="uninstall" summary="옛 도구를 지울까요?">npm uninstall old-tool</confirm>')).toEqual([{ kind: "uninstall", summary: "옛 도구를 지울까요?", detail: "npm uninstall old-tool" }]);
    expect([ACTION.uninstall, EFFECT.uninstall]).toEqual(["제거", "이 컴퓨터에서 제거됩니다."]);
    const shown = (kind: ConfirmKind, detail: string) => shownKind({ kind, detail });
    expect(shown("install", "npm uninstall @tiptap/core @tiptap/react")).toBe("uninstall");
    expect(shown("install", "brew remove ffmpeg")).toBe("uninstall");
    expect(shown("install", "pip uninstall -y requests")).toBe("uninstall");
    expect(shown("install", "npm install left-pad")).toBe("install");
    expect(parseConfirms('<confirm kind="run" summary="빌드를 실행할까요?">flutter build macos</confirm>')).toEqual([{ kind: "run", summary: "빌드를 실행할까요?", detail: "flutter build macos" }]);
    expect([ACTION.run, shown("run", "flutter test")]).toEqual(["실행", "run"]);
    // 지우고 다시 까는 명령은 설치로 둔다.
    expect(shown("install", "npm uninstall a && npm install b")).toBe("install");
    expect(shown("uninstall", "npm uninstall a")).toBe("uninstall");
    expect(shown("pay", "remove card")).toBe("pay");
  });
  it("실행 카드는 한 줄짜리 단순한 명령만 계속 허용할 수 있고, 무엇이든 돌리는 프로그램은 안 된다", () => {
    const key = (detail: string) => allowKey({ kind: "run", detail });
    expect(key("flutter build macos")).toBe("flutter");
    expect(key("./gradlew assembleDebug")).toBe("./gradlew");
    expect(key("npm test -- --watch=false")).toBe("npm");
    for (const d of ["sh check.sh", "bash -c x", "sudo make install", "/bin/rm -rf build", "npx something", "python3 a.py", "curl https://x", "flutter build && rm -rf ~", "make | tee log", "echo $(whoami)", "a\nb", "make > out"]) expect(key(d)).toBeNull();
    expect(allowKey({ kind: "install", detail: "npm install" })).toBeNull();
  });
});

it("외부 사이트 카드의 허용은 호스트 단위이고 브라우저 요청에서만 만든다", () => {
  const key = (detail: string) => allowKey({ kind: "browse", detail });
  expect([ACTION.browse, EFFECT.browse]).toEqual(["열기", "AI가 이 사이트를 엽니다."]);
  expect(key("HTTPS://Example.COM.:8443/path?q=1")).toBe("site:example.com");
  expect(key("https://example.com/other")).toBe("site:example.com");
  expect(key("http://localhost@evil.com")).toBeNull();
  expect(key("http://localhost:5173")).toBeNull();
  expect(parseConfirms('<confirm kind="browse" summary="열까요?">https://example.com</confirm>')).toEqual([]);
});
