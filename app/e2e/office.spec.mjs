import { test, expect, inv, setText, openRoom } from './fixtures.mjs';

// 오피스: 지금 고른 방 하나를 디오라마로 그린다. AI가 책상에 앉아 있고, 답하는 AI는 일하는 중으로 보인다. AI의 답은 기다리지 않는다.
const seats = (p) => p.evaluate(`[...document.querySelectorAll('#office [data-office-ai]')].map((el) => [el.dataset.officeAi, el.dataset.state, el.querySelector('small').textContent])`);
let rooms;

test('오피스로 바꾸면 지금 방이 그려지고, 켠 AI마다 자리가 있다', async ({ tauriPage: p }) => {
  for (const ai of ['claude', 'codex', 'gemini']) await p.waitForSelector(`#my-ais [data-ai="${ai}"][data-status="ok"]`, 30000);
  rooms = (await inv(p, 'room_list')).ok;
  const two = rooms.find((r) => r.topic === '인사 파일');
  await openRoom(p, '인사 파일');
  expect(await p.getAttribute('#view-chat', 'aria-pressed')).toBe('true');
  await expect(p.locator('#view-office')).toHaveText('오피스');
  // 대화 화면에는 그 방의 작은 오피스가 함께 보인다.
  await p.waitForSelector(`#office-mini[data-ready][data-room="${two.id}"]`, 30000);
  expect(await p.getAttribute('#office-mini', 'aria-label')).toBe('오피스');
  expect(await p.count('#office-mini [data-office-ai]')).toBe(0);
  await p.click('#view-office');
  // 한 번 그리면 준비가 끝난다.
  await p.waitForSelector(`#office[data-ready][data-room="${two.id}"]`, 30000);
  expect(await p.getAttribute('#view-office', 'aria-pressed')).toBe('true');
  expect(await p.count('#topic')).toBe(0);
  expect(await p.evaluate(`(() => { const c = document.querySelector('#office canvas'); return c.width > 300 && c.height > 300 && !!c.getContext('webgl2'); })()`)).toBe(true);
  expect(await seats(p)).toEqual([['claude', 'idle', '대기'], ['codex', 'idle', '대기']]);
  // 이름표는 장면의 자리에 맞춰 놓인다. 같은 곳에 겹쳐 있지 않다.
  const spots = await p.evaluate(`[...document.querySelectorAll('#office [data-office-ai]')].map((el) => el.style.transform)`);
  expect(new Set(spots).size).toBe(2);
  expect(spots.every((s) => /^translate\(-?\d+px, -?\d+px\)/.test(s))).toBe(true);
});

test('목록에서 다른 방을 누르면 그 방의 오피스로 바뀐다', async ({ tauriPage: p }) => {
  const one = rooms.find((r) => r.topic === '제미나이 방');
  await p.evaluate(`(document.querySelector('#rooms [data-room="${one.id}"]').click(), true)`);
  await p.waitForSelector(`#office[data-room="${one.id}"]`);
  await p.waitForFunction(`document.querySelectorAll('#office [data-office-ai]').length === 1`);
  expect(await seats(p)).toEqual([['gemini', 'idle', '대기']]);
  await p.click('#view-chat');
  await expect(p.locator('#topic')).toHaveText('제미나이 방');
  expect(await p.count('#office')).toBe(0);
  // 작은 오피스를 누르면 큰 오피스로 간다.
  await p.waitForSelector(`#office-mini[data-ready][data-room="${one.id}"]`, 30000);
  await p.click('#office-mini');
  await p.waitForSelector(`#office[data-ready][data-room="${one.id}"]`, 30000);
  expect(await p.count('#office-mini')).toBe(0);
  await p.click('#view-chat');
});

test('답하는 AI는 일하는 중으로 보이고, 끝나면 대기로 돌아온다. 목록에도 표시된다', async ({ tauriPage: p }) => {
  // 말을 하면 그 방이 목록의 위로 온다. 뒤의 시험이 순서를 보는 방은 건드리지 않는다.
  const room = rooms.find((r) => r.topic === '답글 방');
  await openRoom(p, '답글 방');
  expect(await p.count('#rooms [data-busy]')).toBe(0);
  await setText(p, '#msg', '1부터 200까지 숫자를 한 줄에 하나씩 써 줘.');
  await p.click('#send');
  await p.waitForSelector('#live');
  // 대화하는 동안에도 옆의 작은 오피스에서 일하는 모습이 보인다.
  await p.waitForSelector('#office-mini[data-working="claude"]', 30000);
  await p.click('#view-office');
  await p.waitForSelector('#office [data-office-ai="claude"][data-state="working"]', 30000);
  expect(await seats(p)).toEqual([['claude', 'working', '팀장']]);
  // 다른 방을 보고 있어도 목록에서 일하는 방을 알 수 있다.
  expect(await p.count(`#rooms [data-room="${room.id}"] [data-busy="claude"]`)).toBe(1);
  await p.click('#view-chat');
  await p.click('#stop');
  await p.waitForSelector('#send');
  expect(await p.count('#rooms [data-busy]')).toBe(0);
  await p.waitForSelector('#office-mini[data-working=""]', 30000);
  await p.click('#view-office');
  await p.waitForSelector('#office [data-office-ai="claude"][data-state="idle"]', 30000);
  await p.click('#view-chat');
});
