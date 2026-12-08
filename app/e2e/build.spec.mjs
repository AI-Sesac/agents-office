import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test, expect, inv, setText, createRoom, makeFast, openRoom } from './fixtures.mjs';

// 설계와 만들기의 규율. 실제 AI를 부른다(모두 가벼운 모델과 낮은 추론 수준, 아홉 번 안팎).
// 1) 버그 신고: 팀장은 묻지 않고 넘기고, 만들기는 이 버그에서 실패하는 시험을 남기고 고친다.
// 2) 합의안 승인: 설계가 시험 지점과 조각을 정하고, 만들기가 시험과 함께 만든다.

const PKG = JSON.stringify({ name: 'calc', private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2) + '\n';
const BUGGY = 'export function add(a, b) {\n  return a - b;\n}\n\nexport function sub(a, b) {\n  return a - b;\n}\n';
/** 폴더에서 node --test를 돌려 통과하면 true. */
const passes = (dir) => {
  try { execFileSync('node', ['--test'], { cwd: dir, stdio: 'pipe', timeout: 60000 }); return true; } catch { return false; }
};
async function waitIdle(p) {
  await p.waitForSelector('#live');
  await p.waitForFunction(`!document.querySelector('#live')`, 400000);
  expect(await p.count('#problem')).toBe(0);
}
const said = async (p, room) => (await inv(p, 'message_list', { roomId: room.id })).ok.filter((m) => m.author === 'ai');

test('버그 신고: 팀장은 바로 넘기고, 만들기는 이 버그에서 실패하는 시험을 남기고 고친다', async ({ tauriPage: p }) => {
  test.setTimeout(480000);
  await p.waitForSelector('#my-ais [data-ai="codex"][data-status="ok"]', 30000);
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 60000);
  await createRoom(p, '계산기', ['claude', 'codex']);
  const room = await makeFast(p, '계산기');
  fs.mkdirSync(room.folder, { recursive: true });
  fs.writeFileSync(path.join(room.folder, 'package.json'), PKG);
  fs.writeFileSync(path.join(room.folder, 'calc.js'), BUGGY);
  fs.writeFileSync(path.join(room.folder, 'calc.test.js'), "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { sub } from './calc.js';\n\ntest('sub', () => assert.equal(sub(5, 3), 2));\n");
  expect(passes(room.folder)).toBe(true);

  await setText(p, '#msg', 'add(2, 3)이 5가 아니라 -1을 돌려줍니다. 고쳐 주세요.');
  await p.click('#send');
  await waitIdle(p);
  const all = await said(p, room);
  console.log('흐름:', all.map((m) => `${m.role}/${m.ai}`).join(' → '));
  console.log('만들기:', all.filter((m) => m.role === 'build').map((m) => m.body).join('\n---\n'));
  expect(all[0].role).toBe('lead');
  expect(all.map((m) => m.role)).toContain('build');

  // 고쳤고, 시험이 통과한다.
  expect(passes(room.folder)).toBe(true);
  // 남긴 시험은 이 버그에서 실패한다: 원래의 calc.js로 되돌린 사본에서 돌리면 실패해야 한다.
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'office-regress-'));
  fs.cpSync(room.folder, copy, { recursive: true, filter: (src) => !src.includes(`${path.sep}node_modules`) });
  fs.writeFileSync(path.join(copy, 'calc.js'), BUGGY);
  const red = passes(copy);
  fs.rmSync(copy, { recursive: true, force: true });
  expect(red).toBe(false);
});

test('합의안 승인: 설계가 시험 지점과 조각을 정하고, 만들기가 시험과 함께 만든다', async ({ tauriPage: p }) => {
  test.setTimeout(600000);
  await createRoom(p, '문자열 도구', ['claude', 'codex']);
  const room = await makeFast(p, '문자열 도구');
  fs.mkdirSync(room.folder, { recursive: true });
  fs.writeFileSync(path.join(room.folder, 'package.json'), PKG.replace('"calc"', '"text"'));
  const brief = [
    '목표: 문자열 도구 모듈을 만든다.',
    '지금 상태: package.json만 있다. 시험은 npm test(node --test)로 돈다.',
    '바라는 결과: text.js에 reverse(s)(글자 순서를 뒤집는다)와 count(s, ch)(글자 ch가 몇 번 나오는지 센다)를 내보낸다.',
    '완료 기준:',
    "- reverse('가나다')는 '다나가'다.",
    "- count('banana', 'a')는 3이다.",
    '- npm test가 통과한다.',
    '하지 않을 것:',
    '- 다른 함수, package.json의 변경',
  ].join('\n');
  const card = { id: `plan-${Date.now()}`, roomId: room.id, kind: 'plan', summary: '이대로 진행할까요?', detail: brief, createdAt: new Date().toISOString() };
  expect(await inv(p, 'confirm_add', { confirm: card })).toEqual({ ok: null });
  // 화면이 카드를 다시 읽게 방을 다시 연다.
  await openRoom(p, '계산기');
  await openRoom(p, '문자열 도구');
  await p.waitForSelector(`[data-card="${card.id}"]`);
  await p.click(`[data-card="${card.id}"] [data-approve]`);
  await waitIdle(p);

  const all = await said(p, room);
  console.log('흐름:', all.map((m) => `${m.role}/${m.ai}`).join(' → '));
  const design = all[0];
  console.log('설계:\n' + design.body);
  expect(design.role).toBe('design');
  expect(design.body).toMatch(/시험 지점/);
  expect(design.body).toMatch(/조각/);
  // 설계 뒤에 앱이 합의안과 설계를 만들기에게 건넸고, 검토까지 갔다.
  const roles = all.map((m) => m.role);
  expect(roles[1]).toBe('build');
  expect(roles).toContain('build');
  expect(roles).toContain('review');
  expect(roles.at(-1)).toBe('lead');

  const mod = await import(path.join(room.folder, 'text.js') + `?t=${Date.now()}`);
  expect(mod.reverse('가나다')).toBe('다나가');
  expect(mod.count('banana', 'a')).toBe(3);
  // 시험을 함께 만들었고 통과한다.
  const tests = fs.readdirSync(room.folder, { recursive: true }).filter((f) => /\.test\.m?js$|^test[\\/]/.test(String(f)));
  console.log('시험 파일:', tests.join(', '));
  expect(tests.length).toBeGreaterThan(0);
  expect(passes(room.folder)).toBe(true);
  expect(await inv(p, 'confirm_list', { roomId: room.id })).toEqual({ ok: [] });
});
