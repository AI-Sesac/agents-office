import { test, expect, inv, setText, aiReady, createRoom, openRoom } from './fixtures.mjs';

// 쌓인 말과 먼저 보내기. 몇 초 걸려 답하는 가짜 claude(e2e/fake-slow)로 띄운다(e2e/all.sh). AI를 부르지 않는다.
const RUN = Date.now() % 100000;
const SOLO = `쌓기 방 ${RUN}`;
const TEAM = `바로 방 ${RUN}`;
const WORK = `작업 방 ${RUN}`;
const said = async (p, topic) => {
  const room = (await inv(p, 'room_list')).ok.find((r) => r.topic === topic);
  return (await inv(p, 'message_list', { roomId: room.id })).ok.map((m) => (m.author === 'user' ? `나: ${m.body}` : `${m.role ?? 'ai'}: ${m.body}`));
};
/** 남은 말이 n개가 될 때까지 기다린다. 두 답 사이에 잠깐 쉬는 때가 있어, 쉬는지나 큐가 비었는지로는 끝을 알 수 없다. */
async function settled(p, topic, n) {
  for (let i = 0; i < 120 && (await said(p, topic)).length < n; i++) await new Promise((r) => setTimeout(r, 500));
}
async function checkDeleteDisabled(p, id) {
  expect(await p.evaluate("document.querySelector('#delete-confirm').disabled")).toBe(true);
  await p.click('#delete-cancel');
  expect(await p.evaluate("document.querySelector('#room-delete').disabled")).toBe(true);
  await p.evaluate(`(document.querySelector('#rooms [data-room="${id}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 300 })), true)`);
  expect(await p.evaluate("[...document.querySelectorAll('#menu button')].find(b => b.textContent === '삭제')?.disabled")).toBe(true);
  await p.evaluate("(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true)");
}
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
  // 일하는 중 표시: 멈추기 옆에 도는 표시와 "작업 중", 흐른 시간. 답하는 말의 머리에도 도는 표시가 있다.
  await p.waitForSelector('#working');
  expect(await p.textContent('#working')).toMatch(/^작업 중\d+초$/);
  expect(await p.count('#working .dot.s-working')).toBe(1);
  expect(await p.count('#live .by .dot.s-working')).toBe(1);
  expect(await p.getAttribute('#stop', 'title')).toBe('멈추기');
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
  // 수정(연필)과 삭제(휴지통)는 아이콘이고, 이름은 보조 기술에 준다.
  expect(await p.getAttribute('#queue li [data-edit]', 'aria-label')).toBe('수정');
  expect(await p.getAttribute('#queue li [data-unqueue]', 'aria-label')).toBe('삭제');
  expect(await p.evaluate(`[...document.querySelectorAll('#queue [data-unqueue]')].map(
    button => document.getElementById(button.getAttribute('aria-describedby'))?.textContent
  )`)).toEqual(['1', '2']);
  await p.evaluate(`([...document.querySelectorAll('#queue li')].find((li) => li.querySelector('.text').textContent === '둘').querySelector('[data-edit]').click(), true)`);
  // 수정은 쌓인 데서 빼서 입력칸으로 돌려놓는다. 고치는 동안 저절로 보내지지 않는다.
  await p.waitForFunction(`document.getElementById('msg').value === '둘'`, 5000);
  expect(await p.allTextContents('#queue .text')).toEqual(['셋']);
  expect(await p.evaluate(`document.activeElement.id`)).toBe('msg');
  await send(p, '둘 고침');
  await p.waitForFunction(`document.querySelectorAll('#queue [data-queued]').length === 2`, 5000);
  expect(await p.allTextContents('#queue .text')).toEqual(['셋', '둘 고침']);
  // 보내면 입력칸이 빈다. 터미널에 다녀와도 돌려놓았던 글이 다시 들어오지 않는다.
  await p.click('#pane-term');
  await p.waitForFunction(`!document.getElementById('msg')`);
  await p.click('#pane-talk');
  await p.waitForSelector('#msg');
  expect(await p.inputValue('#msg')).toBe('');
  await p.evaluate(`([...document.querySelectorAll('#queue li')].find((li) => li.querySelector('.text').textContent === '셋').querySelector('[data-unqueue]').click(), true)`);
  await p.waitForFunction(`document.querySelectorAll('#queue [data-queued]').length === 1`, 5000);
  // 하나의 답이 끝나면 둘이 저절로 보내지고, 쌓인 것이 비면 목록이 사라진다.
  await p.waitForFunction(`!document.getElementById('queue')`, 30000);
  // 첫 답과 둘째 말 사이에 잠깐 쉬는 때가 있으므로, 쉬는지가 아니라 넷째 말이 남았는지를 기다린다.
  await settled(p, SOLO, 4);
  await p.waitForFunction(`!document.getElementById('working')`, 30000);
  expect(await said(p, SOLO)).toEqual(['나: 하나', 'ai: 네', '나: 둘 고침', 'ai: 네']);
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
  await p.waitForFunction(`!document.getElementById('queue')`, 60000);
  await settled(p, TEAM, 6);
  const log = await said(p, TEAM);
  expect(log.filter((l) => l.startsWith('나:'))).toEqual(['나: 넘겨줘', '나: 바꿔', '나: 첫째']);
  expect(log.some((l) => l.startsWith('build:'))).toBe(false);
  expect(log[1]).toBe('lead: 맡길게요.');
});

test('팀 방: 작업이 도는 동안 보낸 말은 쌓이지 않고 팀장이 바로 받는다. 팀장과 작업이 함께 보이고, 기다리는 작업도 보인다', async ({ tauriPage: p }) => {
  test.setTimeout(240000);
  await createRoom(p, WORK, ['claude']);
  const { id } = (await inv(p, 'room_list')).ok.find((r) => r.topic === WORK);
  await setText(p, '#msg', '넘겨줘');
  await p.click('#room-delete');
  // 확인을 연 뒤 방에 일이 시작되는 경우를 만든다.
  await p.evaluate("(document.querySelector('#send').click(), true)");
  // 팀장이 넘기면 작업이 뒤에서 돈다.
  await p.waitForFunction(`document.querySelectorAll('#live .by').length === 1 && document.querySelector('#live').textContent.includes('만들기')`, 60000);
  await checkDeleteDisabled(p, id);
  // 작업이 도는 동안 보낸 말은 쌓이지 않고 팀장에게 바로 간다. 일하는 중 자리에는 작업과 팀장이 함께 있다.
  await send(p, '넘겨줘');
  await p.waitForFunction(`document.querySelectorAll('#live .by').length === 2`, 15000);
  expect(await p.count('#queue [data-queued]')).toBe(0);
  // 팀장이 또 넘기면 앞의 작업이 끝날 때까지 기다리는 작업으로 보인다. 지우면 돌지 않는다.
  await p.waitForSelector('#jobs li[data-to="build"]', 40000);
  expect(await p.textContent('#jobs li .role')).toBe('만들기');
  expect(await p.textContent('#jobs li .text')).toBe('hello.txt를 만들어라.');
  await p.click('#jobs li .text');
  expect(await p.getAttribute('#jobs li .text', 'aria-expanded')).toBe('true');
  expect(await p.getAttribute('#jobs li [data-unjob]', 'aria-label')).toBe('삭제');
  await p.click('#jobs li [data-unjob]');
  await p.waitForFunction(`!document.getElementById('jobs')`, 5000);
  // 앞의 작업(만들기, 검토)이 끝나면 결과가 팀장에게 간다.
  await settled(p, WORK, 7);
  await p.waitForFunction(`!document.getElementById('live')`, 120000);
  const log = await said(p, WORK);
  expect(log.filter((l) => l.startsWith('나:'))).toEqual(['나: 넘겨줘', '나: 넘겨줘']);
  // 지운 작업은 돌지 않았다: 만들기는 첫 작업의 한 번뿐이다.
  expect(log.filter((l) => l.startsWith('build:')).length).toBe(1);
  expect(log.at(-1)).toBe('lead: 네');
});

test('실행 카드 처리 중에는 AI가 쉬고 있어도 방을 지울 수 없다', async ({ tauriPage: p }) => {
  const { id } = (await inv(p, 'room_list')).ok.find((r) => r.topic === WORK);
  const card = { id: crypto.randomUUID(), roomId: id, kind: 'run', summary: '기다릴까요?', detail: 'sleep 4', createdAt: new Date().toISOString() };
  expect(await inv(p, 'confirm_add', { confirm: card })).toEqual({ ok: null });
  await openRoom(p, TEAM);
  await openRoom(p, WORK);
  await p.waitForSelector(`[data-card="${card.id}"] [data-approve]`);
  await p.click('#room-delete');
  await p.evaluate(`(document.querySelector('[data-card="${card.id}"] [data-approve]').click(), true)`);
  await p.waitForFunction("document.querySelector('#delete-confirm').disabled");
  expect(await p.count('#live')).toBe(0);
  await checkDeleteDisabled(p, id);
  await p.waitForSelector('#live', 15000);
  await p.waitForFunction("!document.querySelector('#room-delete').disabled", 30000);
});
