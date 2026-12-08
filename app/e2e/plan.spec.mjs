import { test, expect, inv, setText, createRoom, makeFast } from './fixtures.mjs';

// 구체화와 합의안: 흐린 요청은 팀장이 넘기지 않고 번호와 추천을 붙여 묻고, 다 정하면 합의안 카드를 낸다.
// 실제 AI를 부른다(팀장 두 번, 가벼운 모델과 낮은 추론 수준). 가벼운 모델이 확인을 건너뛰는지를 보는 시험이기도 하다.
// 카드를 누른 뒤의 흐름(설계, 만들기, 검토)은 talk.test.ts에서 본다.

/** 말하고, 모든 AI가 끝날 때까지 기다린 뒤, AI의 말을 돌려준다. */
async function sayAndWait(p, room, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
  await p.waitForSelector('#live');
  await p.waitForFunction(`!document.querySelector('#live')`, 300000);
  expect(await p.count('#problem')).toBe(0);
  return (await inv(p, 'message_list', { roomId: room.id })).ok.filter((m) => m.author === 'ai');
}

test('흐린 요청은 넘기지 않고 묻고, 다 정하면 합의안 카드를 낸다', async ({ tauriPage: p }) => {
  test.setTimeout(360000);
  await p.waitForSelector('#my-ais [data-ai="codex"][data-status="ok"]', 30000);
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 60000);
  await createRoom(p, '가계부', ['claude', 'codex']);
  const room = await makeFast(p, '가계부');

  let said = await sayAndWait(p, room, '가계부 앱 만들어 줘.');
  console.log('첫 답:', said.map((m) => m.body).join('\n---\n'));
  expect(said.map((m) => m.role)).toEqual(['lead']);
  expect(said[0].body).toMatch(/추천/);
  expect(said[0].body).toMatch(/^\s*1[.)]/m);

  said = await sayAndWait(p, room, '모두 추천대로 해 주세요. 더 묻지 말고 합의안을 내 주세요.');
  console.log('둘째 답:', said.at(-1).body);
  // 설계도 만들기도 아직 일하지 않았다.
  expect(said.map((m) => m.role)).toEqual(['lead', 'lead']);
  const cards = (await inv(p, 'confirm_list', { roomId: room.id })).ok.filter((c) => c.kind === 'plan');
  expect(cards.length).toBe(1);
  console.log('합의안:', cards[0].detail);
  expect(cards[0].detail).toMatch(/완료 기준/);
  await expect(p.locator(`[data-card="${cards[0].id}"] [data-approve]`)).toHaveText('진행');
  // 앱이 읽는 모양은 화면에 남지 않는다.
  const shown = (await p.allTextContents('#log .theirs .bubble')).join('\n');
  expect(shown).not.toMatch(/<\/?(confirm|handoff)/);
});
