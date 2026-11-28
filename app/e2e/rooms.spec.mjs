import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, setText, DATA } from './fixtures.mjs';

// 방 만들기, 주제 고치기, 방 전환. 빈 자료에서 시작한다(e2e/all.sh가 비운다).
// 여기서 만든 것이 재시작 뒤에도 남는지는 persist.spec.mjs가 본다.
const TRICKY = '첫째 줄 "따옴표" \'x\'\n둘째 줄 🙂 $HOME `ls` 공백   여러개';
const topics = (p) => p.allTextContents('#rooms .room b');
const folders = () => fs.readdirSync(path.join(DATA, '방')).map((s) => s.normalize('NFC')).sort();

// 방 시험에서는 AI의 답을 기다리지 않는다. 말을 남기고 바로 멈춘다.
async function say(p, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
  await p.click('#stop');
  await p.waitForSelector('#send');
}

async function createRoom(p, topic) {
  await p.click('#new-room');
  await setText(p, '#new-topic', topic);
  await p.click('#new-create');
  await expect(p.locator('#topic')).toHaveText(topic);
}

test('처음에는 방이 없다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#new-room');
  expect(await p.count('#rooms .room')).toBe(0);
  expect(await p.count('#topic')).toBe(0);
});

test('주제가 비어 있으면 만들 수 없다', async ({ tauriPage: p }) => {
  await p.click('#new-room');
  await p.waitForSelector('[data-ai="claude"]:checked');
  expect(await p.isDisabled('#new-create')).toBe(true);
  await setText(p, '#new-topic', '   ');
  expect(await p.isDisabled('#new-create')).toBe(true);
  await p.click('#new-cancel');
  expect(await p.count('#new-topic')).toBe(0);
});

test('방을 만들면 목록과 제목에 뜨고 폴더가 생긴다', async ({ tauriPage: p }) => {
  await p.click('#new-room');
  await p.waitForSelector('[data-ai="claude"]:checked');
  await setText(p, '#new-topic', '가게 홈페이지');
  await expect(p.locator('#new-folder')).toHaveText('가게 홈페이지');
  expect(await p.count('.sheet .roles li')).toBe(4);
  await p.click('#new-create');

  await expect(p.locator('#topic')).toHaveText('가게 홈페이지');
  expect(await topics(p)).toEqual(['가게 홈페이지']);
  expect(await p.count('#room-roles .roles li')).toBe(4);
  expect(folders()).toEqual(['가게 홈페이지']);
});

test('주제를 고친다. 폴더는 그대로다', async ({ tauriPage: p }) => {
  await p.click('#topic-edit');
  expect(await p.inputValue('#topic-input')).toBe('가게 홈페이지');
  await setText(p, '#topic-input', '  우리 가게   홈페이지 ');
  await p.click('#topic-save');
  await expect(p.locator('#topic')).toHaveText('우리 가게 홈페이지');
  expect(await topics(p)).toEqual(['우리 가게 홈페이지']);
  expect(folders()).toEqual(['가게 홈페이지']);
});

test('고치다 취소하면 바뀌지 않는다', async ({ tauriPage: p }) => {
  await p.click('#topic-edit');
  await setText(p, '#topic-input', '버릴 이름');
  await p.click('#topic-cancel');
  await expect(p.locator('#topic')).toHaveText('우리 가게 홈페이지');
});

// 이 방의 팀장은 로그인 안 된 AI가 아니므로 실제로 답한다. 답은 chat.spec.mjs가 본다. 여기서는 멈춰 두고 내 말만 본다.
test('말을 하면 손실 없이 남는다', async ({ tauriPage: p }) => {
  await say(p, TRICKY);
  await expect(p.locator('#log .mine .bubble')).toHaveText(TRICKY);
  expect(await p.inputValue('#msg')).toBe('');
  await expect(p.locator('#rooms .room small')).toHaveText(TRICKY);
});

test('방을 바꾸면 그 방의 대화가 보인다', async ({ tauriPage: p }) => {
  await createRoom(p, '여행 계획');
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
  await createRoom(p, '여행 계획');
  expect(await topics(p)).toEqual(['여행 계획', '여행 계획', '우리 가게 홈페이지']);
  expect(folders()).toEqual(['가게 홈페이지', '여행 계획', '여행 계획 2']);
});

test('뒤쪽은 빈 역할과 꺼진 AI가 맡은 역할을 받지 않는다', async ({ tauriPage: p }) => {
  const levels = { lead: 'deep', design: 'deep', build: 'normal', review: 'deep' };
  const roles = { lead: 'claude', design: 'claude', build: 'claude', review: 'claude' };
  const room = { id: 'bad', topic: '잘못된 방', folder: path.join(DATA, '방', '잘못된 방'), createdAt: 't', ais: ['claude'], roles, levels };
  expect(await inv(p, 'room_create', { room: { ...room, roles: { lead: 'claude', design: 'claude', build: 'claude' } } })).toEqual({ err: 'bad_roles' });
  expect(await inv(p, 'room_create', { room: { ...room, roles: { ...roles, build: 'codex' } } })).toEqual({ err: 'bad_roles' });
  expect(await inv(p, 'room_create', { room: { ...room, levels: { ...levels, lead: 'max' } } })).toEqual({ err: 'bad_levels' });
  expect(await inv(p, 'room_create', { room: { ...room, topic: ' ' } })).toEqual({ err: 'empty_topic' });
  expect(await inv(p, 'room_set_topic', { id: 'none', topic: '없는 방' })).toEqual({ err: 'no_room' });
  expect((await inv(p, 'room_list')).ok.length).toBe(3);
  expect(folders()).not.toContain('잘못된 방');
});
