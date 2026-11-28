import { test, expect, inv, openRoom } from './fixtures.mjs';

// 역할 화면. AI를 부르지 않는다. flow 시험이 만든 방(클로드와 코덱스)을 쓴다.
const team = async (p) => { const r = (await inv(p, 'room_list')).ok.find((x) => x.topic === '인사 파일'); return { id: r.id, ais: r.ais, roles: r.roles, levels: r.levels }; };
const pick = (p, role, ai) => p.evaluate(`(document.querySelector('#team tr[data-role="${role}"] input[data-ai="${ai}"]').click(), true)`);
const picked = (p, role) => p.evaluate(`document.querySelector('#team tr[data-role="${role}"] input:checked').dataset.ai`);
const toggle = (p, ai) => p.evaluate(`(document.querySelector('#team thead input[data-ai="${ai}"]').click(), true)`);
const level = (p, role, value) => p.evaluate(`(() => { const el = document.querySelector('#team tr[data-role="${role}"] select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, '${value}'); el.dispatchEvent(new Event('change', { bubbles: true })); return el.value; })()`);

test('역할과 생각 깊이를 바꿔 저장한다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="gemini"][data-status="ok"]', 30000);
  await openRoom(p, '인사 파일');
  const before = await team(p);
  expect(before.roles).toEqual({ lead: 'claude', design: 'claude', build: 'codex', review: 'claude' });
  await inv(p, 'session_set', { roomId: before.id, ai: 'claude', role: 'design', sessionId: 'old-design' });

  await p.click('#roles-edit');
  expect(await picked(p, 'build')).toBe('codex');
  await pick(p, 'design', 'codex');
  await level(p, 'build', 'deep');
  await p.click('#team-save');
  await p.waitForFunction(`!document.querySelector('#team')`);

  const after = await team(p);
  expect(after.roles).toEqual({ ...before.roles, design: 'codex' });
  expect(after.levels).toEqual({ ...before.levels, build: 'deep' });
  // 화면의 역할 목록도 바뀐다.
  await expect(p.locator('#room-roles li[data-role="design"] .who')).toHaveText('코덱스');
  // AI가 바뀐 역할은 새 대화로 시작한다. 그대로인 역할의 대화는 남는다.
  expect((await inv(p, 'session_get', { roomId: before.id, ai: 'claude', role: 'design' })).ok).toBeNull();
  expect((await inv(p, 'session_get', { roomId: before.id, ai: 'claude', role: 'lead' })).ok).toBeTruthy();
});

test('만들기와 검토가 같은 AI면 알려 주고, 한 번 눌러 고친다', async ({ tauriPage: p }) => {
  await p.click('#roles-edit');
  expect(await p.count('#team-notice')).toBe(0);
  await pick(p, 'review', 'codex');
  await expect(p.locator('#team-notice span')).toHaveText('만들기와 검토가 같아요');
  await expect(p.locator('#team-fix')).toHaveText('검토를 클로드에게');
  await p.click('#team-fix');
  expect(await picked(p, 'review')).toBe('claude');
  expect(await p.count('#team-notice')).toBe(0);
  await p.click('#team-cancel');
});

test('AI를 끄면 맡던 역할이 남은 AI로 옮겨가고, 마지막 하나는 끌 수 없다', async ({ tauriPage: p }) => {
  await p.click('#roles-edit');
  await toggle(p, 'codex');
  for (const role of ['lead', 'design', 'build', 'review']) expect(await picked(p, role)).toBe('claude');
  expect(await p.isDisabled('#team tr[data-role="build"] input[data-ai="codex"]')).toBe(true);
  expect(await p.isDisabled('#team thead input[data-ai="claude"]')).toBe(true);
  // 다른 AI를 켜고 추천으로 돌리면 만들기와 검토가 갈린다.
  await toggle(p, 'gemini');
  await p.click('#team-recommend');
  expect(await picked(p, 'review')).toBe('gemini');
  expect(await picked(p, 'build')).toBe('claude');
  await p.click('#team-cancel');
  // 취소했으므로 저장된 것은 그대로다.
  expect((await team(p)).ais).toEqual(['claude', 'codex']);
});

test('추천으로 돌리고 저장하면 처음 구성으로 돌아간다', async ({ tauriPage: p }) => {
  await p.click('#roles-edit');
  await p.click('#team-recommend');
  await p.click('#team-save');
  await p.waitForFunction(`!document.querySelector('#team')`);
  const t = await team(p);
  expect(t.roles).toEqual({ lead: 'claude', design: 'claude', build: 'codex', review: 'claude' });
  expect(t.levels).toEqual({ lead: 'deep', design: 'deep', build: 'normal', review: 'deep' });
});

test('뒤쪽은 꺼진 AI가 맡은 역할을 받지 않는다', async ({ tauriPage: p }) => {
  const t = await team(p);
  expect(await inv(p, 'room_team_set', { roomId: t.id, ais: ['claude'], roles: t.roles, levels: t.levels })).toEqual({ err: 'bad_roles' });
  expect(await inv(p, 'room_team_set', { roomId: t.id, ais: [], roles: t.roles, levels: t.levels })).toEqual({ err: 'no_ai' });
  expect(await inv(p, 'room_team_set', { roomId: 'none', ais: t.ais, roles: t.roles, levels: t.levels })).toEqual({ err: 'no_room' });
  expect((await team(p)).roles).toEqual(t.roles);
});
