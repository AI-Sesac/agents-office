import { test, expect, inv, setText, aiReady, createRoom, openRoom } from './fixtures.mjs';

// 쌓인 말과 먼저 보내기. 몇 초 걸려 답하는 가짜 claude(e2e/fake-slow)로 띄운다(e2e/all.sh). AI를 부르지 않는다.
const RUN = Date.now() % 100000;
const SOLO = `쌓기 방 ${RUN}`;
const TEAM = `바로 방 ${RUN}`;
const said = async (p, topic) => {
  const room = (await inv(p, 'room_list')).ok.find((r) => r.topic === topic);
  return (await inv(p, 'message_list', { roomId: room.id })).ok.map((m) => (m.author === 'user' ? `나: ${m.body}` : `${m.role ?? 'ai'}: ${m.body}`));
};
async function send(p, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
}

test('일하는 동안 보낸 말은 입력칸 위에 쌓이고, 앞의 일이 끝나면 차례로 보내진다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  await p.click('#new-room');
  await aiReady(p);
  await p.click('#new-mode-solo');
  await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="claude"]').click(), true)`);
  await setText(p, '#new-topic', SOLO);
  await p.click('#new-create');
  await expect(p.locator('#topic')).toHaveText(SOLO);

  await send(p, '하나');
  await p.waitForSelector('#live');
  // 일하는 중: 글이 없으면 멈추기만, 글을 쓰면 멈추기와 보내기가 함께 있다.
  expect(await p.count('#send')).toBe(0);
  await setText(p, '#msg', '둘');
  await p.waitForSelector('#send');
  expect(await p.count('#stop')).toBe(1);
  await p.click('#send');
  await send(p, '셋');
  await p.waitForFunction(`document.querySelectorAll('#queue [data-queued]').length === 2`, 5000);
  expect(await p.allTextContents('#queue .text')).toEqual(['둘', '셋']);
  // 쌓인 말은 보내기 전까지 대화에 남지 않는다.
  expect(await said(p, SOLO)).toEqual(['나: 하나']);
  await p.evaluate(`([...document.querySelectorAll('#queue li')].find((li) => li.querySelector('.text').textContent === '셋').querySelector('[data-unqueue]').click(), true)`);
  await p.waitForFunction(`document.querySelectorAll('#queue [data-queued]').length === 1`, 5000);
  // 하나의 답이 끝나면 둘이 저절로 보내지고, 쌓인 것이 비면 목록이 사라진다.
  await p.waitForFunction(`!document.getElementById('queue')`, 30000);
  await p.waitForFunction(`!document.querySelector('#live')`, 30000);
  expect(await said(p, SOLO)).toEqual(['나: 하나', 'ai: 네', '나: 둘', 'ai: 네']);
});

test('먼저 보내기: 누른 말이 먼저 가고, 팀 방이면 남은 넘기기를 건너뛴다', async ({ tauriPage: p }) => {
  await createRoom(p, TEAM, ['claude']);
  await send(p, '넘겨줘');
  await p.waitForSelector('#live');
  await send(p, '첫째');
  await send(p, '바꿔');
  await p.waitForFunction(`document.querySelectorAll('#queue [data-queued]').length === 2`, 5000);
  await p.evaluate(`([...document.querySelectorAll('#queue li')].find((li) => li.querySelector('.text').textContent === '바꿔').querySelector('[data-now]').click(), true)`);
  await p.waitForSelector('#queue li[data-next]');
  expect(await p.allTextContents('#queue .text')).toEqual(['바꿔', '첫째']);
  await expect(p.locator('#queue li[data-next] .soon')).toHaveText('다음 차례');
  // 팀장의 답이 끝나면 만들기로 넘어가지 않고 바꿔를 보낸다. 그다음 첫째.
  await p.waitForFunction(`!document.getElementById('queue') && !document.querySelector('#live')`, 60000);
  const log = await said(p, TEAM);
  expect(log.filter((l) => l.startsWith('나:'))).toEqual(['나: 넘겨줘', '나: 바꿔', '나: 첫째']);
  expect(log.some((l) => l.startsWith('build:'))).toBe(false);
  expect(log[1]).toBe('lead: 맡길게요.');
});
