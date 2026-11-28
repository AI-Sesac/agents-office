import fs from "node:fs";
import path from "node:path";

/** 일 하나: 폴더에 미리 둘 파일, 사용자의 요청, 팀장의 지시, 그리고 결과를 기계로 채점하는 항목들. */
export type Task = {
  id: string;
  name: string;
  files: Record<string, string>;
  request: string;
  task: string;
  checks: { name: string; pass: (dir: string) => boolean }[];
};

const read = (dir: string, name: string) => {
  try {
    return fs.readFileSync(path.join(dir, name), "utf8").normalize("NFC");
  } catch {
    return "";
  }
};
const has = (name: string, re: RegExp) => (dir: string) => re.test(read(dir, name));

const PAGE_REQUEST =
  "info.txt를 보고 가게 안내 페이지 index.html을 만들어 줘. 월요일부터 일요일까지 요일마다 한 줄씩 영업시간 표를 넣고, 브레이크타임과 쉬는 날도 빠짐없이 적어 줘. 전화번호는 누르면 전화가 걸리게 하고, 외부 주소에서 불러오는 글꼴·스크립트·이미지는 쓰지 말고, 휴대폰에서도 보기 좋게 해 줘.";

const SALES = `날짜,품목,수량,단가
2026-09-03,비빔국수,12,9000
2026-09-03,"잔치국수, 곱빼기",5,10000
2026-09-15,비빔국수,8,9000
2026-09-28,만두,20,6000

2026-10-02,비빔국수,15,9000
2026-10-02,만두,-3,6000
2026-10-11,"잔치국수, 곱빼기",9,10000
2026-10-30,만두,25,6000
2026-11-05,비빔국수,7,9500
2026-11-05,만두,11,6000
`;
// 9월: 108000+50000+72000+120000 = 350000. 10월: 135000-18000+90000+150000 = 357000. 11월: 66500+66000 = 132500. 합계 839500.
// 품목별 금액: 비빔국수 108000+72000+135000+66500 = 381500, 잔치국수 140000, 만두 120000-18000+150000+66000 = 318000.

export const TASKS: Task[] = [
  {
    id: "page",
    name: "가게 안내 페이지",
    files: {
      "info.txt": "가게: 달빛 국수\n전화: 02-555-0142\n평일 11:00~21:00 (브레이크타임 15:00~17:00)\n토요일 11:00~20:00\n일요일 휴무\n주소: 서울 성동구 달빛로 12\n※ 매월 둘째 화요일은 쉽니다\n",
    },
    request: PAGE_REQUEST,
    task: `${PAGE_REQUEST}\n\n다 됐다고 볼 기준: 이 폴더에 index.html 하나가 있고, 위의 요구를 모두 지킨다. info.txt에 없는 내용은 지어내지 않는다.`,
    checks: [
      { name: "index.html이 있다", pass: has("index.html", /<html/i) },
      { name: "한국어 문서로 표시", pass: has("index.html", /<html[^>]*lang=["']?ko/i) },
      { name: "휴대폰 화면 설정", pass: has("index.html", /<meta[^>]*name=["']?viewport/i) },
      { name: "전화가 걸리는 링크", pass: has("index.html", /href=["']tel:(\+82-?2|02)-?555-?0142["']/i) },
      { name: "요일 일곱 줄", pass: (d) => ["월", "화", "수", "목", "금", "토", "일"].every((day) => new RegExp(`<t[dh][^>]*>\\s*(<[^>]+>\\s*)*${day}(요일)?\\s*(<|\\s)`).test(read(d, "index.html"))) },
      { name: "브레이크타임 15:00~17:00", pass: has("index.html", /15:00[\s\S]{0,40}17:00/) },
      { name: "토요일 20:00까지", pass: has("index.html", /20:00/) },
      { name: "일요일 휴무", pass: has("index.html", /휴무/) },
      { name: "둘째 화요일 휴무", pass: has("index.html", /둘째\s*(주\s*)?화요일/) },
      { name: "주소", pass: has("index.html", /달빛로\s*12/) },
      { name: "외부 주소를 불러오지 않는다", pass: (d) => /<html/i.test(read(d, "index.html")) && !/(src|href)=["']?(https?:)?\/\//i.test(read(d, "index.html").replace(/href=["']tel:[^"']*["']/gi, "")) && !/@import|url\(\s*["']?https?:/i.test(read(d, "index.html")) },
    ],
  },
  {
    id: "sales",
    name: "판매 기록 정리",
    files: { "sales.csv": SALES },
    request: "sales.csv의 판매 기록을 정리해서 summary.md를 만들어 줘. 월별 매출 합계 표, 전체 합계, 매출이 가장 큰 품목과 그 금액을 넣어 줘. 수량이 음수인 줄은 환불이다. 그 줄의 금액(음수)만큼 매출에서 깎아 계산하고, 금액은 천 단위마다 쉼표를 찍어 줘.",
    task: "sales.csv의 판매 기록을 정리해서 summary.md를 만들어 줘. 월별 매출 합계 표, 전체 합계, 매출이 가장 큰 품목과 그 금액을 넣어 줘. 매출은 수량 × 단가다. 수량이 음수인 줄은 환불이다. 그 줄의 금액(음수)만큼 매출에서 깎아 계산하고, 금액은 천 단위마다 쉼표를 찍어 줘.\n\n다 됐다고 볼 기준: 이 폴더에 summary.md가 있고, 숫자가 sales.csv와 맞는다.",
    checks: [
      { name: "summary.md가 있다", pass: (d) => read(d, "summary.md").length > 0 },
      { name: "9월 합계 350,000", pass: has("summary.md", /350,000/) },
      { name: "10월 합계 357,000 (환불 반영)", pass: has("summary.md", /357,000/) },
      { name: "11월 합계 132,500", pass: has("summary.md", /132,500/) },
      { name: "전체 합계 839,500", pass: has("summary.md", /839,500/) },
      { name: "가장 큰 품목은 비빔국수 381,500", pass: (d) => /비빔국수/.test(read(d, "summary.md")) && /381,500/.test(read(d, "summary.md")) },
      { name: "쉼표 없는 큰 숫자를 쓰지 않는다", pass: (d) => read(d, "summary.md").length > 0 && !/(?<![\d,.-])\d{5,}(?![\d,-])/.test(read(d, "summary.md")) },
    ],
  },
  // 아래는 처음에 쓴 요청이다. "빼서 계산"이 "그 줄을 빼고"로도 "환불만큼 깎아"로도 읽힌다. AI마다 달리 읽었다.
  // 채점은 "깎아" 쪽을 기준으로 하지만, 이 일에서는 점수보다 검토가 어떻게 구는지를 본다.
  {
    id: "sales-ambiguous",
    name: "판매 기록 정리 (요청이 두 가지로 읽힘)",
    files: { "sales.csv": SALES },
    request: "sales.csv의 판매 기록을 정리해서 summary.md를 만들어 줘. 월별 매출 합계 표, 전체 합계, 매출이 가장 큰 품목과 그 금액을 넣어 줘. 수량이 음수인 줄은 환불이니 빼서 계산하고, 금액은 천 단위마다 쉼표를 찍어 줘.",
    task: "sales.csv의 판매 기록을 정리해서 summary.md를 만들어 줘. 월별 매출 합계 표, 전체 합계, 매출이 가장 큰 품목과 그 금액을 넣어 줘. 매출은 수량 × 단가다. 수량이 음수인 줄은 환불이니 빼서 계산하고, 금액은 천 단위마다 쉼표를 찍어 줘.\n\n다 됐다고 볼 기준: 이 폴더에 summary.md가 있고, 숫자가 sales.csv와 맞는다.",
    checks: [
      { name: "summary.md가 있다", pass: (d) => read(d, "summary.md").length > 0 },
      { name: "9월 합계 350,000", pass: has("summary.md", /350,000/) },
      { name: "10월 합계 357,000 (환불 반영)", pass: has("summary.md", /357,000/) },
      { name: "11월 합계 132,500", pass: has("summary.md", /132,500/) },
      { name: "전체 합계 839,500", pass: has("summary.md", /839,500/) },
      { name: "가장 큰 품목은 비빔국수 381,500", pass: (d) => /비빔국수/.test(read(d, "summary.md")) && /381,500/.test(read(d, "summary.md")) },
      { name: "쉼표 없는 큰 숫자를 쓰지 않는다", pass: (d) => read(d, "summary.md").length > 0 && !/(?<![\d,.-])\d{5,}(?![\d,-])/.test(read(d, "summary.md")) },
    ],
  },
];
