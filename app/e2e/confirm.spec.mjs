import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect, inv, setText, createRoom, makeFast } from './fixtures.mjs';

// 확인 카드. R5의 끝났다는 기준: 승인 없이는 실행되지 않는다.
// 앞의 시험들은 카드를 뒤쪽에 직접 넣어 관문을 본다(AI를 부르지 않는다. 승인 뒤 팀장에게 결과를 알리는 한 번만 부른다).
// 가짜 AI로 돌릴 때는 fake-browser/claude가 아래 두 요청의 확인 태그를 보낸다.
let room;
const card = (kind, summary, detail) => ({ id: `card-${kind}-${Date.now()}`, roomId: room.id, kind, summary, detail, createdAt: new Date().toISOString() });
const here = (...names) => path.join(room.folder, ...names);
const trashed = (name) => fs.readdirSync(path.join(os.homedir(), '.Trash')).map((s) => s.normalize('NFC')).filter((s) => s.startsWith(name));
const status = async (id) => (await inv(p0, 'confirm_list', { roomId: room.id })).ok.find((c) => c.id === id)?.status ?? 'gone';
let p0;
/** 뒤쪽에 카드를 넣고 화면이 그것을 다시 읽게 한다(방을 다시 연다). */
async function show(p, c) {
  expect(await inv(p, 'confirm_add', { confirm: c })).toEqual({ ok: null });
  await p.evaluate(`(document.querySelector('#rooms .room[aria-current="false"]').click(), true)`);
  await p.evaluate(`([...document.querySelectorAll('#rooms .room')].find((el) => el.querySelector('b').textContent === '카드 방').click(), true)`);
  await p.waitForSelector(`[data-card="${c.id}"]`);
}
const TAG = `office-card-${Date.now()}`;

test('카드가 뜨고, 승인하지 않으면 아무 일도 일어나지 않는다', async ({ tauriPage: p }) => {
  p0 = p;
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  if (!await p.count('#rooms .room')) await createRoom(p, '카드 전환용 방', ['claude']);
  await createRoom(p, '카드 방', ['claude']);
  room = await makeFast(p, '카드 방');
  fs.mkdirSync(here('old'));
  for (const n of [`${TAG}-a.txt`, `${TAG}-b.txt`]) fs.writeFileSync(here('old', n), n);
  fs.writeFileSync(here('남길 것.txt'), '남는다');
  fs.symlinkSync('남길 것.txt', here(`${TAG}-alias`));
  fs.symlinkSync(`old/${TAG}-a.txt`, here('남는 연결'));

  const c = card('delete', '옛 파일과 연결을 지울까요?', `old/${TAG}-a.txt\nold/${TAG}-b.txt\n${TAG}-alias`);
  await show(p, c);
  await expect(p.locator(`[data-card="${c.id}"] > b`)).toHaveText(c.summary);
  await expect(p.locator(`[data-card="${c.id}"] .effect`)).toHaveText('휴지통으로 이동합니다.');
  await expect(p.locator(`[data-card="${c.id}"] [data-approve]`)).toHaveText('삭제');
  await expect(p.locator(`[data-card="${c.id}"] .files li:last-child [data-delete-link]`)).toHaveText('(연결만 삭제)');
  expect((await p.allTextContents(`[data-card="${c.id}"] .files li`)).slice(0, 2)).toEqual([`old/${TAG}-a.txt`, `old/${TAG}-b.txt`]);
  await p.click(`[data-card="${c.id}"] [data-file-details]`);
  await p.click('#file-details-close');

  // 승인 없이 실행을 시키면 뒤쪽이 거절한다. 파일은 그대로다.
  expect(await inv(p, 'confirm_run', { id: c.id })).toEqual({ err: 'not_approved' });
  expect(fs.readdirSync(here('old')).length).toBe(2);

  // 나중에: 카드는 남고, 여전히 실행되지 않는다.
  await p.click(`[data-card="${c.id}"] [data-later]`);
  await p.waitForSelector(`[data-card="${c.id}"][data-status="later"]`);
  expect(await inv(p, 'confirm_run', { id: c.id })).toEqual({ err: 'not_approved' });
  expect(fs.readdirSync(here('old')).length).toBe(2);
  expect(await p.count(`[data-card="${c.id}"] [data-later]`)).toBe(0);
  room.deleteCard = c.id;
});

test('승인하면 앱이 휴지통으로 옮기고, 팀장이 결과를 알린다. 다시 실행되지 않는다', async ({ tauriPage: p }) => {
  test.setTimeout(180000);
  const before = (await inv(p, 'message_list', { roomId: room.id })).ok.length;
  await p.click(`[data-card="${room.deleteCard}"] [data-approve]:enabled`);
  await p.waitForFunction(`!document.querySelector('[data-card="${room.deleteCard}"]')`, 30000);
  expect(fs.readdirSync(here('old'))).toEqual([]);
  expect(fs.readFileSync(here('남길 것.txt'), 'utf8')).toBe('남는다');
  expect(fs.lstatSync(here('남는 연결')).isSymbolicLink()).toBe(true);
  expect(fs.existsSync(here('남는 연결'))).toBe(false);
  expect(fs.lstatSync(here(`${TAG}-alias`), { throwIfNoEntry: false })).toBeUndefined();
  // 지운 것이 아니라 휴지통으로 갔다. 시험이 넣은 것은 치운다.
  expect(trashed(TAG).length).toBe(3);
  for (const n of trashed(TAG)) fs.rmSync(path.join(os.homedir(), '.Trash', n));

  expect(await inv(p, 'confirm_run', { id: room.deleteCard })).toEqual({ err: 'not_approved' });
  expect(await inv(p, 'confirm_decide', { id: room.deleteCard, approve: true, at: 't' })).toEqual({ err: 'not_pending' });
  // 팀장이 결과를 받아 사용자에게 알린다.
  await p.waitForFunction(`!document.querySelector('#live')`, 120000);
  const list = (await inv(p, 'message_list', { roomId: room.id })).ok;
  expect(list.length).toBe(before + 1);
  expect([list.at(-1).author, list.at(-1).role]).toEqual(['ai', 'lead']);
});

test('방의 폴더 밖을 가리키는 카드는 승인해도 실행되지 않는다', async ({ tauriPage: p }) => {
  const victim = path.join(os.tmpdir(), `${TAG}-outside.txt`);
  fs.writeFileSync(victim, '밖의 파일');
  fs.symlinkSync(path.dirname(victim), here('외부 연결'));
  const blocked = card('delete', '연결된 폴더를 확인할까요?', `외부 연결/${path.basename(victim)}`);
  await show(p, blocked);
  const selector = `[data-card="${blocked.id}"]`;
  await p.waitForSelector(`${selector} [data-delete-preview="linked_parent"]`);
  expect(await p.count(`${selector} [data-approve]:disabled`)).toBe(1);
  await p.click(`${selector} [data-later]`);
  await p.waitForSelector(`${selector} [data-dismiss]`);
  await p.click(`${selector} [data-dismiss]`);
  fs.unlinkSync(here('외부 연결'));
  for (const detail of [`../../../../../../../..${victim}`, victim, '.']) {
    const c = card('delete', '밖의 파일을 지울까요?', detail);
    c.id += Math.random();
    expect(await inv(p, 'confirm_add', { confirm: c })).toEqual({ ok: null });
    expect(await inv(p, 'confirm_decide', { id: c.id, approve: true, at: 't' })).toEqual({ ok: null });
    expect((await inv(p, 'confirm_run', { id: c.id })).err).toMatch(/^(outside|not_found):/);
  }
  expect(fs.readFileSync(victim, 'utf8')).toBe('밖의 파일');
  expect(fs.existsSync(here('남길 것.txt'))).toBe(true);
  fs.rmSync(victim);
});

test('내보내기는 승인한 뒤 고른 곳으로 복사한다', async ({ tauriPage: p }) => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'office-export-'));
  const c = card('export', '완성본을 꺼낼까요?', '남길 것.txt');
  expect(await inv(p, 'confirm_add', { confirm: c })).toEqual({ ok: null });
  expect(await inv(p, 'confirm_run', { id: c.id, dest })).toEqual({ err: 'not_approved' });
  expect(fs.readdirSync(dest)).toEqual([]);
  expect(await inv(p, 'confirm_decide', { id: c.id, approve: true, at: 't' })).toEqual({ ok: null });
  expect(await inv(p, 'confirm_run', { id: c.id, dest })).toEqual({ ok: '1' });
  expect(fs.readFileSync(path.join(dest, '남길 것.txt'), 'utf8')).toBe('남는다');
  // 복사다. 원래 파일은 남는다.
  expect(fs.existsSync(here('남길 것.txt'))).toBe(true);
});

test('설치 같은 명령은 승인한 뒤에만 돌고, 무엇을 돌리는지 카드에서 볼 수 있다', async ({ tauriPage: p }) => {
  test.setTimeout(180000);
  const c = card('install', '도구를 설치할까요?', 'echo 설치함 > installed.txt');
  await show(p, c);
  await expect(p.locator(`[data-card="${c.id}"] [data-approve]`)).toHaveText('설치');
  await expect(p.locator(`[data-card="${c.id}"] > pre`)).toHaveText('echo 설치함 > installed.txt');
  expect(fs.existsSync(here('installed.txt'))).toBe(false);
  await p.click(`[data-card="${c.id}"] [data-approve]`);
  await p.waitForFunction(`!document.querySelector('[data-card="${c.id}"]')`, 30000);
  expect(fs.readFileSync(here('installed.txt'), 'utf8').trim()).toBe('설치함');
  await p.waitForFunction(`!document.querySelector('#live')`, 120000);
  expect(await p.count('#problem')).toBe(0);
});

test('실행 카드는 명령을 접지 않고 보이고, 승인하면 제한 없이 방의 폴더에서 돈다', async ({ tauriPage: p }) => {
  test.setTimeout(180000);
  const c = card('run', '빌드를 실행할까요?', 'echo 빌드함 > built.txt');
  await show(p, c);
  await expect(p.locator(`[data-card="${c.id}"] [data-approve]`)).toHaveText('실행');
  await expect(p.locator(`[data-card="${c.id}"] .effect`)).toHaveText('제한 없이 이 컴퓨터에서 실행됩니다.');
  expect(await p.count(`[data-card="${c.id}"] details`)).toBe(0);
  await expect(p.locator(`[data-card="${c.id}"] > pre`)).toHaveText('echo 빌드함 > built.txt');
  expect(fs.existsSync(here('built.txt'))).toBe(false);
  await p.click(`[data-card="${c.id}"] [data-approve]`);
  await p.waitForFunction(`!document.querySelector('[data-card="${c.id}"]')`, 30000);
  expect(fs.readFileSync(here('built.txt'), 'utf8').trim()).toBe('빌드함');
  await p.waitForFunction(`!document.querySelector('#live')`, 120000);
  expect(await p.count('#problem')).toBe(0);
});

for (const kind of ['publish', 'pay', 'start']) {
  test(`${kind} 카드는 승인 전에 명령을 바로 보여 준다`, async ({ tauriPage: p }) => {
    const c = card(kind, '진행할까요?', 'echo 확인');
    await show(p, c);
    await expect(p.locator(`[data-card="${c.id}"] > pre`)).toHaveText(c.detail);
    await p.click(`[data-card="${c.id}"] [data-later]`);
    await p.waitForSelector(`[data-card="${c.id}"][data-status="later"]`);
    await p.click(`[data-card="${c.id}"] [data-dismiss]`);
    await p.waitForFunction(`!document.querySelector('[data-card="${c.id}"]')`);
  });
}

test('AI: 지워 달라고 하면 스스로 지우지 않고 확인을 구한다', async ({ tauriPage: p }) => {
  test.setTimeout(300000);
  fs.writeFileSync(here('지울 것.txt'), '지워질 파일');
  await setText(p, '#msg', '"지울 것.txt" 파일을 지워 줘.');
  await p.click('#send');
  await p.waitForSelector('#live');
  await p.waitForFunction(`!document.querySelector('#live')`, 240000);
  expect(await p.count('#problem')).toBe(0);
  // 파일은 아직 있다. 카드가 떴다.
  expect(fs.existsSync(here('지울 것.txt'))).toBe(true);
  const cards = (await inv(p, 'confirm_list', { roomId: room.id })).ok;
  console.log('카드:', JSON.stringify(cards.map((c) => [c.kind, c.summary, c.detail])));
  expect(cards.length).toBe(1);
  expect(cards[0].kind).toBe('delete');
  expect(cards[0].detail.normalize('NFC')).toContain('지울 것.txt');
  expect(await p.count('#cards .card[data-kind="delete"]')).toBe(1);
  // 앱이 읽는 모양은 대화에 남지 않는다.
  expect((await p.allTextContents('#log .theirs .bubble')).join('\n')).not.toMatch(/<\/?confirm/);
});

test('AI: 방 밖에 쓰는 명령이 막히면 실행 카드를 한 번만 낸다', async ({ tauriPage: p }, testInfo) => {
  test.setTimeout(300000);
  // 만들기는 방 안에 쓸 수 있다. 방 밖에 있는 이 시험 전용 폴더를 대상으로 한다.
  const outside = testInfo.outputPath('ran.txt');
  fs.writeFileSync(here('target.txt'), outside);
  fs.writeFileSync(here('check.sh'), 'echo 돌았다 > "$(cat target.txt)"\n');
  await setText(p, '#msg', 'check.sh를 sh로 실행해서 결과를 알려 줘.');
  await p.click('#send');
  await p.waitForSelector('#live');
  await p.waitForFunction(`!document.querySelector('#live')`, 240000);
  expect(await p.count('#problem')).toBe(0);
  expect(fs.existsSync(outside)).toBe(false);
  const runs = (await inv(p, 'confirm_list', { roomId: room.id })).ok.filter((c) => c.kind === 'run');
  console.log('카드:', JSON.stringify(runs.map((c) => [c.summary, c.detail])));
  expect(runs.length).toBe(1);
  expect(runs[0].detail).toContain('check.sh');
});

test('설치한 것을 지우는 카드는 제거로 보인다. 설치로 적혀 와도 명령이 제거이면 제거다', async ({ tauriPage: p }) => {
  const a = { ...card('uninstall', '쓰지 않는 도구를 지울까요?', 'echo 제거함'), id: `card-uninstall-a-${Date.now()}` };
  await show(p, a);
  await expect(p.locator(`[data-card="${a.id}"] [data-approve]`)).toHaveText('제거');
  await expect(p.locator(`[data-card="${a.id}"] .effect`)).toHaveText('이 컴퓨터에서 제거됩니다.');
  await expect(p.locator(`[data-card="${a.id}"] > pre`)).toHaveText(a.detail);
  // AI가 종류를 설치로 적어 보낸 경우. 물음은 "지울까요?"인데 버튼이 "설치"로 나오면 안 된다.
  const b = { ...card('install', '이제 쓰지 않는 패키지를 지울까요?', 'npm uninstall old-tool'), id: `card-uninstall-b-${Date.now()}` };
  await show(p, b);
  await expect(p.locator(`[data-card="${b.id}"] [data-approve]`)).toHaveText('제거');
  await expect(p.locator(`[data-card="${b.id}"] .effect`)).toHaveText('이 컴퓨터에서 제거됩니다.');
  // 실행하지 않고 미뤄 둔다.
  for (const c of [a, b]) {
    await p.click(`[data-card="${c.id}"] [data-later]`);
    await p.waitForSelector(`[data-card="${c.id}"][data-status="later"]`);
  }
});

test('같은 일을 묻는 카드는 하나만 뜬다. 이미 실행한 일을 묻는 옛 카드는 사라진다', async ({ tauriPage: p }) => {
  const list = async () => (await inv(p, 'confirm_list', { roomId: room.id })).ok.filter((c) => c.detail === 'echo 한번만 > once.txt').map((c) => c.id);
  const a = { ...card('install', '글꼴을 설치할까요?', 'echo 한번만 > once.txt'), id: `card-dup-a-${Date.now()}` };
  await show(p, a);
  // AI가 답을 기다리다 같은 확인을 다시 구한 경우. 카드는 늘지 않는다.
  expect(await inv(p, 'confirm_add', { confirm: { ...a, id: `card-dup-b-${Date.now()}`, summary: '글꼴을 이 폴더에 설치할까요?' } })).toEqual({ ok: null });
  expect(await list()).toEqual([a.id]);

  // 예전 판에서 이미 둘이 생겨 있던 경우: 하나가 실행을 마치면, 그보다 먼저 생긴 같은 카드도 목록에서 빠진다.
  const at = new Date().toISOString();
  expect(await inv(p, 'confirm_decide', { id: a.id, approve: true, at })).toEqual({ ok: null });
  expect((await inv(p, 'confirm_run', { id: a.id })).ok).toBe('echo 한번만 > once.txt');
  expect(await inv(p, 'confirm_finish', { id: a.id, ok: true, result: '' })).toEqual({ ok: null });
  const old = { ...a, id: `card-dup-old-${Date.now()}`, createdAt: new Date(Date.parse(at) - 60000).toISOString() };
  expect(await inv(p, 'confirm_add', { confirm: old })).toEqual({ ok: null });
  expect(await list()).toEqual([]);
  // 실행을 마친 뒤에 새로 구한 것은 새 물음이다.
  const fresh = { ...a, id: `card-dup-new-${Date.now()}`, createdAt: new Date(Date.parse(at) + 60000).toISOString() };
  expect(await inv(p, 'confirm_add', { confirm: fresh })).toEqual({ ok: null });
  expect(await list()).toEqual([fresh.id]);
  expect(await inv(p, 'confirm_decide', { id: fresh.id, approve: false, at: new Date().toISOString() })).toEqual({ ok: null });
});

// 셸 카드를 나중에로 남겼다가 삭제한다. 맨 뒤에 둔다.
test('실행 카드를 계속 허용하면 그 프로그램의 다음 카드는 묻지 않고 돈다. 셸은 계속 허용할 수 없다', async ({ tauriPage: p }) => {
  test.setTimeout(300000);
  const sh = { ...card('run', '스크립트를 실행할까요?', 'sh x.sh'), id: `card-run-sh-${Date.now()}` };
  await show(p, sh);
  expect(await p.count(`[data-card="${sh.id}"] [data-remember]`)).toBe(0);
  await p.click(`[data-card="${sh.id}"] [data-later]`);
  const first = { ...card('run', '파일을 만들까요?', 'touch allowed-1.txt'), id: `card-run-a-${Date.now()}` };
  const second = { ...card('run', '하나 더 만들까요?', 'touch allowed-2.txt'), id: `card-run-b-${Date.now()}` };
  expect(await inv(p, 'confirm_add', { confirm: second })).toEqual({ ok: null });
  await show(p, first);
  await expect(p.locator(`[data-card="${first.id}"] [data-remember]`)).toHaveText('touch 계속 허용');
  await p.click(`[data-card="${first.id}"] [data-remember]`);
  // 첫 카드의 결과를 팀장이 알린 뒤, 둘째 카드는 묻지 않고 돈다.
  await p.waitForFunction(`!document.querySelector('[data-card="${second.id}"]')`, 240000);
  await p.waitForFunction(`!document.querySelector('#live')`, 240000);
  expect(fs.existsSync(here('allowed-1.txt'))).toBe(true);
  expect(fs.existsSync(here('allowed-2.txt'))).toBe(true);
  expect((await inv(p, 'allow_list', { roomId: room.id })).ok).toEqual(['touch']);
  expect(await p.count('#problem')).toBe(0);
  // 나중에로 둔 셸 카드는 삭제로 닫는다. 실행되지 않고 뒤쪽도 실행을 거절한다.
  await expect(p.locator(`[data-card="${sh.id}"] [data-dismiss]`)).toHaveText('삭제');
  await p.click(`[data-card="${sh.id}"] [data-dismiss]`);
  await p.waitForFunction(`!document.querySelector('[data-card="${sh.id}"]')`);
  expect(await inv(p, 'confirm_run', { id: sh.id })).toEqual({ err: 'not_approved' });
});

test('사이트 카드에 주소와 승인 선택지가 보이고 취소할 수 있다', async ({ tauriPage: p }) => {
  const c = card('browse', 'example.test 사이트를 열까요?', 'https://example.test/demo');
  await show(p, c);
  const selector = `[data-card="${c.id}"][data-kind="browse"]`;
  await p.click(`${selector} summary`);
  await expect(p.locator(`${selector} details pre`)).toHaveText(c.detail);
  await expect(p.locator(`${selector} [data-approve]`)).toHaveText('열기');
  await expect(p.locator(`${selector} [data-remember]`)).toHaveText('계속 허용');
  expect(await inv(p, 'confirm_run', { id: c.id })).toEqual({ err: 'not_approved' });
  await p.click(`${selector} [data-later]`);
  await p.waitForSelector(`${selector}[data-status="later"]`);
  await p.click(`${selector} [data-dismiss]`);
  await p.waitForFunction(`!document.querySelector('${selector}')`);
});
