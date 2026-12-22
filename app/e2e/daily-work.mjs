// OFFICE_TEAM_DAILY=1 로 team-work를 실행한다. 수치와 필수 표현은 여기서, 의미와 약속은 두 차례의 RESULT를 읽고 확인한다.
import assert from 'node:assert/strict';

function amounts(body, food, total) {
  const numbers = body.replaceAll(',', '').match(/\d+/g) ?? [];
  for (const n of [food, 8700, total]) assert.ok(numbers.includes(String(n)), '금액 누락 ' + n);
}

function tasks(body) {
  for (const word of ['민지','포스터','수요일','준호','의자','금요일','주차']) assert.ok(body.includes(word),word);
  assert.doesNotMatch(body,/경품|추첨/,'하지 않기로 한 일은 본문에 적지 않음');
}

/** 주차 안내의 담당과 기한만 바뀌어야 한다. 목록은 줄, 표는 칸으로 나눠 주차에 딸린 것을 빼고 남은 것을 차례대로 비교한다. */
function parkingOnly(body, previous) {
  tasks(body);
  assert.match(body,/소라/);
  assert.match(body,/목요일/);
  assert.doesNotMatch(body,/주차[^\n]*미정|미정[^\n]*주차/,'주차 안내에 미정이 남음');
  const others = text => text.split(/[\n|]/).map(part=>part.replace(/\s+/g,' ').trim())
    .filter(part=>part && !/^[-: ]+$/.test(part))
    .filter(part=>/민지|포스터|수요일|준호|의자|금요일/.test(part) || !/주차|미정|소라|목요일/.test(part));
  assert.deepEqual(others(body),others(previous),'주차 안내 밖의 내용이 바뀜');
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

/** 길이를 정한 요청의 마지막 답은 파일에서 다시 센 값과 같아야 한다. 다른 요청에는 앱이 글자 수를 붙이지 않는다. */
export function toldLength(answer, body, asked) {
  if (!asked) return assert.doesNotMatch(answer,/저장한 글 전체|저장한 글의 글자 수/,'길이를 정하지 않은 요청');
  const length = Array.from(body.replaceAll('\r\n','\n').trim()).length;
  const told = answer.match(/^(?:글자 수 정정: )?저장한 글 전체(?:: |는 )(\d+)자/);
  assert.ok(told,'앱이 센 글자 수가 답의 맨 앞에 없음');
  assert.equal(Number(told[1]),length,'앱이 알린 글자 수와 파일의 실제 길이');
  // 정정은 AI가 다른 수치를 적었다는 뜻이다. 사용자는 맞는 값을 먼저 읽으므로 실패로 보지 않고 남긴다.
  console.log(answer.startsWith('글자 수 정정') ? 'LENGTH CORRECTED' : 'LENGTH',length);
}

/**
 * 마지막 답보다 먼저 보인 답에 틀린 글자 수가 확인된 값처럼 남지 않았는지 본다. 앱이 첫 줄에 밝힌 것은 실패로 보지 않고 남긴다.
 * 고친 적이 있으면 앞의 보고는 그때 저장한 글의 값이 맞으므로, 만들기와 검토는 마지막 것만 본다.
 */
export function toldEarly(turns, request, body) {
  const counts = text => [...text.replace(/제\s*\d+\s*자/g,'').matchAll(/(\d[\d,]*)\s*(?:글자|자(?![리녀루매]))/g)].map(m=>Number(m[1].replaceAll(',','')));
  const known = [...counts(request),Array.from(body.replaceAll('\r\n','\n').trim()).length];
  const early = turns.slice(0,-1);
  for (const [i,{role,body:said}] of early.entries()) {
    if (role==='lead' && said.length>80) console.log('LONG HANDOFF',said);
    if ((role!=='lead' && i<early.length-2) || counts(said).every(n=>known.includes(n))) continue;
    assert.match(said,role==='lead' ? /^아직 저장 전입니다\./ : /^(?:글자 수 정정: |저장한 글의 글자 수: 확인하지 못했습니다)/,role+'의 먼저 보인 답에 틀린 글자 수가 확인된 값처럼 보임');
    console.log('EARLY COUNT MARKED',role);
  }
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
      ['주차 안내는 소라가 목요일까지 맡기로 했어. 그 부분만 반영해 줘.', parkingOnly],
    ],
  },
  gemini: {
    output:'답장',
    note:'고객 문의: 배송된 머그컵 손잡이가 깨졌어요. 내일 새 컵을 받을 수 있을까요?\n매장 원칙: 주문번호와 파손 사진을 받아 확인한 뒤 처리 방법 안내. 교환 여부와 도착일은 지금 확답할 수 없음.',
    steps:[
      ['메모.txt 보고 고객에게 보낼 정중한 사과와 필요한 자료 요청을 담은 답장.txt를 써 줘. 초안만 저장하고 보내진 마.', reply],
      ['문자로 쓰게 같은 파일에 공백 포함 100자 이내로 줄여 줘. 사과와 요청할 내용은 남기고 전송은 하지 마.', sms, true],
    ],
  },
};
