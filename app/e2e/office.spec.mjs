import { test, expect, inv, setText, openRoom } from './fixtures.mjs';

// 오피스: 지금 고른 방 하나를 디오라마로 그린다. 역할마다 책상이 있고 그 역할을 맡은 AI의 로봇이 앉는다. 답하는 역할은 일하는 중으로 보인다. AI의 답은 기다리지 않는다.
const seats = (p) => p.evaluate(`[...document.querySelectorAll('#office [data-office-role]')].map((el) => [el.dataset.officeRole, el.dataset.officeAi, el.dataset.state])`);
let rooms;

test('오피스로 바꾸면 지금 방이 그려지고, 역할마다 자리가 있다', async ({ tauriPage: p }) => {
  for (const ai of ['claude', 'codex']) await p.waitForSelector(`#my-ais [data-ai="${ai}"][data-status="ok"]`, 30000);
  rooms = (await inv(p, 'room_list')).ok;
  const two = rooms.find((r) => r.topic === '인사 파일');
  await openRoom(p, '인사 파일');
  // 왼쪽에는 오피스로 가는 버튼이 없다. 대화 화면의 작은 오피스를 눌러 들어간다.
  expect(await p.count('#view-office')).toBe(0);
  // 대화 화면에는 그 방의 작은 오피스가 함께 보인다.
  await p.waitForSelector(`#office-mini[data-ready][data-room="${two.id}"]`, 30000);
  expect(await p.getAttribute('#office-mini', 'aria-label')).toBe('오피스');
  // 작은 오피스에도 로봇마다 역할과 상태가 표시된다.
  expect(await p.evaluate(`[...document.querySelectorAll('#office-mini [data-office-role]')].map((el) => [el.dataset.officeRole, el.dataset.state, el.title])`)).toEqual([['lead', 'done', '팀장: 완료'], ['design', 'sleep', '설계: 슬립'], ['build', 'done', '만들기: 완료'], ['review', 'done', '검토: 완료']]);
  await p.waitForSelector('#office-mini[data-ready]', 30000);
  await p.click('#office-mini');
  // 한 번 그리면 준비가 끝난다.
  await p.waitForSelector(`#office[data-ready][data-room="${two.id}"]`, 30000);
  await expect(p.locator('#view-chat')).toHaveText('대화');
  expect(await p.count('#topic')).toBe(0);
  expect(await p.evaluate(`(() => { const c = document.querySelector('#office canvas'); return c.width > 300 && c.height > 300 && !!c.getContext('webgl2'); })()`)).toBe(true);
  // 이 방은 앞에서 팀장, 만들기, 검토가 일을 마쳤다. 나서지 않은 설계는 슬립이다.
  expect(await seats(p)).toEqual([['lead', 'claude', 'done'], ['design', 'claude', 'sleep'], ['build', 'codex', 'done'], ['review', 'claude', 'done']]);
  await expect(p.locator('#office [data-office-role="build"]')).toHaveText('만들기코덱스완료');
  await expect(p.locator('#office [data-office-role="design"]')).toHaveText('설계클로드슬립');
  // 상태 점은 AI의 식별색이 아니라 상태의 색이다.
  expect(await p.evaluate(`[...document.querySelectorAll('#office [data-office-role] .dot')].map((el) => el.className)`)).toEqual(['dot s-done', 'dot s-sleep', 'dot s-done', 'dot s-done']);
  // 이름표는 장면의 자리에 맞춰 놓인다. 같은 곳에 겹쳐 있지 않다.
  const spots = await p.evaluate(`[...document.querySelectorAll('#office [data-office-role]')].map((el) => el.style.transform)`);
  expect(new Set(spots).size).toBe(4);
  expect(spots.every((s) => /^translate\(-?\d+px, -?\d+px\)/.test(s))).toBe(true);
});

test('목록에서 다른 방을 누르면 그 방의 오피스로 바뀐다', async ({ tauriPage: p }) => {
  // 클로드 하나만 켠 방. 앞에서 팀장, 만들기, 검토가 일을 마쳤다. (제미나이의 한도와 상관없이 볼 수 있는 방을 쓴다.)
  const one = rooms.find((r) => r.topic === '혼자 하는 방');
  await p.evaluate(`(document.querySelector('#rooms [data-room="${one.id}"]').click(), true)`);
  await p.waitForSelector(`#office[data-room="${one.id}"]`);
  // AI가 하나뿐인 방도 역할마다 대화를 따로 이어가므로 로봇이 넷이다.
  await p.waitForFunction(`[...document.querySelectorAll('#office [data-office-role]')].every((el) => el.dataset.officeAi === 'claude')`);
  // 그 방의 대화를 읽어 온 뒤에 상태가 정해진다.
  await p.waitForSelector('#office [data-office-role="lead"][data-state="done"]', 15000);
  expect(await seats(p)).toEqual([['lead', 'claude', 'done'], ['design', 'claude', 'sleep'], ['build', 'claude', 'done'], ['review', 'claude', 'done']]);
  await p.click('#view-chat');
  await expect(p.locator('#topic')).toHaveText('혼자 하는 방');
  expect(await p.count('#office')).toBe(0);
  // 작은 오피스를 누르면 큰 오피스로 간다.
  await p.waitForSelector(`#office-mini[data-ready][data-room="${one.id}"]`, 30000);
  await p.click('#office-mini');
  await p.waitForSelector(`#office[data-ready][data-room="${one.id}"]`, 30000);
  expect(await p.count('#office-mini')).toBe(0);
  // Esc를 누르면 대화로 돌아간다.
  await p.evaluate(`(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true)`);
  await p.waitForSelector('#office-mini', 15000);
  expect(await p.count('#office')).toBe(0);
});

test('답하는 역할은 진행 중, 나머지는 대기로 보인다. 목록에도 표시된다', async ({ tauriPage: p }) => {
  // 말을 하면 그 방이 목록의 위로 온다. 뒤의 시험이 순서를 보는 방은 건드리지 않는다.
  const room = rooms.find((r) => r.topic === '답글 방');
  await openRoom(p, '답글 방');
  expect(await p.count('#rooms [data-busy]')).toBe(0);
  await setText(p, '#msg', '1부터 200까지 숫자를 한 줄에 하나씩 써 줘.');
  await p.click('#send');
  await p.waitForSelector('#live');
  // 대화하는 동안에도 옆의 작은 오피스에서 일하는 모습이 보인다.
  await p.waitForSelector('#office-mini[data-working="lead"]', 30000);
  // 진행 중인 자리의 상태 점은 돌아가는 고리가 된다. 오른쪽 역할 목록에서도 같다.
  expect(await p.count('#office-mini [data-office-role="lead"] .dot.s-working')).toBe(1);
  expect(await p.count('#office-mini .dot.s-working')).toBe(1);
  expect(await p.count('#office-mini .dot.s-waiting')).toBe(3);
  expect(await p.evaluate(`[...document.querySelectorAll('#room-roles li')].map((el) => [el.dataset.role, el.dataset.state, el.querySelector('.dot[title]').className])`)).toEqual([['lead', 'working', 'dot s-working'], ['design', 'waiting', 'dot s-waiting'], ['build', 'waiting', 'dot s-waiting'], ['review', 'waiting', 'dot s-waiting']]);
  await p.waitForSelector('#office-mini[data-ready]', 30000);
  await p.click('#office-mini');
  await p.waitForSelector('#office [data-office-role="lead"][data-state="working"]', 30000);
  // 같은 AI가 네 역할을 맡아도 지금 답하는 역할의 자리만 진행 중이고, 나머지는 차례를 기다린다.
  expect(await seats(p)).toEqual([['lead', 'claude', 'working'], ['design', 'claude', 'waiting'], ['build', 'claude', 'waiting'], ['review', 'claude', 'waiting']]);
  await expect(p.locator('#office [data-office-role="lead"]')).toHaveText('팀장클로드진행 중');
  await expect(p.locator('#office [data-office-role="review"]')).toHaveText('검토클로드대기');
  // 다른 방을 보고 있어도 목록에서 일하는 방을 알 수 있다.
  expect(await p.count(`#rooms [data-room="${room.id}"] .dot.s-working[data-busy="claude"]`)).toBe(1);
  expect(await p.count('#office [data-office-role="lead"] .dot.s-working')).toBe(1);
  expect(await p.count('#office .dot.s-working')).toBe(1);
  await p.click('#view-chat');
  await p.click('#stop');
  await p.waitForSelector('#send');
  expect(await p.count('#rooms [data-busy]')).toBe(0);
  await p.waitForSelector('#office-mini[data-working=""]', 30000);
  expect(await p.count('.dot.s-working')).toBe(0);
  expect(await p.count('.dot.s-waiting')).toBe(0);
  await p.waitForSelector('#office-mini[data-ready]', 30000);
  await p.click('#office-mini');
  // 멈춘 뒤에는 돌고 있는 일이 없다. 나서지 않은 역할은 슬립으로 돌아간다.
  await p.waitForSelector('#office [data-office-role="review"][data-state="sleep"]', 30000);
  expect(await p.count('#office [data-state="working"]')).toBe(0);
  await p.click('#view-chat');
});
