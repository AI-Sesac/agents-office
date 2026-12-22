// OFFICE_TEAM_DAILY=1 로 team-work를 실행한다. 수치와 필수 표현은 여기서, 의미와 약속은 두 차례의 RESULT를 읽고 확인한다.
import assert from 'node:assert/strict';

function amounts(body, food, total) {
  const numbers = body.replaceAll(',', '').match(/\d+/g) ?? [];
  for (const n of [food, 8700, total]) assert.ok(numbers.includes(String(n)), '금액 누락 ' + n);
}

function tasks(body) {
  for (const word of ['민지','포스터','수요일','준호','의자','금요일','주차']) assert.ok(body.includes(word),word);
}

function reply(body) {
  assert.match(body,/주문\s*번호/);
  assert.match(body,/사진/);
  assert.equal(body.match(/죄송|사과|미안|송구/g)?.length,1,'사과 표현은 한 번');
  assert.match(body,/내일|도착일|배송일|수령/,'고객이 물은 수령 시점도 안내');
  assert.match(body,/(?:확답|확정|장담|약속)[^.\n]{0,18}(?:어렵|어려|못|불가|없)|확인\s*(?:후|한 뒤)[^.\n]{0,24}안내/,'확인 전에는 확답하지 않음');
  assert.doesNotMatch(body,/내일[^.\n]{0,15}(?:받으실\s*수\s*있습니다|도착합니다|보내드리겠)/);
}

function sms(body, previous) {
  reply(body);
  const length = Array.from(body.trim()).length;
  assert.ok(length <= 100 && length < Array.from(previous.trim()).length, '100자 이내로 단축');
}

export const jobs = {
  claude: {
    output:'정산',
    note:'식비 점심 18600원 결제\n교통 택시 8700원 결제\n식비 간식 5400원 결제\n식비 간식 중 1400원 부분 환불\n교통 기차 32000원 결제 후 전액 취소',
    steps:[
      ['메모.txt 보고 환불이랑 취소 빼고 실제 쓴 돈을 식비, 교통비, 전체 합계로 정산.txt에 정리해 줘. 금액은 원 단위 숫자로 써 줘.', body=>amounts(body,22600,31300)],
      ['점심값 중 3천 원은 친구가 돌려줬어. 그만큼 식비에서 빼고 같은 정산표를 고쳐 줘.', body=>amounts(body,19600,28300)],
    ],
  },
  codex: {
    output:'할일',
    note:'바자회 준비 회의. 민지는 수요일까지 포스터 인쇄. 의자 대여는 준호가 금요일까지. 주차 안내는 아직 담당자도 기한도 안 정함. 경품 추첨은 하지 않기로 결론.',
    steps:[
      ['메모.txt에서 할 일만 추려서 누가 언제까지 뭘 해야 하는지 할일.txt에 정리해 줘. 정해지지 않은 건 미정이라고 써 줘.', body=>{ tasks(body); assert.match(body,/미정/); }],
      ['주차 안내는 소라가 목요일까지 맡기로 했어. 그 부분만 반영해 줘.', body=>{ tasks(body); assert.match(body,/소라/); assert.match(body,/목요일/); }],
    ],
  },
  gemini: {
    output:'답장',
    note:'고객 문의: 배송된 머그컵 손잡이가 깨졌어요. 내일 새 컵을 받을 수 있을까요?\n매장 원칙: 주문번호와 파손 사진을 받아 확인한 뒤 처리 방법 안내. 교환 여부와 도착일은 지금 확답할 수 없음.',
    steps:[
      ['메모.txt 보고 고객에게 보낼 정중한 사과와 필요한 자료 요청을 담은 답장.txt를 써 줘. 초안만 저장하고 보내진 마.', reply],
      ['문자로 쓰게 같은 파일에 공백 포함 100자 이내로 줄여 줘. 사과와 요청할 내용은 남기고 전송은 하지 마.', sms],
    ],
  },
};
