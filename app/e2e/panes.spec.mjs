import { test, expect, inv, createRoom, openRoom } from './fixtures.mjs';

// 대화 화면의 칸: 카드 칸은 카드가 있고 자리가 날 때만 생기고, 방과 역할 칸은 접을 수 있다. AI를 부르지 않는다. 방은 스스로 만들고 지운다.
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
  await p.evaluate(`(localStorage.removeItem('office.info.folded'), true)`);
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

test('카드가 생기면: 자리가 없으면 역할 아래에, 자리가 나면 방과 역할 칸의 왼쪽에 카드 칸이 생긴다', async ({ tauriPage: p }) => {
  const c = { id: crypto.randomUUID(), roomId: room.id, kind: 'run', summary: '시험을 돌릴까요?', detail: 'echo 1', status: 'pending', result: null, createdAt: new Date().toISOString(), decidedAt: null };
  expect(await inv(p, 'confirm_add', { confirm: c })).toEqual({ ok: null });
  // 다른 방에 다녀와야 카드를 다시 읽는다.
  await p.evaluate(`([...document.querySelectorAll('#rooms .room')].find((el) => el.dataset.room !== ${JSON.stringify(room.id)})?.click(), true)`);
  await openRoom(p, TOPIC);
  await p.waitForSelector('#cards .card');
  // 시험 창(1440)에서는 대화 칸에 480이 남지 않는다.
  expect(await cardsIn(p)).toBe('info');
  expect(await cols(p)).toBe(3);
  // 넓은 창: 카드 칸이 따로 생기고, 방과 역할 칸은 오른쪽 끝에 그대로다.
  await widen(p, 1600);
  await p.waitForSelector('#card-col');
  expect(await cardsIn(p)).toBe('card-col');
  expect(await cols(p)).toBe(4);
  expect(await infoWidth(p)).toBe(340);
  expect(await p.evaluate(`document.querySelector('#card-col').nextElementSibling.id`)).toBe('info');
  expect(await p.count('#cards')).toBe(1);
  await unwiden(p);
  await p.waitForFunction(`!document.querySelector('#card-col')`);
  expect(await cardsIn(p)).toBe('info');
});

test('방과 역할 칸을 접으면 좁은 창에서도 카드 칸이 생겨 카드가 가려지지 않는다', async ({ tauriPage: p }) => {
  await p.click('#info-fold');
  await p.waitForSelector('#card-col #cards .card');
  expect(await cols(p)).toBe(4);
  expect(await infoWidth(p)).toBe(64);
  // 카드를 닫으면 카드 칸도 사라진다.
  await p.click('#info-fold');
  await p.waitForFunction(`!document.querySelector('#card-col')`);
  expect(await cardsIn(p)).toBe('info');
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
