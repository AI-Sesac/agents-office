import { describe, expect, it } from "vitest";
import { ACTION, allowKey, CONFIRM_RULE, EFFECT, parseConfirms, shownKind, type ConfirmKind } from "./confirm";
import { INSTRUCTIONS, SOLO_INSTRUCTION, visible } from "./team";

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

describe("확인 카드의 규칙", () => {
  it("카드를 낼 수 있는 쪽만 규칙을 받는다", () => {
    for (const text of [SOLO_INSTRUCTION(), INSTRUCTIONS("lead"), INSTRUCTIONS("build")]) expect(text).toContain(CONFIRM_RULE);
    for (const role of ["design", "review"] as const) expect(INSTRUCTIONS(role)).not.toContain(CONFIRM_RULE);
  });
  it("위험한 일은 그대로 승인을 구한다", () => {
    const guarded = CONFIRM_RULE.split("\n").find((l) => l.includes("사용자의 승인을 구한다"))!;
    for (const risk of ["파일 지우기", "이 폴더 밖으로 내보내기", "전역 설치", "제거", "인터넷에 올리기", "결제", "끝나지 않는 명령"]) expect(guarded).toContain(risk);
    expect(CONFIRM_RULE).toContain("다른 명령이나 스크립트에 묶거나 터미널로 돌려서 하지 않는다");
  });
  it("목록에 없는 위험도 먼저 묻고, 맞는 카드가 없으면 실행하지 않고 대상과 영향을 설명해 확인받는다", () => {
    const line = CONFIRM_RULE.split("\n").find((l) => l.includes("위에 없어도 위험한 일"))!;
    for (const risk of ["다른 사람에게 보내기", "유료 호출", "데이터 초기화", "되돌리기 어려운 덮어쓰기"]) expect(line).toContain(risk);
    expect(line).toContain("네 권한으로 되더라도 먼저 묻는다");
    expect(line).toContain("맞는 카드가 없으면 실행하지 말고 대상과 영향을 쉬운 말로 설명해 사용자의 확인을 받는다");
    expect(line).toContain("run 카드로 바꿔 구하지 않고, 확인받은 범위만 한다");
  });
  it("프로젝트의 패키지와 일반 오류에는 카드를 내지 않고, 권한에 막혔을 때만 실행을 구한다", () => {
    expect(CONFIRM_RULE).toMatch(/네 권한으로 되고 되돌리기 쉬운 일은 승인을 구하지 않는다.*npm install.*빌드, 시험/);
    expect(INSTRUCTIONS("lead")).not.toContain("지우기, 설치, 인터넷에 올리기, 결제는 터미널로 하지 않는다. 확인 카드로 구한다.");
    expect(CONFIRM_RULE).toMatch(/일반 오류다\. 카드를 내지 말고/);
    expect(CONFIRM_RULE).toMatch(/실제로 권한에 막혔을 때\(.+\)만 실행을 구한다/);
  });
  it("카드에 목적, 대상, 영향을 쉬운 말로 밝히고 명령은 원문만 둔다. 채팅에서 다시 묻거나 승인을 권하지 않는다", () => {
    expect(CONFIRM_RULE).toContain("무엇을 위해 무엇을 하는지 쉬운 말로");
    expect(CONFIRM_RULE).toContain("사용자가 알아야 할 영향");
    expect(CONFIRM_RULE).toContain("명령의 원문만 쓴다");
    expect(CONFIRM_RULE).toContain("채팅에서 다시 묻지 않는다. 승인을 권하거나 재촉하지 않는다");
  });
  it("규칙의 보기는 앱이 읽는 모양이다", () => {
    expect(parseConfirms(CONFIRM_RULE)).toEqual([{ kind: "delete", summary: "더 쓰지 않는 옛 사진 3개를 휴지통으로 옮길까요?", detail: "old/a.jpg\nold/b.jpg\nold/c.jpg" }]);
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
