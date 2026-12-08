import { test, expect, inv, setText, createRoom, makeFast } from './fixtures.mjs';

// 구체화와 합의안: 흐린 요청은 팀장이 넘기지 않고 하나씩 추천을 붙여 묻고, 목표가 분명해지면 합의안 카드를 낸다.
// 실제 AI를 부른다(팀장 두세 번, 가벼운 모델과 낮은 추론 수준). 가벼운 모델이 확인을 건너뛰는지를 보는 시험이기도 하다.
// 카드를 누른 뒤의 흐름(설계, 만들기, 검토)은 talk.test.ts에서 본다.
// OFFICE_FULL=1이면 가벼운 모델로 내리지 않고 앱의 추천 설정(주력 모델, 팀장 높음)으로 돈다. 사용량이 더 나간다.

/** 말하고, 모든 AI가 끝날 때까지 기다린 뒤, AI의 말을 돌려준다. */
async function sayAndWait(p, room, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
  await p.waitForSelector('#live');
  await p.waitForFunction(`!document.querySelector('#live')`, 900000);
  expect(await p.count('#problem')).toBe(0);
  return (await inv(p, 'message_list', { roomId: room.id })).ok.filter((m) => m.author === 'ai');
}

const MULTI_Q = /^[ \t]*(?:>[ \t]*)*(?:\*{1,2})?(?:\d+[.)]|[-*+])\*{0,2}[ \t]+[^\r\n]*[?？]/m;
const LABEL = /^[ \t]*(?:>[ \t]*)*(?:(?:#{1,6}|[-*+]|\d+[.)])[ \t]+)?[*_]{0,3}(?:제목|추천)[ \t]*[*_]{0,3}[:：]/m;
const REQUEST = /주시면|(?:나요|가요|까요|습니까|인지요|주[ \t]*세요|주십시오|주시겠어요|부탁드립니다|바랍니다)[*_]*(?:[.!。！]|[ \t]*\r?$)/m;
const RECOMMENDATION = /추천|권(?:해|하|장)|좋(?:겠|을)/;
const CONFIRMATION = /(?:(?:우선|먼저|이대로|그대로|이렇게|그렇게|(?:로|부터)[ \t]).*(?:까요|될까요)|어떠(?:세요|신가요)|어떨까요|어떤가요|괜찮(?:으세요|으신가요|을까요|나요))[*_]*[ \t]*[?？]$/;
const QUESTION_WORD = /(?:어느|어떤|무슨)[ \t]|언제(?!든)|어디(?!서?든)|얼마(?!든)|몇[ \t]*(?:명|개|번|달|년)|무엇|누구|어떻게|뭘|뭐(?!든)/;

function expectClarification(body) {
  expect(body).not.toMatch(MULTI_Q);
  expect(body).not.toMatch(LABEL);
  const questions = body.match(/[^.!?。！？\r\n]*[?？]/g) ?? [];
  expect(questions.length).toBeLessThanOrEqual(2);
  if (questions.length === 0) expect(body).toMatch(REQUEST);
  if (questions.length === 2) {
    // shortcut: 추천과 확인을 표현으로 판별한다. 실제 답에서 오탐이 생기면 표본을 추가한다.
    const followUp = questions[1];
    expect(!QUESTION_WORD.test(followUp) && (RECOMMENDATION.test(followUp) || CONFIRMATION.test(followUp)), body).toBe(true);
  }
}
const plans = async (p, room) => (await inv(p, 'confirm_list', { roomId: room.id })).ok.filter((c) => c.kind === 'plan');

test('흐린 요청은 넘기지 않고 하나씩 묻고, 부딪치는 요구는 짚고, 목표가 분명해지면 합의안 카드를 낸다', async ({ tauriPage: p }) => {
  test.setTimeout(process.env.OFFICE_FULL ? 1800000 : 480000);
  await p.waitForSelector('#my-ais [data-ai="codex"][data-status="ok"]', 30000);
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 60000);
  await createRoom(p, '가계부', ['claude', 'codex']);
  const room = process.env.OFFICE_FULL ? (await inv(p, 'room_list')).ok.find((r) => r.topic === '가계부') : await makeFast(p, '가계부');
  console.log('설정:', JSON.stringify({ roles: room.roles, levels: room.levels, models: room.models ?? null }));
  const turn = async (text) => {
    const said = await sayAndWait(p, room, text);
    console.log(`\n[${text}]\n${said.at(-1).body}`);
    // 설계도 만들기도 아직 일하지 않았다.
    expect(said.every((m) => m.role === 'lead')).toBe(true);
    return said.at(-1).body;
  };

  let body = await turn('가계부 앱 만들어 줘.');
  expectClarification(body);
  expect(await p.count('#next-tab')).toBe(1);

  // 부딪치는 요구는 팀장이 짚는다. 되묻든 제약을 밝힌 합의안을 내든 팀장의 판단이다.
  body = await turn('기록은 이 컴퓨터에만 남기고, 휴대폰과 컴퓨터에서 같은 기록을 보게 해 주세요. 나머지는 모두 추천대로 해 주세요.');
  if (!(await plans(p, room)).length) {
    expectClarification(body);
    await turn('같은 와이파이에서 보는 쪽으로 할게요. 더 묻지 말고 합의안을 내 주세요.');
  }
  const cards = await plans(p, room);
  expect(cards.length).toBe(1);
  console.log('합의안:', cards[0].detail);
  expect(cards[0].detail).toMatch(/완료 기준/);
  expect(cards[0].detail).toMatch(/와이파이|같은 네트워크|켜져/);
  await expect(p.locator(`[data-card="${cards[0].id}"] [data-approve]`)).toHaveText('진행');
  // 앱이 읽는 모양은 화면에 남지 않는다.
  const shown = (await p.allTextContents('#log .theirs .bubble')).join('\n');
  expect(shown).not.toMatch(/<\/?(confirm|handoff|next)/);
});
