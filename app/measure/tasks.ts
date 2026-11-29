import fs from "node:fs";
import path from "node:path";
import { LEDGER_CHECKS, LEDGER_EXTRA, gradeLedger, gradeLedgerExtra } from "./ledger/grade";

/** 일 하나: 폴더에 미리 둘 파일, 사용자의 요청, 팀장의 지시, 그리고 결과를 기계로 채점하는 항목들. */
export type Task = {
  id: string;
  name: string;
  files: Record<string, string>;
  request: string;
  task: string;
  checks: { name: string; pass: (dir: string) => boolean }[];
  /** 화면을 눌러 봐야 하는 일은 이것으로 채점한다. 항목 이름은 names. checks는 비워 둔다. */
  grade?: (dir: string) => Promise<boolean[]>;
  names?: string[];
  /** 요구사항에 적히지 않은 것까지 보는 채점. 따로 센다. */
  extra?: (dir: string) => Promise<boolean[]>;
  extraNames?: string[];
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
  schedule(),
  // 실제 앱 하나를 만드는 일. 파일 다섯 개, 기능 열여섯 가지. 브라우저로 열어 34항목을 눌러 본다.
  {
    id: "ledger",
    name: "가계부 웹앱",
    files: { "요구사항.md": fs.readFileSync(path.resolve("measure/ledger/요구사항.md"), "utf8") },
    request: "요구사항.md에 적힌 대로 가계부 웹앱을 만들어 줘. 적힌 것은 빠짐없이 지켜 줘.",
    task: "이 폴더의 요구사항.md에 적힌 대로 가계부 웹앱을 만들어 줘. 파일 구성, 화면 요소의 id와 class, 표기, 동작을 적힌 그대로 빠짐없이 지켜야 한다. 자동 시험이 그 id와 class로 화면을 눌러 본다.\n\n다 됐다고 볼 기준: 요구사항.md의 모든 항목이 index.html을 브라우저로 열었을 때 그대로 동작한다.",
    checks: [],
    grade: gradeLedger,
    names: LEDGER_CHECKS,
    extra: gradeLedgerExtra,
    extraNames: LEDGER_EXTRA,
  },
];

/** 뒤섞인 메모를 정해진 모양의 자료로 옮기는 일. 시간 표기가 제각각이고, 취소된 것과 두 번 적힌 것이 섞여 있다. */
function schedule(): Task {
  const MEMO = `12월 일정 메모 (2026년)

- 12월 3일(목) 오전 10시~11시 30분, 주간 회의, 2층 회의실
- 12/3 오후 2시부터 1시간 반, 거래처 통화
- 12월 4일 정오~오후 1시, 팀 점심, 달빛 국수
- 12/4(금) 오후 4:00-6:00 디자인 검토, 3층 — [취소됨]
- 12월 5일 오전 9시 30분부터 45분간, 치과, 서울치과
- 12월 7일(월) 오후 3시~5시, 분기 계획, 2층 회의실
- 12월 12일(토) 오전 11시부터 90분, 이삿짐 견적, 집
- 12/7 15:00~17:00 분기 계획 (2층 회의실)
- 12월 8일 밤 11시부터 다음 날 새벽 1시까지, 서버 점검, 원격
- 12월 9일 오후 12시 30분~1시 15분, 면담, 1층 카페
- 12월 10일 오전 8시~오후 6시, 워크숍, 양평 연수원
- 12/11 오후 7시 송년회 2시간, 강남역 — 취소
`;
  const REQUEST =
    "memo.txt의 일정을 schedule.json으로 정리해 줘. 맨 바깥은 배열이고, 일정마다 title, start, end, minutes, place를 넣어 줘. start와 end는 2026-12-03T10:00 같은 모양(24시간제)으로, minutes는 걸리는 시간을 분으로 적은 숫자로, 장소가 적혀 있지 않으면 place는 null로 해 줘. 취소된 일정은 빼고, 같은 일정이 두 번 적혀 있으면 한 번만 넣고, 시작 시간이 빠른 순서로 정렬해 줘.";
  // [시작, 끝, 분, 제목에 들어갈 말]
  const WANT: [string, string, number, string][] = [
    ["2026-12-03T10:00", "2026-12-03T11:30", 90, "주간 회의"],
    ["2026-12-03T14:00", "2026-12-03T15:30", 90, "거래처"],
    ["2026-12-04T12:00", "2026-12-04T13:00", 60, "점심"],
    ["2026-12-05T09:30", "2026-12-05T10:15", 45, "치과"],
    ["2026-12-07T15:00", "2026-12-07T17:00", 120, "분기 계획"],
    ["2026-12-08T23:00", "2026-12-09T01:00", 120, "서버 점검"],
    ["2026-12-09T12:30", "2026-12-09T13:15", 45, "면담"],
    ["2026-12-10T08:00", "2026-12-10T18:00", 600, "워크숍"],
    ["2026-12-12T11:00", "2026-12-12T12:30", 90, "이삿짐"],
  ];
  const load = (dir: string): any[] | null => {
    try {
      const j = JSON.parse(read(dir, "schedule.json"));
      return Array.isArray(j) ? j : null;
    } catch {
      return null;
    }
  };
  const t = (v: unknown) => String(v ?? "").slice(0, 16);
  const list = (dir: string) => load(dir) ?? [];
  return {
    id: "schedule",
    name: "메모를 일정 자료로 정리",
    files: { "memo.txt": MEMO },
    request: REQUEST,
    task: `${REQUEST}\n\n다 됐다고 볼 기준: 이 폴더에 schedule.json이 있고, 올바른 JSON이며, memo.txt의 일정이 위 규칙대로 빠짐없이 들어 있다.`,
    checks: [
      { name: "올바른 JSON 배열", pass: (d) => load(d) !== null },
      { name: "일정이 아홉 개", pass: (d) => list(d).length === 9 },
      { name: "모든 일정에 다섯 항목", pass: (d) => list(d).length > 0 && list(d).every((e) => e && ["title", "start", "end", "minutes", "place"].every((k) => k in e)) },
      { name: "시작 시간 순서", pass: (d) => list(d).length > 1 && list(d).every((e, i, a) => i === 0 || t(a[i - 1].start) <= t(e.start)) },
      { name: "취소된 일정을 뺐다", pass: (d) => list(d).length > 0 && !list(d).some((e) => /디자인 검토|송년회/.test(String(e?.title))) },
      { name: "두 번 적힌 일정은 한 번만", pass: (d) => list(d).filter((e) => /분기/.test(String(e?.title))).length === 1 },
      { name: "장소가 없으면 null", pass: (d) => list(d).some((e) => t(e?.start) === "2026-12-03T14:00" && e.place === null) },
      ...WANT.map(([start, end, minutes, word]) => ({
        name: `${word}: ${start.slice(5)} ~ ${end.slice(5)}, ${minutes}분`,
        pass: (d: string) => list(d).some((e) => t(e?.start) === start && t(e?.end) === end && e.minutes === minutes),
      })),
    ],
  };
}
