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

// 질문과 추천이 모두 물음표로 끝날 수 있고, 질문에 물음표가 없을 수도 있다.
const questions = (body) => (body.match(/[?？]/g) ?? []).length;
const MULTI_Q = /^\s*(?:\d+[.)]|[-*])\s.*[?？]\s*$/m;
const LABEL = /^[\s*>-]*(?:\*{0,2})?(?:제목|추천)\s*(?:\*{0,2})?[:：]/m;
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
  expect(questions(body)).toBeLessThanOrEqual(2);
  expect(body).not.toMatch(MULTI_Q);
  expect(body).not.toMatch(LABEL);
  expect(await p.count('#next-tab')).toBe(1);

  // 부딪치는 요구는 팀장이 짚는다. 되묻든 제약을 밝힌 합의안을 내든 팀장의 판단이다.
  body = await turn('기록은 이 컴퓨터에만 남기고, 휴대폰과 컴퓨터에서 같은 기록을 보게 해 주세요. 나머지는 모두 추천대로 해 주세요.');
  if (!(await plans(p, room)).length) {
    expect(questions(body)).toBeLessThanOrEqual(2);
    expect(body).not.toMatch(MULTI_Q);
    expect(body).not.toMatch(LABEL);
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
