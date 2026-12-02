import { test, expect, inv, createRoom, openRoom } from './fixtures.mjs';

// 대화 화면의 칸: 카드는 언제나 카드 칸에 두고(카드가 있을 때만 생긴다), 방과 역할 칸은 접을 수 있다. AI를 부르지 않는다. 방은 스스로 만들고 지운다.
const TOPIC = '칸 확인 방';
const cols = (p) => p.evaluate(`getComputedStyle(document.querySelector('.app')).gridTemplateColumns.split(' ').length`);
const infoWidth = (p) => p.evaluate(`Math.round(document.querySelector('#info').getBoundingClientRect().width)`);
const infoRight = (p) => p.evaluate(`Math.round(innerWidth - document.querySelector('#info').getBoundingClientRect().right)`);
const cardsIn = (p) => p.evaluate(`document.querySelector('#cards')?.closest('aside')?.id ?? null`);
/** 창이 넓어진 것처럼 알린다(창의 크기는 그대로 두고, 앱이 읽는 너비만 바꾼다). */
const widen = (p, w) => p.evaluate(`(window.__width ??= Object.getOwnPropertyDescriptor(window, 'innerWidth'), Object.defineProperty(window, 'innerWidth', { get: () => ${w}, configurable: true }), window.dispatchEvent(new Event('resize')), true)`);
const unwiden = (p) => p.evaluate(`(Object.defineProperty(window, 'innerWidth', window.__width), window.dispatchEvent(new Event('resize')), true)`);
let room;

test('카드가 없으면 카드 칸은 없고, 방과 역할 칸을 접으면 역할의 그림과 상태 점만 남는다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  // 접어 둔 채로 떴으면 펴고 시작한다.
  await p.waitForSelector('#info');
  if (await p.getAttribute('#info', 'data-folded') === 'true') await p.click('#info-fold');
  await p.waitForSelector('#info[data-folded="false"]');
  // 앞의 실행이 중간에 멈춰 남긴 방이 있으면 치운다.
  for (const r of (await inv(p, 'room_list')).ok.filter((x) => x.topic === TOPIC)) await inv(p, 'room_delete', { id: r.id });
  await createRoom(p, TOPIC, ['claude']);
  room = (await inv(p, 'room_list')).ok.find((r) => r.topic === TOPIC);
  expect(await cols(p)).toBe(3);
  expect(await p.count('#card-col')).toBe(0);
  expect(await infoWidth(p)).toBe(340);
  await p.click('#info-fold');
  await p.waitForSelector('#info[data-folded="true"]');
  expect(await infoWidth(p)).toBe(64);
  expect(await infoRight(p)).toBe(0);
  expect(await p.count('#info-strip li')).toBe(4);
  expect(await p.count('#room-roles')).toBe(0);
  expect(await p.getAttribute('#info-fold', 'aria-expanded')).toBe('false');
  expect(await p.evaluate(`localStorage.getItem('office.info.folded')`)).toBe('1');
  await p.click('#info-fold');
  await p.waitForSelector('#info[data-folded="false"]');
  await p.waitForSelector('#room-roles');
  expect(await p.evaluate(`localStorage.getItem('office.info.folded')`)).toBe('0');
});

test('카드가 생기면 방과 역할 칸의 왼쪽에 카드 칸이 생긴다. 역할 아래에는 두지 않는다', async ({ tauriPage: p }) => {
  const c = { id: crypto.randomUUID(), roomId: room.id, kind: 'run', summary: '시험을 돌릴까요?', detail: 'echo 1', status: 'pending', result: null, createdAt: new Date().toISOString(), decidedAt: null };
  expect(await inv(p, 'confirm_add', { confirm: c })).toEqual({ ok: null });
  // 다른 방에 다녀와야 카드를 다시 읽는다.
  await p.evaluate(`([...document.querySelectorAll('#rooms .room')].find((el) => el.dataset.room !== ${JSON.stringify(room.id)})?.click(), true)`);
  await openRoom(p, TOPIC);
  await p.waitForSelector('#cards .card');
  // 기본 크기의 창(1440): 카드 칸이 따로 생기고, 방과 역할 칸은 오른쪽 끝에 펼친 그대로다.
  expect(await cardsIn(p)).toBe('card-col');
  expect(await cols(p)).toBe(4);
  expect(await infoWidth(p)).toBe(340);
  expect(await infoRight(p)).toBe(0);
  expect(await p.evaluate(`document.querySelector('#card-col').nextElementSibling.id`)).toBe('info');
  expect(await p.count('#cards')).toBe(1);
  expect(await p.count('#info #cards')).toBe(0);
  expect(await p.evaluate(`Math.round(document.querySelector('main.chat').getBoundingClientRect().width)`)).toBe(460);
  // 대화 칸이 좁아져도 주제가 잘리지 않는다: 방 머리가 두 줄이 되고, 단추들은 주제 아래로 간다.
  expect(await p.evaluate(`(() => { const h = document.querySelector('#topic'); return h.scrollWidth <= h.clientWidth; })()`)).toBe(true);
  expect(await p.evaluate(`document.querySelector('#room-folder').getBoundingClientRect().top > document.querySelector('#topic').getBoundingClientRect().bottom`)).toBe(true);
  // 카드의 단추는 칸 밖으로 나가지 않는다.
  expect(await p.evaluate(`[...document.querySelectorAll('#cards .card button')].every((b) => b.getBoundingClientRect().right <= b.closest('.card').getBoundingClientRect().right)`)).toBe(true);
  // 사용자가 접어도 카드 칸은 그대로다.
  await p.click('#info-fold');
  await p.waitForSelector('#info[data-folded="true"]');
  expect(await cardsIn(p)).toBe('card-col');
  expect(await infoWidth(p)).toBe(64);
  await p.click('#info-fold');
  await p.waitForSelector('#room-roles');
});

test('좁은 창에서는 카드가 있는 동안 방과 역할 칸이 접은 모습이 되고, 카드는 카드 칸에 그대로 있다', async ({ tauriPage: p }) => {
  await widen(p, 1300);
  await p.waitForSelector('#info[data-folded="true"]');
  expect(await cardsIn(p)).toBe('card-col');
  expect(await cols(p)).toBe(4);
  expect(await p.count('#info-strip li')).toBe(4);
  // 자리 때문에 접힌 것은 사용자가 펼 수 없고, 접어 둔 것으로 남기지도 않는다.
  expect(await p.evaluate(`document.querySelector('#info-fold').disabled`)).toBe(true);
  expect(await p.evaluate(`localStorage.getItem('office.info.folded')`)).toBe('0');
  await unwiden(p);
  await p.waitForSelector('#room-roles');
  expect(await infoWidth(p)).toBe(340);
  expect(await cardsIn(p)).toBe('card-col');
});

test('오피스 화면에는 카드 칸과 역할 칸이 없다. 만든 방을 지운다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#office-mini[data-ready]', 30000);
  await p.click('#office-mini');
  await p.waitForSelector('#office');
  expect(await p.count('#info')).toBe(0);
  expect(await p.evaluate(`Math.round(document.querySelector('#office').getBoundingClientRect().right) === innerWidth`)).toBe(true);
  await p.click('#view-chat');
  await openRoom(p, TOPIC);
  await p.click('#room-delete');
  await p.click('#delete-confirm');
  await p.waitForFunction(`![...document.querySelectorAll('#rooms .room b')].some((b) => b.textContent === ${JSON.stringify(TOPIC)})`);
});
