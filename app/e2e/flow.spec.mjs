import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, setText, createRoom, makeFast, DATA } from './fixtures.mjs';

// R3의 끝났다는 기준: 한 번 말하면 팀장이 만들기에게 넘기고, 만들기가 방의 폴더에 파일을 만들고,
// 다른 AI인 검토가 확인하고, 팀장이 마무리한다. 실제 AI를 부른다(방마다 네 번 안팎, 모두 가벼운 모델과 낮은 추론 수준).
const ASK = 'hello.txt 파일을 하나 만들고 그 안에 "안녕"이라고만 써 줘.';

/** 말하고, 모든 AI가 끝날 때까지 기다린 뒤, 남은 말을 [역할/AI] 순서로 돌려준다. */
async function sayAndWait(p, room, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
  await p.waitForSelector('#live');
  await p.waitForFunction(`!document.querySelector('#live')`, 300000);
  expect(await p.count('#problem')).toBe(0);
  return (await inv(p, 'message_list', { roomId: room.id })).ok.filter((m) => m.author === 'ai');
}

test('클로드와 코덱스: 팀장이 넘기고, 코덱스가 만들고, 클로드가 검토하고, 팀장이 마무리한다', async ({ tauriPage: p }) => {
  test.setTimeout(360000);
  // 둘 다 연결된 뒤에 방을 만든다. 한쪽만 확인됐을 때 만들면 그 AI가 모든 역할을 맡는다.
  await p.waitForSelector('#my-ais [data-ai="codex"][data-status="ok"]', 30000);
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 60000);
  await createRoom(p, '인사 파일', ['claude', 'codex']);
  const room = await makeFast(p, '인사 파일');
  expect(room.roles).toEqual({ lead: 'claude', design: 'claude', build: 'codex', review: 'claude' });

  const said = await sayAndWait(p, room, ASK);
  const who = said.map((m) => `${m.role}/${m.ai}`);
  console.log('흐름:', who.join(' → '));
  expect(who[0]).toBe('lead/claude');
  expect(who).toContain('build/codex');
  expect(who).toContain('review/claude');
  expect(who.at(-1)).toBe('lead/claude');
  expect(who.indexOf('build/codex')).toBeLessThan(who.indexOf('review/claude'));

  // 만들기가 방의 폴더에 실제로 파일을 만들었다.
  expect(fs.readFileSync(path.join(room.folder, 'hello.txt'), 'utf8').trim()).toBe('안녕');
  expect(room.folder.startsWith(path.join(DATA, 'rooms'))).toBe(true);
  // 앱이 읽는 넘기기와 판정은 화면에 남지 않는다.
  const shown = (await p.allTextContents('#log .theirs .bubble')).join('\n');
  expect(shown).not.toMatch(/<\/?(handoff|verdict)/);
  // 팀장은 넘길 때 자기 권한을 까닭으로 말하지 않는다.
  const leads = said.filter((m) => m.role === 'lead').map((m) => m.body).join('\n');
  console.log('팀장:', leads.replace(/\n/g, ' / '));
  expect(leads).not.toMatch(/권한|읽기만|읽기 전용|할 수 없어|수정할 수 없/);
  // 막힌 명령의 거부 문구 원문은 화면에 옮기지 않는다.
  expect(shown).not.toMatch(/This Bash command|requires approval|Operation not permitted|permission denied/i);
  expect(await p.allTextContents('#log .theirs .by')).toEqual(said.map((m) => expect.stringContaining(m.ai === 'codex' ? '코덱스' : '클로드')));
  // 대화의 크기: 클로드는 출력에서, 코덱스는 코덱스가 남긴 기록 파일에서 읽어 적는다.
  const usage = (await inv(p, 'session_usage_list', { roomId: room.id })).ok;
  console.log('크기:', JSON.stringify(usage));
  for (const [ai, role] of [['claude', 'lead'], ['codex', 'build'], ['claude', 'review']]) {
    const u = usage.find((x) => x.ai === ai && x.role === role);
    expect(u.used).toBeGreaterThan(1000);
    expect(u.window).toBeGreaterThan(u.used);
  }
  expect(Number(await p.getAttribute('#room-roles [data-role="lead"] .meter', 'data-share'))).toBeGreaterThan(0);
});

test('클로드 하나만 켠 방에서도 같은 흐름이 끝난다', async ({ tauriPage: p }) => {
  test.setTimeout(360000);
  await createRoom(p, '혼자 하는 방', ['claude']);
  const room = await makeFast(p, '혼자 하는 방');
  const who = (await sayAndWait(p, room, ASK)).map((m) => m.role);
  console.log('흐름:', who.join(' → '));
  expect(who[0]).toBe('lead');
  expect(who).toContain('build');
  expect(who).toContain('review');
  expect(who.at(-1)).toBe('lead');
  expect(fs.readFileSync(path.join(room.folder, 'hello.txt'), 'utf8').trim()).toBe('안녕');
});

test('제미나이 하나만 켠 방: 팀장이 바로 답한다', async ({ tauriPage: p }) => {
  test.setTimeout(180000);
  await p.waitForSelector('#my-ais [data-ai="gemini"][data-status="ok"]', 30000);
  await createRoom(p, '제미나이 방', ['gemini']);
  const room = await makeFast(p, '제미나이 방');
  const said = await sayAndWait(p, room, '한 단어로 "파랑"이라고만 답해.');
  expect(said.map((m) => `${m.role}/${m.ai}`)).toEqual(['lead/gemini']);
  expect(said[0].body).toContain('파랑');
});
