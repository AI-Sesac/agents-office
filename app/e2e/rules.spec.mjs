import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, setText, createRoom } from './fixtures.mjs';

// 프로젝트의 지침 파일을 방의 AI들에 맞춘다. 가짜 claude(e2e/fake-slow)로 띄운다(e2e/all.sh). AI를 부르지 않는다.
// 팀장(클로드)만 답하고 코덱스는 불리지 않는다. 방과 폴더는 스스로 만들고 치운다.
const TOPIC = `지침 방 ${Date.now() % 100000}`;
let room;
const say = async (p, text) => {
  await setText(p, '#msg', text);
  await p.click('#send');
  await p.waitForSelector('#live');
  await p.waitForFunction(`!document.querySelector('#live')`, 30000);
};
const notes = (p) => p.evaluate(`[...document.querySelectorAll('#log [data-app-line]')].map((el) => el.textContent)`);

test('폴더에 CLAUDE.md만 있으면 코덱스가 읽는 AGENTS.md를 바로가기로 만들고, 대화에 한 줄로 남긴다', async ({ tauriPage: p }) => {
  for (const ai of ['claude', 'codex']) await p.waitForSelector(`#my-ais [data-ai="${ai}"][data-status="ok"]`, 30000);
  await createRoom(p, TOPIC, ['claude', 'codex']);
  room = (await inv(p, 'room_list')).ok.find((r) => r.topic === TOPIC);
  // 지침 파일이 없으면 아무것도 만들지 않는다.
  await say(p, '안녕');
  expect(await notes(p)).toEqual([]);
  expect(fs.readdirSync(room.folder).filter((f) => f.endsWith('.md'))).toEqual([]);

  fs.writeFileSync(path.join(room.folder, 'CLAUDE.md'), '이 프로젝트의 지침\n');
  await say(p, '다시 안녕');
  expect(await notes(p)).toEqual(['AGENTS.md를 CLAUDE.md의 바로가기로 만들었습니다.']);
  const link = path.join(room.folder, 'AGENTS.md');
  expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
  expect(fs.readlinkSync(link)).toBe('CLAUDE.md');
  expect(fs.readFileSync(link, 'utf8')).toBe('이 프로젝트의 지침\n');
  // 제미나이는 켜지 않았다. GEMINI.md는 만들지 않는다.
  expect(fs.existsSync(path.join(room.folder, 'GEMINI.md'))).toBe(false);
  // 알림은 내 말과 AI의 답 사이에 있고, 말풍선이 아니다.
  expect(await p.evaluate(`(() => { const el = document.querySelector('#log [data-app-line]'); return [el.previousElementSibling.classList.contains('mine'), !!el.querySelector('.bubble'), !!el.querySelector('[data-reply]')]; })()`)).toEqual([true, false, false]);
});

test('한 번 만든 뒤에는 다시 만들지 않고, 방을 다시 열어도 알림은 하나다', async ({ tauriPage: p }) => {
  await say(p, '한 번 더');
  expect(await notes(p)).toEqual(['AGENTS.md를 CLAUDE.md의 바로가기로 만들었습니다.']);
  expect((await inv(p, 'message_list', { roomId: room.id })).ok.filter((m) => m.author === 'app').length).toBe(1);
  // 원본은 그대로다.
  expect(fs.lstatSync(path.join(room.folder, 'CLAUDE.md')).isSymbolicLink()).toBe(false);
  expect(fs.readFileSync(path.join(room.folder, 'CLAUDE.md'), 'utf8')).toBe('이 프로젝트의 지침\n');
});

test('만든 방과 폴더를 치운다', async ({ tauriPage: p }) => {
  expect(await inv(p, 'room_delete', { id: room.id })).toEqual({ ok: null });
  fs.rmSync(room.folder, { recursive: true, force: true });
});
