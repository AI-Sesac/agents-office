import { BROWSER_RULE } from "./browser";
import { stamp } from "./talk";
import { describe, expect, it } from "vitest";
import { parseConfirms } from "./confirm";
import { CODEX_COMMAND_REMINDER, WINDOWS_CODEX_REMINDER, BLOCKED_RULE, INSTRUCTIONS, PERMISSION_RULE, PROMPTS, REPORT_RULE, SOLO_INSTRUCTION, changeNote, lengthNote, parseHandoff, parseNext, parseVerdict, promisedHandoff, visible, visibleLead, windowsWorkRule } from "./team";

describe("넘기기와 판정 읽기", () => {
  it("팀장의 넘기기를 읽는다", () => {
    const text = '코덱스에게 맡길게요.\n\n<handoff to="build">\nindex.html에 영업시간을 넣어라.\n기준: 평일 9~18시.\n</handoff>';
    expect(parseHandoff(text)).toEqual({ to: "build", task: "index.html에 영업시간을 넣어라.\n기준: 평일 9~18시." });
    expect(parseHandoff("<handoff to='design'>구조를 정해라</handoff>")).toEqual({ to: "design", task: "구조를 정해라" });
  });
  it("띄어 쓴 인계는 한 번만 읽고 입력 중인 글과 다음 말 추천에서도 숨긴다", () => {
    const say = "만들기에게 맡기겠습니다.";
    const block = '< handoff to="build">\n내부 지시\n<next>비공개</next>\n</handoff>';
    for (let i = 0; i <= block.length; i++) {
      const partial = say + "\n" + block.slice(0, i);
      expect(visible(partial, true)).toBe(say);
      expect(parseNext(partial)).toBeNull();
      if (i < block.length) expect(parseHandoff(partial)).toBeNull();
    }
    expect(promisedHandoff(say + block)).toBe(false);
    expect(parseHandoff(block)?.to).toBe("build");
    const design = "<\tHANDOFF to='design'>검토할 구조< /handoff >";
    expect(parseHandoff(design)).toEqual({ to: "design", task: "검토할 구조" });
    expect(visible(say + design + " 마쳤습니다.")).toBe(say + " 마쳤습니다.");
    expect(parseHandoff('< handoff to="review">지시</handoff>')).toBeNull();
    expect(visible("a < height")).toBe("a < height");
    expect(visible("a < h")).toBe("a < h");
    expect(visible("a < h", true)).toBe("a");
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

describe("<task>로 감싼 내부 지시", () => {
  const BARE = "<task>\n[사용자가 한 말]\n메모.txt 보고 정산.txt에 정리해 줘.\n볼 자료: 메모.txt\n만들 파일: 정산.txt\n</task>";
  it("답 전체가 그 모양이면 가리고 되묻되, 넘기기로 읽지 않는다", () => {
    for (const text of [BARE, `\n${BARE}\n`, BARE.replace("\n</task>", ""), "< Task >[사용자가 한 말] 정리해 줘</ task >", `${BARE}\n<next>진행해 줘</next>`]) {
      expect(visibleLead(text), text).toBe("");
      expect(promisedHandoff(text), text).toBe(true);
      expect(parseHandoff(text), text).toBeNull();
    }
    // 쓰는 중에도 새지 않는다.
    for (let i = 1; i <= BARE.length; i++) expect(visibleLead(BARE.slice(0, i), true)).toBe("");
  });
  it.each([
    "<task>\n<name>정산</name>\n</task>",
    "<task>정리하기</task>",
    `이렇게 쓰면 됩니다.\n${BARE}`,
    `${BARE}\n위와 같이 적었습니다.`,
    `\`\`\`xml\n${BARE}\n\`\`\``,
    BARE.replace(/^/gm, "> "),
    `${BARE}\n${BARE}`,
    "<tasks>\n[사용자가 한 말]\n정리\n</tasks>",
    '<task id="1">\n[사용자가 한 말]\n정리\n</task>',
    "[사용자가 한 말]\n정리해 줘",
  ])("보통의 XML, 코드, 인용은 그대로 둔다: %s", (text) => {
    expect(visibleLead(text)).toBe(text);
    expect(visibleLead(text, true)).toBe(text);
    expect(promisedHandoff(text)).toBe(false);
  });
  // 맥 실측에서 나온 답 그대로다. 여는 태그의 앞 글자가 다른 글자로 바뀌었다.
  const BROKEN = '<ھیandoff to="build">\n[사용자가 한 말]\n“메모.txt에서 할 일만 추려서 누가 언제까지 뭘 해야 하는지 할일.txt에 정리해 줘. 정해지지 않은 건 미정이라고 써 줘.”\n\n볼 자료: `메모.txt`\n\n`할일.txt`에 실행할 일만 정리해 주세요.\n</handoff>';
  // 윈도우 실측에서 나온 답 그대로다.
  const BROKEN_WINDOWS = '<едение to="build">\n[사용자가 한 말]\n“메모.txt 보고 환불이랑 취소 빼고 실제 쓴 돈을 식비, 교통비, 전체 합계로 정산.txt에 정리해 줘. 금액은 원 단위 숫자로 써 줘.”\n\n이 폴더의 `메모.txt`를 확인해 환불·취소 내역은 제외하고, 실제 지출을 식비와 교통비로 나누어 `정산.txt`에 원 단위 숫자로 정리해 주세요. 전체 합계도 포함하고, 메모에 없는 내용은 추가하지 마세요.\n</handoff>';
  const SAY = "만들기에게 맡기겠습니다.";
  it.each([
    ["여는 태그가 깨짐(맥)", BROKEN],
    ["여는 태그가 깨짐(윈도우)", BROKEN_WINDOWS],
    ["닫는 태그가 없음", BROKEN.replace("\n</handoff>", "")],
    ["닫는 태그도 깨짐", BROKEN.replace("</handoff>", "</ھیandoff>")],
    ["여는 태그가 없음", BROKEN.replace(/^.*\n/, "")],
    ["to 없이 닫는 태그만 맞음", BROKEN.replace(' to="build"', "")],
    ["설계로 가는 것", BROKEN.replace("build", "design")],
  ])("깨진 넘기기도 내부 지시만 가리고 되묻되, 고쳐서 넘기지 않는다: %s", (_name, text) => {
    for (const [answer, left] of [[text, ""], [`${SAY}\n${text}`, SAY], [`${SAY}\n\n${text}\n<next>진행해 줘</next>`, SAY], [`I'll hand this to Build.\n${text}`, "I'll hand this to Build."]]) {
      expect(visibleLead(answer)).toBe(left);
      expect(promisedHandoff(answer)).toBe(true);
      expect(parseHandoff(answer)).toBeNull();
    }
  });
  it.each([BROKEN, BROKEN_WINDOWS])("깨진 넘기기를 쓰는 중에도 지시가 새지 않는다", (broken) => {
    for (const say of ["", SAY]) {
      const text = say ? `${say}\n${broken}` : broken;
      for (let i = say.length; i <= text.length; i++) expect(visibleLead(text.slice(0, i), true)).toBe(say);
    }
  });
  it.each([
    `넘기기는 이렇게 씁니다.\n${BROKEN}`,
    `만들기에게 맡기면 이렇게 넘어갑니다.\n<task>\n[사용자가 한 말]\n정리\n</task>`,
    `${SAY}\n\`\`\`xml\n<task>\n[사용자가 한 말]\n정리\n</task>\n\`\`\``,
    `${SAY}\n> <task>\n> [사용자가 한 말]\n> 정리\n> </task>`,
    `<step to="build">정리</step>`,
    `${BROKEN}\n위는 예시입니다.`,
  ])("설명에 든 예시와 다른 XML은 그대로 둔다: %s", (text) => {
    expect(visibleLead(text)).toBe(text);
    expect(visibleLead(text, true)).toBe(text);
  });
  it("넘기지 않는 1:1과 다른 역할의 글은 가리지 않는다", () => {
    expect(visible(BARE)).toBe(BARE);
  });
  it("팀장에게 단순한 문서 작업도 handoff 태그로만 넘기게 한다", () => {
    expect(INSTRUCTIONS("lead")).toContain('단순한 문서 작업도 지시 전체를 반드시 <handoff to="build">로 열고 </handoff>로 닫는다');
    expect(PROMPTS.remind).toContain("다른 이름의 태그로 감싸거나 태그 없이 쓰면 읽지 못한다");
  });
});

describe("넘긴다고 말만 한 답", () => {
  it("맡긴다는 말 뒤에 따로 남은 인계 조각만 가린다", () => {
    const say = "만들기에게 메모 정리를 맡기겠습니다.";
    const fragment = "\n\n< h >";
    for (let i = 1; i <= fragment.length; i++) {
      expect(visible(say + fragment.slice(0, i), true)).toBe(say);
    }
    expect(visible(say + fragment)).toBe(say);
    expect(parseHandoff(say + fragment)).toBeNull();
    expect(visible("보기" + fragment)).toBe("보기" + fragment);
    expect(visible(say + "\na < h")).toBe(say + "\na < h");
  });
  it("실제로 있었던 답을 잡는다", () => {
    expect(promisedHandoff("만들기에게 `index.html` 파일 하나로 가계부를 만드는 일을 맡기겠습니다. 다 만들어지면 검토까지 거친 뒤 알려드리겠습니다.")).toBe(true);
    expect(promisedHandoff("만들기에게 `index.html` 가계부 만들기를 바로 맡기겠습니다.")).toBe(true);
    expect(promisedHandoff("설계 담당에게 구조를 먼저 정해 달라고 넘길게요.")).toBe(true);
  });
  it("모양이 있거나 넘긴다는 말이 없으면 잡지 않는다", () => {
    expect(promisedHandoff('만들기에게 맡기겠습니다.\n<handoff to="build">\n만들어라.\n</handoff>')).toBe(false);
    expect(promisedHandoff("점심은 김치찌개로 하세요.")).toBe(false);
    expect(promisedHandoff("만들기가 index.html을 만들었고 검토도 통과했습니다.")).toBe(false);
    expect(promisedHandoff('<handoff to="none"></handoff>')).toBe(false);
    expect(promisedHandoff("a < h")).toBe(false);
    expect(promisedHandoff("보기\n\n< h >")).toBe(false);
  });
  it("맡긴다는 말 없이 모양만 쓰다 깨져도 잡고, 깨진 조각은 보이지 않는다", () => {
    for (const broken of ["< h >", "<handoff", '<handoff to="build">\n메모를 정리한다.', '<handoff to="build"></handoff>']) {
      expect(promisedHandoff(broken), broken).toBe(true);
      expect(parseHandoff(broken)).toBeNull();
      expect(visible(broken), broken).toBe("");
    }
  });
});

describe("앱이 센 글자 수", () => {
  it("검토는 센 값으로 판정하고 팀장은 글자 수를 따로 적지 않는다", () => {
    expect(lengthNote(undefined, "review")).toBe("");
    expect(lengthNote(75, "review")).toContain("결과물 파일 전체: 75자(공백 포함, 양 끝 공백 제외)\n길이는 이 값으로 판정하고");
    expect(lengthNote(75, "review")).toContain("공백을 뺀 길이나 글의 일부를 말한 것이면 이 값만으로 어겼다고 판정하지 않는다");
    expect(lengthNote(75, "lead")).toContain("답에 글자 수를 따로 적거나 보고와 검토에 적힌 글자 수를 옮기지 않는다. 요청한 길이를 어겼으면 어겼다고 알린다");
    for (const to of ["review", "lead"] as const) expect(lengthNote(null, to)).toMatch(/^\[앱이 센 글자 수\]\n확인하지 못했다\.\n\D+$/);
    expect(lengthNote(null, "lead")).toContain("길이 조건을 지켰다고 말하지 않는다");
  });
  it("파일을 저장하지 않는 질문은 막지 않는다", () => {
    expect(PROMPTS.counting).toContain("저장하는 글이 없으면 평소처럼 답한다");
  });
  it("통과하고 막힌 것이 없을 때만 다시 읽지 않고 바로 알리게 한다", () => {
    const quick = "도구를 쓰지 않고 위 내용만으로 바로 답해 줘";
    expect(PROMPTS.built("썼습니다.", "pass", "고칠 것이 없습니다.")).toContain(quick);
    expect(PROMPTS.built("썼습니다.", "fix", "틀렸습니다.")).not.toContain(quick);
    expect(PROMPTS.built("썼습니다.", "pass", "좋습니다.", "Write: denied")).not.toContain(quick);
  });
});

describe("권한 규칙", () => {
  it("자료를 바탕으로 쓴 글에서 근거 없는 약속은 검토가 수정 대상으로 삼는다", () => {
    for (const text of [SOLO_INSTRUCTION(), INSTRUCTIONS("build")]) {
      expect(text).toContain("사용자 요청과 원자료에 근거가 있는 것만");
      expect(text).toContain("요청한 창작은 살린다");
    }
    expect(INSTRUCTIONS("lead")).toContain("원자료에 없는 사실이나 약속");
    expect(INSTRUCTIONS("design")).toContain("사실과 약속을 출처와 함께");
    expect(INSTRUCTIONS("review", true)).toContain("분위기를 내는 문장 안에 있어도 fix");
  });
  it("고객 답장은 사과 한 번에 짧게 쓰되 고객이 물은 것의 답과 중요한 조건은 남긴다", () => {
    for (const text of [SOLO_INSTRUCTION(), INSTRUCTIONS("build")]) {
      expect(text).toContain("사과가 필요하면 글 전체에서 한 번만 하고 끝인사에서 다시 사과하지 않는다. 사용자가 사과를 어떻게 하라고 분명히 말했으면 그 말을 따른다");
      expect(text).toMatch(/분량을 줄여도 고객이 물은 것에 대한 답과 확답할 수 없다는 것 같은 중요한 조건은 빼지 않는다/);
    }
    for (const role of ["lead", "design", "review"] as const) expect(INSTRUCTIONS(role)).not.toContain("사과가 필요하면 글 전체에서");
    expect(INSTRUCTIONS("review")).toContain("고객 답장은 끝인사까지 읽는다. 사용자가 분명히 요청하지 않았는데 사과를 두 번 이상 했으면 fix로 판정하고 한 번만 남기라고 한다");
  });
  it("실제 쓴 금액은 돌려받은 만큼만 빼고, 수치를 지적하기 전에 다시 계산하게 한다", () => {
    for (const text of [SOLO_INSTRUCTION(), INSTRUCTIONS("build"), INSTRUCTIONS("review")]) {
      expect(text).toContain("전액 취소된 결제는 넣지 않고, 일부만 환불받았으면 돌려받은 만큼만 뺀다. 사용자가 다른 기준을 말했으면 그것을 따른다");
      expect(text).toContain("수치가 틀렸다고 하기 전에 원자료와 요청의 기준으로 다시 계산한다");
    }
    for (const role of ["lead", "design"] as const) expect(INSTRUCTIONS(role)).not.toContain("일부만 환불받았으면");
  });
  it("문서에는 제외한 것과 작업 설명을 넣지 않고, 지정한 부분만 가능하면 한 번에 고친다", () => {
    for (const text of [SOLO_INSTRUCTION(), INSTRUCTIONS("build")]) {
      expect(text).toContain("제외한 것과 그 까닭, 작업 설명은 사용자가 적어 달라고 한 것이 아니면 문서에 넣지 않고");
      expect(text).toContain("사용자가 지정한 부분과 그에 따라 달라지는 합계 같은 값만 바꾸고, 사용자가 덧붙이거나 고친 것을 포함해 나머지는 그대로 둔다");
      expect(text).toContain("그 값들이 든 부분을 묶어 한 번에 고친다");
    }
  });
  it("검토는 수정한 부분 밖의 내용을 새로 넣었다고 추측하지 않되 실제 오류는 지적한다", () => {
    const review = INSTRUCTIONS("review");
    expect(review).toContain("그 안의 어느 줄이 바뀌었는지는 알려 주지 않는다");
    expect(review).toContain("이번에 더했다는 근거가 없으면 새로 넣었다고 추측해 빼거나 고치라고 하지 않는다");
    expect(review).toContain("이번 수정으로 맞지 않게 된 값과, 사용자의 요청이나 원자료와 모순되는 내용은 전부터 있던 것이라도 지적한다");
    expect(review).toContain("요청에 없는 파일이 여기 있으면 더한 것이다");
  });
  it("팀장은 간단한 자료 정리를 미리 읽거나 계산하지 않고 한 번에 넘기고, 검토는 그대로 붙는다", () => {
    const lead = INSTRUCTIONS("lead");
    expect(lead).toMatch(/요청과 볼 자료의 이름이 분명한 간단한 자료 정리와 방금 만든 문서의 수정은 도구를 쓰지 않고 바로 만들기에게 한 번에 넘긴다\. 폴더 목록과 규칙 파일을 찾거나 자료를 미리 읽거나 계산하지 않는다\. 검토는 그대로 붙는다/);
    expect(lead).toContain("단순한 일이면 \"만들기에게 맡기겠습니다.\" 같은 짧은 한마디만 쓰고, 그 밖의 일은 한두 문장으로 쓴다. 글의 초안, 예상 결과, 네가 세거나 계산한 수치는 미리 적지 않는다");
    expect(lead).toContain("글자 수를 정하거나 물은 요청도 네가 직접 쓰거나 세어 답하지 않고 만들기에게 넘긴다");
    expect(lead).toContain("그다음 줄부터 답의 맨 끝까지 아래 모양을 그대로 쓴다");
    expect(lead).not.toContain("사용자에게 하는 말 없이");
    expect(lead).not.toContain("이것을 짧게 쓴다");
    expect(lead).toContain("간단한 일은 지시 내용만 간단히 쓰고, 단순한 문서 작업이면 [사용자가 한 말], 볼 자료, 만들 파일과 원문에 없는 꼭 필요한 조건만 적고 같은 내용을 목표나 기준으로 되풀이하지 않는다");
    expect(lead).toContain("태그 이름을 바꾸거나 줄이거나 to를 빼거나, 태그 없이 지시만 쓰면 앱이 읽지 못해 아무에게도 넘어가지 않는다");
    expect(lead).toContain('<handoff to="build">\n지시를 여기에 쓴다.\n</handoff>');
    expect(lead).toContain("검토: 만든 것을 확인한다. 만들기가 끝나면 자동으로 검토가 붙으므로");
    expect(lead).toMatch(/지시의 첫머리에는 \[사용자가 한 말\]/);
  });
  it("검토 요청은 원자료와 결과물을 함께 직접 읽어 대조하고, 읽지 않은 근거를 확인한 뒤 판정하게 한다", () => {
    const prompt = PROMPTS.review("메모.txt로 답장.txt를 써 주세요.", "메모.txt를 보고 답장.txt를 쓴다.", "썼습니다.");
    expect(prompt).toContain("이 폴더의 파일을 직접 읽고 검토해 줘.");
    expect(prompt.trimEnd().split("\n").pop()).toBe("이 폴더의 파일을 직접 읽고 검토해 줘. 원자료가 있으면 결과물과 함께 직접 읽어 대조하되 사용자가 요청에서 새로 알려 준 사실도 근거로 인정하고, 아직 읽지 않은 근거는 먼저 읽어 확인한 뒤 판정해 줘. 단순한 문서 작업이고 적을 문제나 확인할 것이 없으면 다른 말 없이 판정 줄만 써 줘. 답의 맨 끝 줄에는 <verdict>pass</verdict> 또는 <verdict>fix</verdict>를 반드시 따로 적어 줘.");
  });
  it("사용자가 새로 알려 준 사실을 근거로 인정하고, 고치라고 하지 않은 원자료는 고치지도 고치라고 하지도 않는다", () => {
    for (const role of ["lead", "build", "review"] as const) {
      expect(INSTRUCTIONS(role)).toContain("이어진 요청에서 새로 알려 준 사실은 원자료에 없어도 원자료와 같은 근거다");
      expect(INSTRUCTIONS(role)).toContain("원자료는 사용자가 원자료를 고치라고 분명히 말했을 때만 고친다");
    }
    expect(INSTRUCTIONS("lead")).toContain("결과물만 만들거나 고치는 일이면 원자료를 고치라고 지시하지 않는다");
    expect(INSTRUCTIONS("build")).toContain("사용자가 원자료 수정을 요청하지 않았으면 [검토의 지적]이 원자료를 고치라고 해도 고치지 말고 까닭을 적는다");
    expect(INSTRUCTIONS("build")).toContain("요청 없이 바꾼 원자료를 되돌릴 때는 네가 바꾼 부분만 되돌리고 사용자가 바꾼 것은 그대로 둔다");
    const review = INSTRUCTIONS("review");
    expect(review).toContain("원자료에 없다는 까닭만으로 fix로 판정하지 않고, 원자료에 적어 넣으라고 하지 않는다");
    expect(review).toContain("결과물이 사용자의 요청이나 원자료와 모순되거나, 요청 없이 원자료나 다른 파일이 바뀌었으면 그대로 지적한다");
    expect(review).toContain("새로 쓴 글 자체나 담당자의 추측은 근거가 아니다");
    expect(PROMPTS.fix("합계가 틀렸다.")).toContain("사용자가 고치라고 하지 않은 원자료는 고치지 않는다");
  });
  it("만들기와 검토는 전용 파일 도구를 먼저 쓰고 불필요한 명령을 줄이되 실제 검증은 남긴다", () => {
    for (const role of ["build", "review"] as const) {
      expect(INSTRUCTIONS(role)).toContain("글을 읽고 쓸 때는 전용 파일 도구를 먼저 쓴다");
      expect(INSTRUCTIONS(role)).toContain("폴더 목록을 조회하지 않고 바로 읽는다");
      expect(INSTRUCTIONS(role)).toContain("단순한 문서 작업에서는 필요한 자료만 읽고 규칙 파일(CLAUDE.md, AGENTS.md 같은 것)을 찾거나 열지 않는다");
    }
    const build = INSTRUCTIONS("build");
    expect(build).toContain("셸 명령으로 글을 저장하지 않는다");
    expect(build).toContain("필요한 자료를 한 번에 읽고 결과물을 저장한 뒤 한 번만 대조한다");
    expect(build).toContain("실제로 돌려야 확인되는 것은 돌린다");
    expect(build).toContain("시험을 먼저 쓰고 실패를 본 뒤 만든다");
    const review = INSTRUCTIONS("review");
    expect(review).toContain("보고를 믿지 말고 이 폴더의 파일을 직접 읽어 확인한다");
    expect(review).not.toContain("실제로 돌려야 확인되는 것은 돌린다");
    expect(review).not.toContain("읽는 방법은 네가 가진 것 가운데");
  });
  it("단순한 문서 작업은 보고, 검토 통과, 최종 알림을 짧게 하고 판정 태그는 남긴다", () => {
    expect(INSTRUCTIONS("build")).toContain("단순한 문서 작업이면 파일 이름, 한 일, 확인한 것만 한두 줄로 쓰고 결과물의 내용을 옮기지 않는다. 다만 정산의 합계 같은 핵심 수치, 사용자가 답으로 알려 달라고 한 값, 하지 못한 것, 승인을 구한 것은 빼지 않는다. 이 일과 무관한 시험, 빌드, 규칙 파일은 언급하지 않는다");
    expect(INSTRUCTIONS("build")).toContain("하지 않은 것을 했다고 쓰지 않는다");
    expect(INSTRUCTIONS("review")).toContain("단순한 문서 작업에서 원자료와 결과물을 직접 읽어 대조했고 전달받은 규칙에 어긋난 것이 없으며, 지적할 것, 확인하지 못한 것, 사용자에게 확인할 것이 하나도 없으면 판정 줄만 쓴다. 맞게 된 것을 설명하거나 \"적힌 기준 없음\"을 적지 않는다.\n- 그 밖에는 두 칸으로 나눠 쓴다.");
    expect(INSTRUCTIONS("review")).toContain("도구로 한 번에 읽을 수 있으면 함께 읽는다");
    expect(INSTRUCTIONS("lead")).toContain("검토에서 남은 문제가 있으면 숨기지 말고 알린다");
    expect(INSTRUCTIONS("lead")).toContain("막힌 것과 확인할 것이 없으면 파일을 다시 읽지 않고 받은 보고로 바로 알린다. 사용자가 물은 값이 보고에 없을 때만 그 파일을 읽는다");
    expect(INSTRUCTIONS("lead")).toContain("정산의 합계 같은 핵심 수치는 남긴다. 이 일과 무관한 시험, 빌드, 규칙 파일은 하지 않았다는 말도 하지 않는다. 승인이 필요한 것과 실제로 하지 못한 것은 그대로 알린다");
    expect(INSTRUCTIONS("review")).not.toContain("두 칸을 한 줄씩만 쓴다");
    expect(INSTRUCTIONS("review")).toContain("<verdict>pass</verdict>");
    expect(INSTRUCTIONS("review")).toContain("<verdict>fix</verdict>");
    for (const text of [SOLO_INSTRUCTION(), INSTRUCTIONS("lead")]) expect(text).toContain("단순한 문서 작업은 한두 문장으로 알");
  });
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
  it("넘기기는 도구 호출이 아니라 최종 답 끝의 handoff 블록이고, 되묻기에서는 도구를 쓰지 않고 끝낸다", () => {
    const lead = INSTRUCTIONS("lead");
    expect(lead).toContain("넘기기는 도구 호출이 아니다. 앱이 네 최종 답의 끝에 있는 handoff 블록을 읽어 넘긴다");
    expect(lead).toContain("위임이나 handoff 도구를 찾지 말고, 다른 담당의 결과를 기다리지 말고, 블록을 쓴 뒤 답을 끝낸다");
    expect(lead).toContain('<handoff to="build">\n지시를 여기에 쓴다.\n</handoff>');
    const remind = PROMPTS.remind;
    expect(remind.startsWith("[앱의 알림]\n넘기기는 도구 호출이 아니다. 앱이 네 최종 답의 끝에 있는 handoff 블록을 읽는다.")).toBe(true);
    expect(remind).toContain("위임 도구를 찾거나 파일을 다시 조회하지 말고, 도구를 쓰지 않고 이 답만 쓴 뒤 끝낸다");
    expect(remind).toContain("다른 담당의 결과를 기다리지 않는다");
    expect(remind).toContain('<handoff to="build"> 또는 <handoff to="design"> 모양만 지시와 함께 써라');
    expect(remind).toContain('<handoff to="none"></handoff>만 써라');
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
    expect(codex).toContain("방 안 설치나 시험에 명령이 꼭 필요하면 run 카드로 한 번");
    expect(codex).not.toMatch(/<confirm|npm install && npm test|의 예:/);
    expect(codex).toContain("직접 지우지 말고 delete 카드로 승인을 구한다");
  });
  it("클로드만 직접 명령을 시도하고 코덱스와 제미나이는 별도 도구를 쓴다", () => {
    expect(windowsWorkRule("gemini")).toContain("명령 실행 도구를 부르지 않는다");
    expect(windowsWorkRule("gemini")).toContain("파일 찾기, 읽기, 쓰기는 전용 도구로 한다");
    expect(windowsWorkRule("claude")).toContain("위에서 승인을 구하라고 한 일이 아니면, 필요한 명령은 먼저 네 명령 도구로 직접 돌린다");
    expect(windowsWorkRule("codex")).not.toContain("필요한 명령은 먼저 네 명령 도구로 직접 돌린다");
    expect(windowsWorkRule("codex")).toContain("office_read");
    for (const ai of ["claude", "codex"] as const) {
      expect(windowsWorkRule(ai)).toContain("시험 명령이라도 지우기, 공개, 전역 설치, 초기화가 섞여 있으면 승인 규칙이 먼저다");
      expect(windowsWorkRule(ai)).not.toContain("명령 실행 도구를 부르지 않는다");
    }
  });
  it("클로드는 단순한 명령을 하나씩 돌리고 거절을 우회하지 않는다", () => {
    expect(windowsWorkRule("claude")).toContain("한 번에 단순한 명령 하나만");
    expect(windowsWorkRule("claude")).toContain("다른 셸이나 스크립트로 돌아가지 않는다");
  });
  it("코덱스는 실행을 반복하지 않고 저장된 결과를 확인한다", () => {
    for (const reminder of [CODEX_COMMAND_REMINDER, WINDOWS_CODEX_REMINDER]) {
      expect(reminder).toContain("같은 명령을 다시 요청하지 않는다");
      expect(reminder).toContain("office_read로 해당 파일을 읽어 실제 값을 알려 준다");
    }
  });
  it("코덱스는 파일 수정에 별도 도구를 쓰고 거절을 우회하지 않는다", () => {
    const rule = windowsWorkRule("codex");
    expect(rule).toContain("먼저 apply_patch로 요청");
    expect(rule).toContain("거절된 수정을 명령 실행으로 대신하지 않는다");
    expect(rule).not.toContain("npm pack");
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
