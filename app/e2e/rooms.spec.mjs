import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, setText, createRoom, DATA, aiReady, openSections } from './fixtures.mjs';

// 방 만들기, 주제 고치기, 방 전환. 빈 자료에서 시작한다(e2e/all.sh가 비운다).
// 여기서 만든 것이 재시작 뒤에도 남는지는 persist.spec.mjs가 본다.
const TRICKY = '첫째 줄 "따옴표" \'x\'\n둘째 줄 🙂 $HOME `ls` 공백   여러개';
const topics = (p) => p.allTextContents('#rooms .room b');
const folders = () => fs.readdirSync(path.join(DATA, 'rooms')).map((s) => s.normalize('NFC')).sort();

// 방 시험에서는 AI의 답을 기다리지 않는다. 말을 남기고 바로 멈춘다.
async function say(p, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
  await p.click('#stop');
  await p.waitForSelector('#send');
}

test('처음에는 방이 없다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#new-room');
  expect(await p.count('#rooms .room')).toBe(0);
  expect(await p.count('#topic')).toBe(0);
});

test('주제가 비어 있으면 만들 수 없다', async ({ tauriPage: p }) => {
  await p.click('#new-room');
  await aiReady(p);
  expect(await p.isDisabled('#new-create')).toBe(true);
  await setText(p, '#new-topic', '   ');
  expect(await p.isDisabled('#new-create')).toBe(true);
  await p.click('#new-cancel');
  expect(await p.count('#new-topic')).toBe(0);
});

test('폴더 경로에 한글이 있으면 만들 수 없다', async ({ tauriPage: p }) => {
  await p.click('#new-room');
  await aiReady(p);
  await setText(p, '#new-topic', '가게');
  expect(await p.inputValue('#new-folder-name')).toBe('room');
  expect(await p.count('#new-folder-error')).toBe(0);
  await setText(p, '#new-folder-name', '가게');
  await expect(p.locator('#new-folder-error')).toHaveText('폴더 경로에는 한글을 쓸 수 없습니다.');
  expect(await p.isDisabled('#new-create')).toBe(true);
  await setText(p, '#new-folder-name', 'shop');
  expect(await p.count('#new-folder-error')).toBe(0);
  expect((await p.textContent('#new-folder')).endsWith('/rooms/shop')).toBe(true);
  expect(await p.isDisabled('#new-create')).toBe(false);
  await p.click('#new-cancel');
});

test('방을 만들면 목록과 제목에 뜨고 폴더가 생긴다', async ({ tauriPage: p }) => {
  await p.click('#new-room');
  await aiReady(p);
  await setText(p, '#new-topic', '가게 홈페이지');
  // 방이 어디에 생기는지 경로가 그대로 보인다. 홈 폴더는 ~로 줄인다.
  const shown = (await p.textContent('#new-folder')).normalize('NFC');
  expect(shown.startsWith('~/')).toBe(true);
  // 주제에 한글이 있으면 폴더 이름은 room으로 잡힌다.
  expect(shown.endsWith('/rooms/room')).toBe(true);
  expect(await p.count('.sheet .roles li')).toBe(4);
  // 메시지 시험에서 쓰는 팀장은 e2e의 가짜 클로드로 바꿔 실행할 수 있다.
  await p.evaluate(`document.querySelectorAll('.sheet [data-ai]:checked:not([data-ai="claude"])').forEach(el => el.click())`);
  await p.click('#new-create');

  await expect(p.locator('#topic')).toHaveText('가게 홈페이지');
  await openSections(p);
  expect(await topics(p)).toEqual(['가게 홈페이지']);
  expect(await p.count('#room-roles .roles li')).toBe(4);
  // 역할마다 모델과 추론 수준이 한 줄로 보인다.
  // 모델 목록은 각 AI에 물어 오므로 잠깐 뒤에 채워진다. 그 전에는 추론 수준만 보인다.
  await p.waitForFunction(`[...document.querySelectorAll('#room-roles .detail')].every((el) => /^.+ \\((낮음|중간|높음|매우 높음|최대)\\)$/.test(el.textContent))`, 30000);
  const details = await p.allTextContents('#room-roles .detail');
  expect(details.length).toBe(4);
  expect(details[0].endsWith(' (높음)')).toBe(true);
  expect(details[2].endsWith(' (중간)')).toBe(true);
  // 이름 끝의 영어 추론 표시는 떼고 우리말로만 적는다.
  expect(details.some((d) => /\((High|Medium|Low|XHigh)\)/.test(d))).toBe(false);
  expect(folders()).toEqual(['room']);
});

test('주제를 고친다. 폴더는 그대로다', async ({ tauriPage: p }) => {
  await p.click('#topic-edit');
  expect(await p.inputValue('#topic-input')).toBe('가게 홈페이지');
  await setText(p, '#topic-input', '  우리 가게   홈페이지 ');
  await p.click('#topic-save');
  await expect(p.locator('#topic')).toHaveText('우리 가게 홈페이지');
  expect(await topics(p)).toEqual(['우리 가게 홈페이지']);
  expect(folders()).toEqual(['room']);
});

test('고치다 취소하면 바뀌지 않는다', async ({ tauriPage: p }) => {
  await p.click('#topic-edit');
  await setText(p, '#topic-input', '버릴 이름');
  await p.click('#topic-cancel');
  await expect(p.locator('#topic')).toHaveText('우리 가게 홈페이지');
});

test('주제를 고치는 동안에도 방 머리의 높이가 같다. 대화 칸이 좁아 두 줄일 때도', async ({ tauriPage: p }) => {
  const tall = () => p.evaluate(`Math.round(document.querySelector('.head').getBoundingClientRect().height)`);
  const both = async () => {
    const view = await tall();
    await p.click('#topic-edit');
    await p.waitForSelector('#topic-input');
    const edit = await tall();
    await p.click('#topic-cancel');
    await p.waitForSelector('#topic');
    return [view, edit, await tall()];
  };
  const wide = await both();
  expect(wide[1]).toBe(wide[0]);
  expect(wide[2]).toBe(wide[0]);
  // 대화 칸을 좁히면 방 머리가 두 줄이 된다.
  const [width, height] = await p.evaluate('[innerWidth, innerHeight]');
  const resize = (width) => inv(p, 'e2e_window', { action: 'size', width, height });
  try {
    expect(await resize(1100)).toEqual({ ok: true });
    await p.waitForSelector('main.chat[data-head-wrap]');
    const narrow = await both();
    expect(narrow[1]).toBe(narrow[0]);
    expect(narrow[2]).toBe(narrow[0]);
  } finally {
    await resize(width);
  }
  await p.waitForFunction(`Math.round(document.querySelector('.head').getBoundingClientRect().height) === ${wide[0]}`);
});

// 답은 chat.spec.mjs가 본다. 여기서는 바로 멈추고 내 말만 본다.
test('말을 하면 손실 없이 남는다', async ({ tauriPage: p }) => {
  await say(p, TRICKY);
  await expect(p.locator('#log .mine .bubble')).toHaveText(TRICKY);
  expect(await p.inputValue('#msg')).toBe('');
  // 방 목록의 둘째 줄은 미리 보기다. 굵게나 코드 표시(**, `)는 떼고 보여 준다.
  await expect(p.locator('#rooms .room small')).toHaveText(TRICKY.replaceAll('`', ''));
});

test('방을 바꾸면 그 방의 대화가 보인다', async ({ tauriPage: p }) => {
  await createRoom(p, '여행 계획', ['claude']);
  expect(await topics(p)).toEqual(['여행 계획', '우리 가게 홈페이지']);
  expect(await p.count('#log .bubble')).toBe(0);
  await say(p, '제주 2박 3일');
  await expect(p.locator('#log .mine .bubble')).toHaveText('제주 2박 3일');

  await p.locator('#rooms .room').nth(1).click();
  await expect(p.locator('#topic')).toHaveText('우리 가게 홈페이지');
  await expect(p.locator('#log .mine .bubble')).toHaveText(TRICKY);
  expect(await p.getAttribute('#rooms li:nth-child(2) .room', 'aria-current')).toBe('true');
});

test('주제가 같은 방은 폴더가 겹치지 않는다', async ({ tauriPage: p }) => {
  await createRoom(p, '여행 계획', ['claude']);
  expect(await topics(p)).toEqual(['여행 계획', '여행 계획', '우리 가게 홈페이지']);
  // 주제에 한글이 있으면 모두 room이고, 겹치면 뒤에 2, 3이 붙는다.
  expect(folders()).toEqual(['room', 'room 2', 'room 3']);
});

test('뒤쪽은 빈 역할과 꺼진 AI가 맡은 역할을 받지 않는다', async ({ tauriPage: p }) => {
  const levels = { lead: 'high', design: 'high', build: 'medium', review: 'high' };
  const roles = { lead: 'claude', design: 'claude', build: 'claude', review: 'claude' };
  const room = { id: 'bad', topic: '잘못된 방', folder: path.join(DATA, 'rooms', 'bad'), createdAt: 't', ais: ['claude'], roles, levels };
  expect(await inv(p, 'room_create', { room: { ...room, roles: { lead: 'claude', design: 'claude', build: 'claude' } } })).toEqual({ err: 'bad_roles' });
  expect(await inv(p, 'room_create', { room: { ...room, roles: { ...roles, build: 'codex' } } })).toEqual({ err: 'bad_roles' });
  expect(await inv(p, 'room_create', { room: { ...room, levels: { ...levels, lead: 'ultra' } } })).toEqual({ err: 'bad_levels' });
  expect(await inv(p, 'room_create', { room: { ...room, topic: ' ' } })).toEqual({ err: 'empty_topic' });
  expect(await inv(p, 'room_set_topic', { id: 'none', topic: '없는 방' })).toEqual({ err: 'no_room' });
  expect((await inv(p, 'room_list')).ok.length).toBe(3);
  expect(folders()).not.toContain('bad');
});

test('입력창은 글이 길면 안에서 스크롤되고, 스크롤 막대가 보인다', async ({ tauriPage: p }) => {
  const size = () => p.evaluate(`(() => { const el = document.querySelector('#msg'); return [el.clientHeight, el.scrollHeight, getComputedStyle(el).overflowY, getComputedStyle(el, '::-webkit-scrollbar').width]; })()`);
  // 짧은 글에서는 넘치지 않는다.
  await setText(p, '#msg', '짧은 글');
  const [h1, s1] = await size();
  expect(s1).toBe(h1);
  expect(h1).toBeLessThan(40);
  // 몇 줄이면 그만큼 커진다.
  await setText(p, '#msg', '하나\n둘\n셋');
  const [h3, s3] = await size();
  expect(h3).toBeGreaterThan(h1 * 2.5);
  expect(s3).toBe(h3);
  // 길어지면 정해진 높이까지만 커지고 그 뒤로는 안에서 스크롤된다. 막대의 자리가 잡힌다.
  await setText(p, '#msg', Array.from({ length: 40 }, (_, i) => `${i + 1}번째 줄`).join('\n'));
  const [h2, s2, overflow, bar] = await size();
  expect(h2).toBe(200);
  expect(s2).toBeGreaterThan(h2);
  expect([overflow, bar]).toEqual(['auto', '12px']);
  // 대화 영역과 같은 막대를 쓴다.
  expect(await p.evaluate(`getComputedStyle(document.querySelector('#log'), '::-webkit-scrollbar').width`)).toBe('12px');
  // 화면 모양을 그림으로 남긴다. 바뀐 직후에 찍으면 바뀌기 전 모습이 찍힌다.
  await new Promise((r) => setTimeout(r, 500));
  await p.screenshot({ path: 'e2e/shot-composer.png' });
  await setText(p, '#msg', '');
});
