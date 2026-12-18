import { BROWSER_RULE } from "./browser";
import { stamp } from "./talk";
import { describe, expect, it } from "vitest";
import { parseConfirms } from "./confirm";
import { BLOCKED_RULE, INSTRUCTIONS, PERMISSION_RULE, REPORT_RULE, SOLO_INSTRUCTION, changeNote, parseHandoff, parseNext, parseVerdict, promisedHandoff, visible, windowsWorkRule } from "./team";

describe("넘기기와 판정 읽기", () => {
  it("팀장의 넘기기를 읽는다", () => {
    const text = '코덱스에게 맡길게요.\n\n<handoff to="build">\nindex.html에 영업시간을 넣어라.\n기준: 평일 9~18시.\n</handoff>';
    expect(parseHandoff(text)).toEqual({ to: "build", task: "index.html에 영업시간을 넣어라.\n기준: 평일 9~18시." });
    expect(parseHandoff("<handoff to='design'>구조를 정해라</handoff>")).toEqual({ to: "design", task: "구조를 정해라" });
  });
  it("넘길 수 없는 곳, 빈 지시, 넘기기 없는 답은 넘기지 않는다", () => {
    expect(parseHandoff('<handoff to="review">봐 줘</handoff>')).toBeNull();
    expect(parseHandoff('<handoff to="build">  </handoff>')).toBeNull();
    expect(parseHandoff("영업시간은 9시부터예요.")).toBeNull();
  });
  it("검토의 마지막 판정을 따르고, 없으면 통과다", () => {
    expect(parseVerdict("제목이 빠졌어요.\n<verdict>fix</verdict>")).toBe("fix");
    expect(parseVerdict("처음엔 <verdict>fix</verdict> 였지만\n<verdict>pass</verdict>")).toBe("pass");
    expect(parseVerdict("문제없어요.")).toBe("pass");
  });
  it("화면에는 넘기기와 판정을 보이지 않는다. 쓰는 중에도", () => {
    expect(visible('맡길게요.\n<handoff to="build">비밀 지시</handoff>')).toBe("맡길게요.");
    expect(visible("제목이 빠졌어요.\n<verdict>fix</verdict>")).toBe("제목이 빠졌어요.");
    expect(visible('맡길게요.\n<handoff to="bui')).toBe("맡길게요.");
    expect(visible("맡길게요.\n<han")).toBe("맡길게요.");
    expect(visible("a < b 이고 <b>굵게</b>")).toBe("a < b 이고 <b>굵게</b>");
    expect(visible("어느 쪽으로 할까요?\n<next>A로 해 주세요</next>")).toBe("어느 쪽으로 할까요?");
    expect(visible("어느 쪽으로 할까요?\n<nex")).toBe("어느 쪽으로 할까요?");
  });

  it("다음 말 추천은 마지막 것을 한 줄로 읽고, 없으면 null이다", () => {
    expect(parseNext("답\n<next>먼저\n것</next>\n<next>  A로   해 주세요 </next>")).toBe("A로 해 주세요");
    expect(parseNext("답만 있다")).toBeNull();
    expect(parseNext("<next> </next>")).toBeNull();
    // <next>가 없으면 질문 아래의 추천 줄을 쓴다.
    expect(parseNext("제목: 어디에서 쓸까요?\n추천: 웹앱으로 만들기\n어떤 기기에서 쓸까요?")).toBe("웹앱으로 만들기");
    expect(parseNext("**추천:** 웹앱으로 만들기")).toBe("웹앱으로 만들기");
    expect(parseNext("추천: 웹앱\n<next>웹앱으로 해 주세요</next>")).toBe("웹앱으로 해 주세요");
    expect(parseNext("추천하는 것은 없습니다.")).toBeNull();
  });
});

describe("넘긴다고 말만 한 답", () => {
  it("실제로 있었던 답을 잡는다", () => {
    expect(promisedHandoff("만들기에게 `index.html` 파일 하나로 가계부를 만드는 일을 맡기겠습니다. 다 만들어지면 검토까지 거친 뒤 알려드리겠습니다.")).toBe(true);
    expect(promisedHandoff("만들기에게 `index.html` 가계부 만들기를 바로 맡기겠습니다.")).toBe(true);
    expect(promisedHandoff("설계 담당에게 구조를 먼저 정해 달라고 넘길게요.")).toBe(true);
  });
  it("모양이 있거나 넘긴다는 말이 없으면 잡지 않는다", () => {
    expect(promisedHandoff('만들기에게 맡기겠습니다.\n<handoff to="build">\n만들어라.\n</handoff>')).toBe(false);
    expect(promisedHandoff("점심은 김치찌개로 하세요.")).toBe(false);
    expect(promisedHandoff("만들기가 index.html을 만들었고 검토도 통과했습니다.")).toBe(false);
  });
});

describe("권한 규칙", () => {
  it("모든 역할과 1:1 방이 권한을 풀어 달라고 하지 않게 한다", () => {
    for (const text of [SOLO_INSTRUCTION(), ...(["lead", "design", "build", "review"] as const).map((role) => INSTRUCTIONS(role))]) expect(text).toContain(PERMISSION_RULE);
  });
  it("사용자와 직접 말하는 쪽만 막힌 까닭을 늘어놓지 않고 실행 카드로 구하게 한다", () => {
    for (const text of [SOLO_INSTRUCTION(), INSTRUCTIONS("lead")]) expect(text).toContain(BLOCKED_RULE);
    for (const role of ["design", "build", "review"] as const) expect(INSTRUCTIONS(role)).not.toContain(BLOCKED_RULE);
  });
  it("팀장은 넘길 때 자기 권한을 까닭으로 말하지 않는다", () => {
    expect(INSTRUCTIONS("lead")).toContain("맡기는 까닭으로 네 권한이나 네가 할 수 없다는 것을 말하지 않는다");
  });
  it("분명하고 되돌리기 쉬운 일은 크기와 관계없이 묻지 않고 1:1은 하고 팀장은 넘긴다", () => {
    expect(SOLO_INSTRUCTION()).toContain("분명하고 되돌리기 쉬운 일은 크기와 관계없이 진행할지 묻지 않고 바로 한다");
    expect(INSTRUCTIONS("lead")).toContain("되돌리기 쉬운 일은 크기와 관계없이 진행할지 묻지 않고 바로 넘긴다");
    expect(INSTRUCTIONS("lead")).toContain("[설계의 답]이 오면 진행할지 묻지 않고");
    expect(SOLO_INSTRUCTION()).toContain("진행할지 다시 묻지 않는다");
    expect(INSTRUCTIONS("lead")).toContain("진행할지 다시 묻거나 같은 내용을 합의안으로 다시 확인받지 않는다");
  });
  it("기술 선택은 묻지 않고, 자료를 먼저 본 뒤 남은 결과 질문 하나만 쉬운 말로 묻는다", () => {
    for (const text of [SOLO_INSTRUCTION(), INSTRUCTIONS("lead")]) {
      expect(text).toMatch(/기술 선택\(.+\)은 사용자에게 묻지 않고/);
      expect(text).toMatch(/앞의 대화에서 답을 찾는다/);
      expect(text).toMatch(/어떤 결과를 원하는지 쉬운 말로/);
    }
    expect(SOLO_INSTRUCTION()).toContain("쉬운 말로 하나만 묻는다");
    expect(INSTRUCTIONS("lead")).toContain("한 번에 질문 하나만");
  });
  it("합의안은 필요할 때만 내고, 기다리는 합의안은 건너뛰지 않는다", () => {
    const lead = INSTRUCTIONS("lead");
    expect(lead).toContain("일이 크다는 것만으로는 내지 않는다");
    expect(lead).not.toContain("목표가 분명해지면 합의안을 낸다");
    expect(lead).toContain("합의안을 냈으면 그 일은 네가 넘기지 않는다");
    expect(lead).toContain("채팅으로 진행하라고 해도 건너뛰지 말고");
    expect(lead).toContain("명백히 별개이고 분명하며 되돌리기 쉬운 일은 크기와 관계없이 설계를 거치지 않고 만들기에게 바로 넘긴다");
    expect(lead).not.toContain("별개인 분명한 작은 일");
  });
  it("넘길 때 사용자의 말을 원문으로 첫머리에 두고, 설계 뒤 만들기에 넘길 때도 유지한다", () => {
    const lead = INSTRUCTIONS("lead");
    expect(lead).toMatch(/지시의 첫머리에는 \[사용자가 한 말\].*최초 요청과 사용자의 답.*원문 그대로/);
    expect(lead).toMatch(/개인정보, 다른 대화, 도구용 태그, 비밀값\(.+\)은 옮기지 않는다/);
    expect(lead).toMatch(/\[설계의 답\]이 오면.*\[사용자가 한 말\]을 그대로 유지하고 설계를 빠짐없이 옮긴다/);
  });
  it("팀장은 읽기만 할 수 있다는 까닭으로 실행 카드를 내지 않고 만들기에게 먼저 넘긴다", () => {
    expect(INSTRUCTIONS("lead")).toContain("명령이 필요한 일도 만들기에게 먼저 넘긴다");
    expect(INSTRUCTIONS("lead")).toContain("실행 카드는 만들기가 실제로 권한에 막혔을 때만 낸다");
    expect(BLOCKED_RULE).toContain("실제로 권한에 막힌 명령만 실행 카드로 구한다");
  });
  it("확인 카드를 낸 답에는 다음 말 추천으로 승인을 권하지 않는다", () => {
    for (const text of [SOLO_INSTRUCTION(), INSTRUCTIONS("lead")]) expect(text).toContain("확인 카드를 낸 답이면 쓰지 않는다");
  });
  it("팀장 구체화는 제목/추천 틀을 드러내지 않고 자연스럽게 묻게 한다", () => {
    expect(INSTRUCTIONS("lead")).not.toContain("제목: 질문");
    expect(INSTRUCTIONS("lead")).not.toContain("추천: 네 추천");
    expect(INSTRUCTIONS("lead")).toContain('"제목:", "추천:" 같은 라벨이나 번호를 붙이지 않는다');
    expect(SOLO_INSTRUCTION()).toContain("<next>");
    expect(SOLO_INSTRUCTION()).toContain("next 같은 형식");
  });
  it("만들기와 검토는 막힌 것을 보고할 때 거부 문구의 원문을 옮기지 않는다", () => {
    for (const role of ["build", "review"] as const) expect(INSTRUCTIONS(role)).toContain(REPORT_RULE);
    for (const text of [SOLO_INSTRUCTION(), INSTRUCTIONS("lead"), INSTRUCTIONS("design")]) expect(text).not.toContain(REPORT_RULE);
    expect(PERMISSION_RULE).not.toContain("그대로 적는다");
  });
});

describe("Windows에서 파일을 쓰는 역할의 지침", () => {
  const AIS = ["claude", "codex", "gemini"] as const;
  it("셋 모두 요청받은 검증을 실제 명령과 결과물로 확인하고 방법을 사용자에게 묻지 않는다", () => {
    for (const ai of AIS) {
      expect(windowsWorkRule(ai)).toMatch(/실제 명령을 돌려 종료 결과를 보고, 생겨야 할 결과물을 열어 확인한다/);
      expect(windowsWorkRule(ai)).toContain("따로 계산한 값으로 대신하지 않는다");
      expect(windowsWorkRule(ai)).toContain("사용자에게 고르게 하지 않는다");
    }
  });
  it("실행 카드는 cmd.exe의 한 줄이고, 앞 단계가 성공할 때만 이어 간다", () => {
    for (const ai of AIS) {
      expect(windowsWorkRule(ai)).toContain("PowerShell 문법을 쓰지 않는다");
      expect(windowsWorkRule(ai)).toContain("실패를 무시하고 넘어가는 &, ||는 쓰지 않는다");
      expect(windowsWorkRule(ai)).toContain("승인은 그 카드의 명령에만 해당한다");
      expect(windowsWorkRule(ai)).toContain("고친 것 없이 같은 카드를 다시 내지 않는다");
    }
  });
  it("실행 카드 예시는 클로드와 제미나이에만 있다. 코덱스는 막히지 않고도 예시를 그대로 냈다", () => {
    for (const ai of ["claude", "gemini"] as const) {
      const cards = parseConfirms(windowsWorkRule(ai));
      expect(cards).toHaveLength(1);
      expect(cards[0].kind).toBe("run");
      expect(cards[0].detail).toBe("npm install && npm test");
      expect(cards[0].summary).toMatch(/설치하고.*시험을 돌릴까요/);
    }
    const codex = windowsWorkRule("codex");
    expect(parseConfirms(codex)).toHaveLength(0);
    expect(codex).not.toMatch(/<confirm|npm install && npm test|의 예:/);
    expect(codex).toContain("run 카드는 이 링크 예외이거나 직접 돌린 명령이 실제로 권한에 막혔고, 그 실행이 꼭 필요할 때만 한 번 낸다");
    expect(codex).toContain("직접 지우지 말고 delete 카드로 승인을 구한다");
    expect(codex).toContain("시험이나 빌드가 이 폴더에 새 결과 파일을 남긴다는 것만으로는 승인을 구하지 않는다");
  });
  it("제미나이만 명령 도구를 부르지 않고 전용 도구와 카드를 쓴다", () => {
    expect(windowsWorkRule("gemini")).toContain("명령 실행 도구를 부르지 않는다");
    expect(windowsWorkRule("gemini")).toContain("파일 찾기, 읽기, 쓰기는 전용 도구로 한다");
    for (const ai of ["claude", "codex"] as const) {
      expect(windowsWorkRule(ai)).toContain("위에서 승인을 구하라고 한 일이 아니면, 필요한 명령은 먼저 네 명령 도구로 직접 돌린다");
      expect(windowsWorkRule(ai)).toContain("시험 명령이라도 지우기, 공개, 전역 설치, 초기화가 섞여 있으면 승인 규칙이 먼저다");
      expect(windowsWorkRule(ai)).not.toContain("명령 실행 도구를 부르지 않는다");
    }
  });
  it("클로드는 단순한 명령을 하나씩 돌리고 거절을 우회하지 않는다", () => {
    expect(windowsWorkRule("claude")).toContain("한 번에 단순한 명령 하나만");
    expect(windowsWorkRule("claude")).toContain("다른 셸이나 스크립트로 돌아가지 않는다");
  });
  it("코덱스만 설치 전에 폴더 의존성을 확인해 처음부터 묶음으로 설치하고 원본과 기존 파일을 지킨다", () => {
    const codex = windowsWorkRule("codex");
    const check = codex.indexOf("설치하기 전에 package.json에 폴더를 가리키는 file: 의존성이 있는지 본다");
    expect(check).toBeGreaterThan(-1);
    expect(codex.indexOf("npm pack")).toBeGreaterThan(check);
    expect(codex).toContain("있으면 그 폴더의 package.json까지 읽는다");
    expect(codex).toContain("모두 이 폴더 안에 있고, 프로젝트와 그 패키지에 설치 스크립트, 빌드, 따로 내려받을 의존성이 없으면 처음부터");
    expect(codex).toMatch(/npm pack \S+ --ignore-scripts --offline --pack-destination node_modules\/\.cache\/\S+/);
    expect(codex).toMatch(/npm install --no-save --ignore-scripts --offline \.\/node_modules\/\.cache\/\S+\.tgz/);
    expect(codex).toContain("node_modules와 그 안의 .cache가 링크가 아닌지 보고, node_modules/.cache 아래에 아직 없는 이름으로 새 폴더를 만든다");
    expect(codex).toContain("패키지가 여럿이면 .tgz를 한 명령에 모두 적는다. 빠진 것은 다시 링크된다");
    expect(codex).toContain("새로 생긴 묶음 파일은 보고에 적는다");
    expect(codex).toContain("node_modules나 그 안의 .cache가 링크이면 이 폴더 밖에 쓸 수 있으므로 위 순서도 평소 설치도 하지 않고, 꼭 필요할 때만 run 카드로 구한다");
    expect(codex).toContain("원본 패키지, package.json, 잠금 파일을 고치지 않고 기존 파일을 지우지 않는다");
    expect(codex).toContain("원본을 고쳤으면 새 폴더에 다시 묶어 설치하고 설치한 사본에 변경이 반영됐는지 확인한 뒤 시험한다");
    expect(codex).toContain("링크 권한에 막히면 직접 반복하거나 권한을 넓히지 말고, 꼭 필요할 때만 run 카드로 구한다");
    expect(codex).toContain("본문에는 확인할 이유만 쓰고, 질문은 카드에만 쓴다");
    expect(codex.split("\n").at(-1)).toMatch(/MODULE_NOT_FOUND\)와 폴더를 잘못 적어 난 symlink EPERM은 카드를 낼 이유가 아니다.*조건에 맞으면 위 1~4를 직접 끝까지 돌린다.*\.tgz 파일만 적는다.*승인 규칙이 먼저인 일은 그대로/);
    for (const ai of ["claude", "gemini"] as const) expect(windowsWorkRule(ai)).not.toMatch(/npm pack|\.tgz|symlink|MODULE_NOT_FOUND|질문은 카드에만/);
  });
  it("코덱스의 install 입력은 묶음 파일뿐이고, 폴더를 잘못 설치해 막혀도 묶음으로 시험까지 끝낸다", () => {
    const codex = windowsWorkRule("codex");
    const installs = codex.match(/npm install --.*/g) ?? [];
    expect(installs).toHaveLength(1);
    expect(installs.join(" ").split(" ").slice(2).filter((word) => !word.startsWith("--"))).toEqual(["./node_modules/.cache/새폴더/생성된파일.tgz"]);
    expect(codex).toContain("install에는 2에서 만든 .tgz 파일만 적는다. ./패키지경로나 .\\패키지경로 같은 폴더는 안 된다");
    expect(codex).toContain("symlink EPERM이 나도 되풀이하거나 거기서 멈추지 않는다. 위 조건에 맞는지 다시 확인하고, 맞으면 1부터 .tgz로 설치해 시험까지 끝낸다");
    const steps = ["  1. ", "  2. npm pack ", "  3. npm install ", "  4. 원래 하려던 시험을 돌려"].map((step) => codex.indexOf(step));
    expect(steps[0]).toBeGreaterThan(-1);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(steps[3]).toBeLessThan(codex.indexOf("run 카드"));
  });
  it("전부 허용하는 옵션을 권하지 않고, 기본 지시문에는 들어 있지 않다", () => {
    for (const ai of AIS) {
      expect(windowsWorkRule(ai)).not.toMatch(/--dangerously|--yolo|bypassPermissions|danger-full-access|--force/);
      for (const text of [SOLO_INSTRUCTION(), ...(["lead", "design", "build", "review"] as const).map((role) => INSTRUCTIONS(role))]) expect(text).not.toContain(windowsWorkRule(ai));
    }
  });
});

describe("만들기가 바꾼 파일", () => {
  it("새로 생긴 것, 바뀐 것, 지워진 것을 나눈다. 바뀐 것이 없으면 없음이다", () => {
    expect(changeNote([["a", 1, 1], ["b", 1, 1]], [["a", 1, 2], ["c", 1, 1]])).toBe("[만들기가 바꾼 파일: 앱이 만들기 전후의 폴더를 비교한 것]\n새로 생김:\n- c\n바뀜:\n- a\n지워짐:\n- b");
    expect(changeNote([["a", 1, 1]], [["a", 1, 1]])).toBe("[만들기가 바꾼 파일: 앱이 만들기 전후의 폴더를 비교한 것]\n없음");
  });
  it("아주 많으면 앞의 100개만 적고 나머지는 수로 적는다", () => {
    const many = Array.from({ length: 103 }, (_, i): [string, number, number] => [`f${i}`, 1, 1]);
    const note = changeNote([], many);
    expect(note.split("\n").filter((l) => l.startsWith("- f")).length).toBe(100);
    expect(note.endsWith("- 그 밖에 3개")).toBe(true);
  });
});

it("브라우저를 켠 역할만 새로운 지시문과 판을 받는다", () => {
  for (const role of ["lead", "build", "review"] as const) {
    expect(INSTRUCTIONS(role, true)).toContain(BROWSER_RULE);
    expect(INSTRUCTIONS(role, false)).not.toContain(BROWSER_RULE);
    expect(stamp(INSTRUCTIONS(role, true))).not.toBe(stamp(INSTRUCTIONS(role, false)));
  }
  expect(SOLO_INSTRUCTION(true)).toContain(BROWSER_RULE);
  expect(SOLO_INSTRUCTION(false)).not.toContain(BROWSER_RULE);
  expect(stamp(SOLO_INSTRUCTION(true))).not.toBe(stamp(SOLO_INSTRUCTION(false)));
  expect(INSTRUCTIONS("design", true)).toBe(INSTRUCTIONS("design", false));
  expect(INSTRUCTIONS("review", true)).toContain("브라우저로 화면을 여는 것은 된다");
});

it("브라우저 명령을 표시하는 글에서 숨긴다", () => {
  expect(visible("확인합니다. <browser>look</browser> 완료했습니다.")).toBe("확인합니다.  완료했습니다.");
  expect(visible("확인합니다. <browser>type 1 비밀")).toBe("확인합니다.");
  expect(visible("확인합니다. <brow")).toBe("확인합니다.");
});
