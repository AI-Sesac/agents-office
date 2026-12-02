import { test, expect, inv, createRoom, openRoom } from './fixtures.mjs';

// 오른쪽 칸: 오피스와 역할은 한 묶음으로 위로 접고, 카드는 그 아래에 둔다. AI를 부르지 않는다. 방은 스스로 만들고 지운다.
const TOPIC = '칸 확인 방';
const cols = (p) => p.evaluate(`getComputedStyle(document.querySelector('.app')).gridTemplateColumns.split(' ').length`);
const infoWidth = (p) => p.evaluate(`Math.round(document.querySelector('#info').getBoundingClientRect().width)`);
const cardTop = (p) => p.evaluate(`Math.round(document.querySelector('#cards .card').getBoundingClientRect().top)`);
let room;

test('오피스와 역할을 위로 접으면 역할의 그림과 상태 점 한 줄만 남는다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  // 앞의 실행이 중간에 멈춰 남긴 방이 있으면 치운다.
  for (const r of (await inv(p, 'room_list')).ok.filter((x) => x.topic === TOPIC)) await inv(p, 'room_delete', { id: r.id });
  await createRoom(p, TOPIC, ['claude']);
  room = (await inv(p, 'room_list')).ok.find((r) => r.topic === TOPIC);
  // 접어 둔 채로 떴으면 펴고 시작한다.
  if (await p.getAttribute('#info', 'data-folded') === 'true') await p.click('#info-fold');
  await p.waitForSelector('#room-roles');
  await p.waitForSelector('#office-mini');
  await p.click('#info-fold');
  await p.waitForSelector('#info[data-folded="true"]');
  expect(await p.count('#room-roles')).toBe(0);
  expect(await p.count('#office-mini')).toBe(0);
  expect(await p.count('#info-strip li')).toBe(4);
  // 한 줄이다: 네 역할이 같은 높이에 나란히 있다.
  expect(await p.evaluate(`new Set([...document.querySelectorAll('#info-strip li')].map((li) => Math.round(li.getBoundingClientRect().top))).size`)).toBe(1);
  expect(await p.getAttribute('#info-fold', 'aria-expanded')).toBe('false');
  expect(await p.evaluate(`localStorage.getItem('office.info.folded')`)).toBe('1');
  // 좌우로는 접지 않는다. 칸은 셋이고 오른쪽 칸의 너비는 그대로다.
  expect(await cols(p)).toBe(3);
  expect(await infoWidth(p)).toBe(340);
  await p.click('#info-fold');
  await p.waitForSelector('#room-roles');
  expect(await p.evaluate(`localStorage.getItem('office.info.folded')`)).toBe('0');
});

test('카드는 역할 아래에 있고, 접으면 맨 위로 올라온다', async ({ tauriPage: p }) => {
  for (const n of [1, 2, 3]) {
    const c = { id: crypto.randomUUID(), roomId: room.id, kind: 'run', summary: `${n}번째 시험을 돌릴까요?`, detail: `echo ${n}`, status: 'pending', result: null, createdAt: new Date(Date.now() + n).toISOString(), decidedAt: null };
    expect(await inv(p, 'confirm_add', { confirm: c })).toEqual({ ok: null });
  }
  // 다른 방에 다녀와야 카드를 다시 읽는다.
  await p.evaluate(`([...document.querySelectorAll('#rooms .room')].find((el) => el.dataset.room !== ${JSON.stringify(room.id)})?.click(), true)`);
  await openRoom(p, TOPIC);
  await p.waitForFunction(`document.querySelectorAll('#cards .card').length === 3`);
  expect(await p.evaluate(`document.querySelector('#cards').closest('aside').id`)).toBe('info');
  expect(await cols(p)).toBe(3);
  const below = await cardTop(p);
  expect(await p.evaluate(`document.querySelector('#room-roles').getBoundingClientRect().bottom <= document.querySelector('#cards').getBoundingClientRect().top`)).toBe(true);
  await p.click('#info-fold');
  await p.waitForSelector('#info[data-folded="true"]');
  // 접으면 카드가 한 줄(역할의 그림) 바로 아래에서 시작해, 셋이 창 안에 다 보인다.
  expect(await cardTop(p)).toBeLessThan(below - 400);
  expect(await cardTop(p)).toBeLessThan(140);
  expect(await p.evaluate(`[...document.querySelectorAll('#cards .card')].every((c) => c.getBoundingClientRect().bottom <= innerHeight)`)).toBe(true);
  // 카드의 단추는 칸 밖으로 나가지 않는다.
  expect(await p.evaluate(`[...document.querySelectorAll('#cards .card button')].every((b) => b.getBoundingClientRect().right <= b.closest('.card').getBoundingClientRect().right)`)).toBe(true);
  await p.click('#info-fold');
  await p.waitForSelector('#room-roles');
});

test('만든 방을 지운다', async ({ tauriPage: p }) => {
  await openRoom(p, TOPIC);
  await p.click('#room-delete');
  await p.click('#delete-confirm');
  await p.waitForFunction(`![...document.querySelectorAll('#rooms .room b')].some((b) => b.textContent === ${JSON.stringify(TOPIC)})`);
});

test('내 AI를 접으면 AI마다 점과 사용량만 한 줄로 남고, 방 목록이 그만큼 길어진다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#ais-fold');
  if (await p.getAttribute('#my-ais', 'data-folded') === 'true') await p.click('#ais-fold');
  await p.waitForSelector('#my-ais[data-folded="false"]');
  // 방 목록과 내 AI 사이에 줄이 있고, 접는 단추는 그 줄에 있다.
  expect(await p.evaluate(`(() => { const l = document.querySelector('#ais-fold').parentElement; return l.className === 'fold-line' && l.previousElementSibling.id === 'rooms' && l.nextElementSibling.id === 'my-ais'; })()`)).toBe(true);
  const rooms = () => p.evaluate(`Math.round(document.querySelector('#rooms').getBoundingClientRect().height)`);
  const tall = () => p.evaluate(`Math.round(document.querySelector('#my-ais').getBoundingClientRect().height)`);
  const before = [await rooms(), await tall()];
  await p.click('#ais-fold');
  await p.waitForSelector('#my-ais[data-folded="true"]');
  expect(await p.evaluate(`localStorage.getItem('office.ais.folded')`)).toBe('1');
  expect(await tall()).toBeLessThan(60);
  expect(await rooms()).toBeGreaterThan(before[0] + 100);
  // AI 셋이 같은 높이에 나란히 있고, 상태는 그대로 읽힌다(다른 시험들이 이 값으로 기다린다).
  expect(await p.evaluate(`new Set([...document.querySelectorAll('#my-ais .ai-row')].map((r) => Math.round(r.getBoundingClientRect().top))).size`)).toBe(1);
  expect(await p.count('#my-ais [data-ai][data-status]')).toBe(3);
  expect(await p.evaluate(`getComputedStyle(document.querySelector('#ai-manage').parentElement).display`)).toBe('none');
  // 접은 채로도 누르면 사용량 창이 뜬다.
  await p.click('#usage-open');
  await p.waitForSelector('#usage-pop');
  await p.evaluate(`(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true)`);
  await p.waitForFunction(`!document.querySelector('#usage-pop')`);
  await p.click('#ais-fold');
  await p.waitForSelector('#my-ais[data-folded="false"]');
  expect(await p.evaluate(`localStorage.getItem('office.ais.folded')`)).toBe('0');
  expect(await tall()).toBe(before[1]);
});

test('방 머리: 대화, 터미널, 분할은 한 덩어리로 붙고, 폴더와 삭제는 떨어져 있다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#pane-talk');
  const gaps = await p.evaluate(`(() => { const r = ['#pane-talk', '#pane-term', '#pane-split', '#room-folder', '#room-delete'].map((s) => document.querySelector(s).getBoundingClientRect()); return [r[1].left - r[0].right, r[2].left - r[1].right, r[3].left - r[2].right, r[4].left - r[3].right].map(Math.round); })()`);
  // 전환 셋은 테두리를 함께 쓴다(-1). 전환과 단추 사이(24)는 단추끼리(12)의 두 배다.
  expect(gaps).toEqual([-1, -1, 24, 12]);
  // 붙은 쪽 모서리는 각지고, 바깥쪽만 둥글다.
  expect(await p.evaluate(`[getComputedStyle(document.querySelector('#pane-talk')).borderTopRightRadius, getComputedStyle(document.querySelector('#pane-term')).borderTopLeftRadius, getComputedStyle(document.querySelector('#pane-talk')).borderTopLeftRadius]`)).toEqual(['0px', '0px', '6px']);
});

test('분할을 고르면 위에 대화, 아래에 터미널이 함께 보인다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#pane-split');
  await expect(p.locator('#pane-split')).toHaveText('분할');
  const box = (sel) => p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? [Math.round(r.top), Math.round(r.bottom), Math.round(r.height)] : null; })()`);
  // 처음에는 대화만 있다.
  expect(await p.count('#part-term')).toBe(0);
  const whole = await box('#part-talk');
  await p.click('#pane-split');
  await p.waitForSelector('#part-term');
  expect(await p.getAttribute('#pane-split', 'aria-pressed')).toBe('true');
  const talk = await box('#part-talk');
  const term = await box('#part-term');
  // 대화가 위, 터미널이 아래. 둘이 가운데 칸을 3:2로 나눠 가진다.
  expect(talk[1]).toBe(term[0]);
  expect(talk[2] + term[2]).toBe(whole[2]);
  expect(Math.abs(talk[2] / term[2] - 1.5)).toBeLessThan(0.02);
  // 대화의 입력칸과 터미널(또는 새 터미널 단추)이 함께 있다.
  expect(await p.count('#part-talk #msg')).toBe(1);
  await p.waitForSelector('#part-term #term-new');
  // 터미널만, 대화만으로 돌아갈 수 있다.
  await p.click('#pane-term');
  await p.waitForFunction(`!document.querySelector('#part-talk')`);
  expect((await box('#part-term'))[2]).toBe(whole[2]);
  await p.click('#pane-talk');
  await p.waitForFunction(`!document.querySelector('#part-term')`);
  expect(await box('#part-talk')).toEqual(whole);
});
