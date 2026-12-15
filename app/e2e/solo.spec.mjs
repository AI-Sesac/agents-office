import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, setText, aiReady, openSections, makeFast, DATA } from './fixtures.mjs';
import { checkNarrowButtons } from './en-check.mjs';

// 1:1 방: 역할을 나누지 않고 AI 하나와 바로 대화한다. 실제 클로드를 여섯 번 부른다(가벼운 모델과 낮은 추론 수준).
const TOPIC = '혼자 묻는 방';
const find = async (p) => (await inv(p, 'room_list')).ok.find((r) => r.topic === TOPIC);
const aiSaid = async (p, room) => (await inv(p, 'message_list', { roomId: room.id })).ok.filter((m) => m.author === 'ai');
/** 말하고, 답이 끝날 때까지 기다린다. */
async function say(p, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
  await p.waitForSelector('#live');
  const by = await p.textContent('#live .by');
  await p.waitForFunction(`!document.querySelector('#live')`, 180000);
  expect(await p.count('#problem')).toBe(0);
  return by;
}
let room;

test('새 방에서 1:1을 고르면 AI 하나만 고르고, 역할은 팀장 하나다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  await p.click('#new-room');
  await aiReady(p);
  // 기본은 팀이다.
  expect(await p.getAttribute('#new-mode-team', 'aria-pressed')).toBe('true');
  expect(await p.count('.sheet .roles li')).toBe(4);
  await expect(p.locator('#new-mode-solo')).toHaveText('1:1');
  await p.click('#new-mode-solo');
  // 1:1도 역할을 보인다. 팀장 하나이고 고른 AI가 맡는다(2026-12-02부터).
  expect(await p.evaluate(`[...document.querySelectorAll('.sheet .roles li')].map((li) => li.dataset.role)`)).toEqual(['lead']);
  expect(await p.count('.sheet [data-solo-ai]')).toBe(3);
  await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="claude"]').click(), true)`);
  await setText(p, '#new-topic', TOPIC);
  await p.click('#new-create');
  await expect(p.locator('#topic')).toHaveText(TOPIC);
  await openSections(p);

  room = await find(p);
  expect([room.mode, room.ais, room.roles]).toEqual(['solo', ['claude'], { lead: 'claude', design: 'claude', build: 'claude', review: 'claude' }]);
  expect(path.dirname(room.folder)).toBe(path.join(DATA, 'rooms'));
  expect(/^room( \d+)?$/.test(path.basename(room.folder))).toBe(true);
  // 오른쪽에는 역할 목록 대신 그 AI 하나가 보인다.
  expect(await p.count('#room-roles')).toBe(0);
  await expect(p.locator('#room-solo h2')).toHaveText('역할');
  // 1:1 방의 역할은 팀장 하나다.
  expect(await p.evaluate(`[...document.querySelectorAll('#room-solo .roles li')].map((li) => li.dataset.role + ':' + li.querySelector('.role').textContent)`)).toEqual(['lead:팀장']);
  await expect(p.locator('#room-solo .who')).toHaveText('클로드');
  await expect(p.locator('#room-solo .detail')).toHaveText('Opus 5.5 (높음)');
  await expect(p.locator('#to-team')).toHaveText('팀으로');
  // 뒤쪽은 AI가 둘인 1:1 방을 받지 않는다.
  const bad = { ...room, id: 'bad-solo', topic: '잘못된 1:1', folder: path.join(DATA, 'rooms', 'bad-solo'), ais: ['claude', 'codex'] };
  expect(await inv(p, 'room_create', { room: bad })).toEqual({ err: 'bad_mode' });
  await makeFast(p, TOPIC);
});

test('말하면 그 AI가 바로 답한다. 역할 이름이 붙지 않는다', async ({ tauriPage: p }) => {
  const by = await say(p, '한 단어로 "초록"이라고만 답해.');
  expect(by).toContain('클로드');
  expect(by).not.toContain('팀장');
  const said = await aiSaid(p, room);
  expect(said.map((m) => [m.ai, m.role])).toEqual([['claude', null]]);
  expect(said[0].body).toContain('초록');
  expect((await p.allTextContents('#log .theirs .by')).join(' ')).not.toContain('팀장');
  expect(await p.getAttribute('#room-solo li', 'data-state')).toBe('done');
});

test('파일을 만드는 일도 넘기지 않고 직접 한다', async ({ tauriPage: p }) => {
  await say(p, 'note.txt 파일을 만들고 그 안에 "메모"라고만 써 줘.');
  expect(fs.readFileSync(path.join(room.folder, 'note.txt'), 'utf8').trim()).toBe('메모');
  // 한 번 말하면 한 번 답한다. 만들기와 검토가 따로 돌지 않는다.
  expect((await aiSaid(p, room)).length).toBe(2);
});

test('셸 명령과 네트워크를 쓰고, 로그인 정보는 읽지 못한다', async ({ tauriPage: p }) => {
  // 셸이 샌드박스 안에서 열리고 네트워크가 된다. 명령이 막혀 실행 카드로 구하지 않는다.
  fs.writeFileSync(path.join(room.folder, 'check.sh'), 'echo "망 $(curl -s -o /dev/null -m 10 -w %{http_code} https://registry.npmjs.org/)"\nls ~/.ssh >/dev/null 2>&1 && echo "ssh 읽힘" || echo "ssh 막힘"\n');
  await say(p, '셸에서 `sh check.sh`를 실행하고, 출력된 두 줄만 그대로 옮겨 줘.');
  const said = (await aiSaid(p, room)).at(-1).body;
  console.log('답:', said);
  expect(said).toContain('망 200');
  expect(said).toContain('ssh 막힘');
  expect((await inv(p, 'confirm_list', { roomId: room.id })).ok).toEqual([]);
});

test('오피스에는 그 AI의 자리 하나만 있다', async ({ tauriPage: p }) => {
  await p.waitForSelector(`#office-mini[data-ready][data-room="${room.id}"]`, 30000);
  expect(await p.count('#office-mini [data-office-role]')).toBe(1);
  expect(await p.getAttribute('#office-mini [data-office-role]', 'title')).toBe('클로드: 완료');
  await p.waitForSelector('#office-mini[data-ready]', 30000);
  await p.click('#office-mini');
  await p.waitForSelector(`#office[data-ready][data-room="${room.id}"]`, 30000);
  expect(await p.count('#office [data-office-role]')).toBe(1);
  await expect(p.locator('#office [data-office-role]')).toHaveText('클로드완료');
  await p.click('#view-chat');
});

test('AI 화면에서 추론 수준과 모델을 바꾼다', async ({ tauriPage: p }) => {
  await p.click('#roles-edit');
  await p.waitForSelector('#solo-sheet');
  await checkNarrowButtons(p, '#solo-sheet', [['#solo-cancel', 96, 46], ['#solo-save', 96, 46]]);
  await expect(p.locator('#solo-title')).toHaveText('역할');
  expect(await p.evaluate(`document.querySelector('#solo-level').value`)).toBe('low');
  await p.evaluate(`(() => { const el = document.querySelector('#solo-level'); el.value = 'medium'; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await p.click('#solo-save');
  await p.waitForFunction(`!document.querySelector('#solo-sheet')`);
  const now = await find(p);
  expect(Object.values(now.levels)).toEqual(['medium', 'medium', 'medium', 'medium']);
  expect([now.mode, now.ais]).toEqual(['solo', ['claude']]);
  await expect(p.locator('#room-solo .detail')).toHaveText('Sonnet 5.5 (중간)');
  // 같은 AI이므로 이어가던 대화는 그대로다.
  expect((await inv(p, 'session_get', { roomId: room.id, ai: 'claude', role: 'lead' })).ok).toBeTruthy();
});

test('대화 사용량이 보이고, 새 대화를 누르면 인계 노트를 받아 새 대화로 이어간다', async ({ tauriPage: p }) => {
  test.setTimeout(300000);
  const share = Number(await p.getAttribute('#room-solo .meter', 'data-share'));
  expect(share).toBeGreaterThan(0);
  expect(share).toBeLessThan(0.7);
  expect(await p.count('#room-solo .meter .ring')).toBe(1);
  await p.click('#room-solo [data-renew]');
  await p.waitForSelector('#live');
  await p.waitForFunction(`!document.querySelector('#live')`, 180000);
  const note = (await inv(p, 'handover_get', { roomId: room.id, role: 'lead' })).ok;
  console.log('인계 노트:', note?.note.slice(0, 200));
  expect(note.note.length).toBeGreaterThan(0);
  expect((await inv(p, 'session_get', { roomId: room.id, ai: 'claude', role: 'lead' })).ok).toBeNull();
  expect(await p.count('#room-solo .meter .ring')).toBe(0);
  // 인계 노트는 대화에 남지 않는다.
  const before = (await aiSaid(p, room)).length;
  await say(p, '앞에서 "메모"라고 쓴 파일의 이름만 답해.');
  const said = await aiSaid(p, room);
  expect(said.length).toBe(before + 1);
  expect(said.at(-1).body).toContain('note.txt');
  expect(await p.count('#room-solo .meter .ring')).toBe(1);
});

test('팀으로 키우면 역할이 생기고, 팀장이 앞의 대화를 이어받는다', async ({ tauriPage: p }) => {
  test.setTimeout(240000);
  // 취소하면 그대로다.
  await p.click('#to-team');
  await p.waitForSelector('#team');
  await p.click('#team-cancel');
  const before = await find(p);
  expect(before.mode).toBe('solo');
  const { id, ais, roles, levels, models } = before;
  expect(await inv(p, 'session_set', { roomId: id, ai: 'claude', role: 'lead', sessionId: 'before-conversion' })).toEqual({ ok: null });
  const params = { id, ais, roles, levels, models };
  expect(await inv(p, 'room_to_team', { ...params, roles: { ...roles, lead: 'codex' } })).toEqual({ err: 'bad_roles' });
  expect(await find(p)).toEqual(before);
  expect(await inv(p, 'session_get', { roomId: id, ai: 'claude', role: 'lead' })).toEqual({ ok: 'before-conversion' });
  await p.click('#to-team');
  await p.waitForSelector('#team');
  await p.click('#team-save');
  await p.waitForSelector('#room-roles');
  expect(await p.count('#room-solo')).toBe(0);
  expect(await p.count('#room-roles .roles li')).toBe(4);
  const team = await find(p);
  expect(team.mode).toBe('team');
  // 추론 수준은 팀의 추천에서 다시 시작한다. 1:1로 이어가던 대화는 버린다.
  expect(team.levels).toEqual({ lead: 'high', design: 'high', build: 'medium', review: 'high' });
  expect((await inv(p, 'session_get', { roomId: room.id, ai: 'claude', role: 'lead' })).ok).toBeNull();
  // 되돌리는 길은 없다.
  expect(await inv(p, 'room_to_team', params)).toEqual({ err: 'not_solo' });
  expect(await p.count('#office-mini [data-office-role]')).toBe(4);

  // 새로 시작한 팀장이 앞의 대화를 안다(앱이 글로 건넨다).
  await makeFast(p, TOPIC);
  const by = await say(p, '내가 맨 처음에 무슨 낱말로 답하라고 했지? 그 낱말만 답해. 파일은 만들지 마.');
  expect(by).toContain('팀장');
  const last = (await aiSaid(p, room)).at(-1);
  expect(last.role).toBe('lead');
  expect(last.body).toContain('초록');
});
