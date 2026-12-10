import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, setText, createRoom, openRoom } from './fixtures.mjs';

// 방 관리: 최근에 말한 순서, 폴더 열기, 지우기. AI의 답은 기다리지 않는다(말을 남기고 바로 멈춘다).
const topics = (p) => p.allTextContents('#rooms .room b');
async function say(p, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
  await p.click('#stop');
  await p.waitForSelector('#send');
}
let room;

test('방금 말한 방이 목록의 맨 위로 온다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  await createRoom(p, '지울 방', ['claude']);
  await createRoom(p, '남길 방', ['claude']);
  expect((await topics(p)).slice(0, 2)).toEqual(['남길 방', '지울 방']);
  await openRoom(p, '지울 방');
  await say(p, '이 방은 곧 지운다');
  await p.waitForFunction(`document.querySelector('#rooms .room b').textContent === '지울 방'`);
  expect((await topics(p)).slice(0, 2)).toEqual(['지울 방', '남길 방']);
  // 지금 보는 방은 그대로다. 목록의 자리만 바뀐다.
  await expect(p.locator('#topic')).toHaveText('지울 방');
  expect(await p.getAttribute('#rooms li:nth-child(1) .room', 'aria-current')).toBe('true');
  room = (await inv(p, 'room_list')).ok.find((r) => r.topic === '지울 방');
});

test('폴더 버튼은 그 방의 폴더를 연다', async ({ tauriPage: p }) => {
  await expect(p.locator('#room-folder')).toHaveText('폴더');
  // 시험에서는 창을 띄우지 않고 어느 폴더를 열지만 본다.
  expect(await inv(p, 'room_open_folder', { id: room.id })).toEqual({ ok: room.folder });
  expect(fs.statSync(room.folder).isDirectory()).toBe(true);
  expect(await inv(p, 'room_open_folder', { id: 'none' })).toEqual({ err: 'no_room' });
});

test('지우기 전에 묻고, 취소하면 그대로다', async ({ tauriPage: p }) => {
  fs.writeFileSync(path.join(room.folder, '만든 것.txt'), 'AI가 만든 파일');
  await inv(p, 'session_set', { roomId: room.id, ai: 'claude', role: 'lead', sessionId: 'sid' });
  await expect(p.locator('#room-delete')).toHaveText('삭제');
  await p.click('#room-delete');
  await expect(p.locator('#delete-title')).toHaveText('방 삭제');
  await expect(p.locator('#delete-title + p > strong')).toHaveText('지울 방');
  await expect(p.locator('#delete-confirm')).toHaveText('삭제');
  await expect(p.locator('#delete-effect')).toHaveText('대화는 삭제되고, 폴더와 파일은 유지됩니다.');
  await p.click('#delete-cancel');
  await p.waitForFunction(`!document.querySelector('#delete-title')`);
  expect(await topics(p)).toContain('지울 방');
  expect((await inv(p, 'message_list', { roomId: room.id })).ok.length).toBe(1);
});

test('지우면 대화와 팀 구성이 지워지고, 폴더와 파일은 남는다', async ({ tauriPage: p }) => {
  await p.click('#room-delete');
  await p.click('#delete-confirm');
  await p.waitForFunction(`!document.querySelector('#delete-title')`);
  expect(await topics(p)).not.toContain('지울 방');
  // 남은 방 가운데 맨 위의 것이 열린다.
  await expect(p.locator('#topic')).toHaveText('남길 방');
  expect((await inv(p, 'room_list')).ok.some((r) => r.id === room.id)).toBe(false);
  expect((await inv(p, 'message_list', { roomId: room.id })).ok).toEqual([]);
  expect((await inv(p, 'session_get', { roomId: room.id, ai: 'claude', role: 'lead' })).ok).toBeNull();
  expect((await inv(p, 'confirm_list', { roomId: room.id })).ok).toEqual([]);
  // 폴더와 그 안의 파일은 그대로다.
  expect(fs.readFileSync(path.join(room.folder, '만든 것.txt'), 'utf8')).toBe('AI가 만든 파일');
  expect(await inv(p, 'room_delete', { id: room.id })).toEqual({ err: 'no_room' });
});

test('같은 주제로 방을 다시 만들면 남아 있던 폴더를 그대로 쓴다', async ({ tauriPage: p }) => {
  await createRoom(p, '지울 방', ['claude']);
  const again = (await inv(p, 'room_list')).ok.find((r) => r.topic === '지울 방');
  expect(again.folder).toBe(room.folder);
  expect(again.id).not.toBe(room.id);
  expect(fs.existsSync(path.join(again.folder, '만든 것.txt'))).toBe(true);
  // 대화는 새로 시작한다.
  expect(await p.count('#log .bubble')).toBe(0);
});

test('방 목록의 오른쪽 버튼 메뉴로 다른 방을 지우면, 보던 방에 그대로 있는다', async ({ tauriPage: p }) => {
  const keep = (await inv(p, 'room_list')).ok.find((r) => r.topic === '남길 방');
  const menu = async () => {
    await p.evaluate(`(document.querySelector('#rooms [data-room="${keep.id}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 300 })), true)`);
    await p.waitForSelector('#menu');
    expect(await p.allTextContents('#menu button')).toEqual(['방 아이디 복사', '삭제']);
    await p.evaluate(`([...document.querySelectorAll('#menu button')].find((b) => b.textContent === '삭제').click(), true)`);
    // 방 머리의 삭제와 같은 창이 누른 방의 이름으로 뜬다.
    await expect(p.locator('#delete-title')).toHaveText('방 삭제');
    await expect(p.locator('#delete-title + p > strong')).toHaveText('남길 방');
    await expect(p.locator('#delete-effect')).toHaveText('대화는 삭제되고, 폴더와 파일은 유지됩니다.');
  };
  await menu();
  await p.click('#delete-cancel');
  await p.waitForFunction(`!document.querySelector('#delete-title')`);
  expect(await topics(p)).toContain('남길 방');
  await menu();
  await p.click('#delete-confirm');
  await p.waitForFunction(`!document.querySelector('#delete-title')`);
  expect(await topics(p)).not.toContain('남길 방');
  expect((await inv(p, 'room_list')).ok.some((r) => r.id === keep.id)).toBe(false);
  // 보던 방은 그대로다.
  await expect(p.locator('#topic')).toHaveText('지울 방');
  expect(fs.existsSync(keep.folder)).toBe(true);
});
