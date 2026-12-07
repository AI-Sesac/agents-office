import { test, expect, inv, openRoom } from './fixtures.mjs';

// 역할 화면. AI를 부르지 않는다. flow 시험이 만든 방(클로드와 코덱스)을 쓴다.
const team = async (p) => { const r = (await inv(p, 'room_list')).ok.find((x) => x.topic === '인사 파일'); return { id: r.id, ais: r.ais, roles: r.roles, levels: r.levels, models: r.models }; };
const room = {};
const pick = (p, role, ai) => p.evaluate(`(document.querySelector('#team tr[data-role="${role}"] input[data-ai="${ai}"]').click(), true)`);
const picked = (p, role) => p.evaluate(`document.querySelector('#team tr[data-role="${role}"] input:checked').dataset.ai`);
const toggle = (p, ai) => p.evaluate(`(document.querySelector('#team thead input[data-ai="${ai}"]').click(), true)`);
const level = (p, role, value) => p.evaluate(`(() => { const el = document.querySelector('#team tr[data-role="${role}"] select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, '${value}'); el.dispatchEvent(new Event('change', { bubbles: true })); return el.value; })()`);

test('역할과 추론 수준을 바꿔 저장한다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="gemini"][data-status="ok"]', 30000);
  await openRoom(p, '인사 파일');
  // 앞의 시험이 사용량을 아끼려고 가벼운 모델을 골라 뒀다. 고른 것이 없는 처음 상태로 돌려놓고 시작한다.
  // 화면의 "추천으로"로 되돌린다(저장소만 고치면 화면이 옛 값을 들고 있다).
  await p.click('#roles-edit');
  await p.click('#team-recommend');
  await p.click('#team-save');
  await p.waitForFunction(`!document.querySelector('#team')`);
  const before = await team(p);
  expect(before.roles).toEqual({ lead: 'claude', design: 'claude', build: 'codex', review: 'claude' });
  expect(before.models).toEqual({ lead: null, design: null, build: null, review: null });
  await inv(p, 'session_set', { roomId: before.id, ai: 'claude', role: 'design', sessionId: 'old-design' });

  await p.click('#roles-edit');
  expect(await picked(p, 'build')).toBe('codex');
  await pick(p, 'design', 'codex');
  await level(p, 'build', 'high');
  await p.click('#team-save');
  await p.waitForFunction(`!document.querySelector('#team')`);

  const after = await team(p);
  expect(after.roles).toEqual({ ...before.roles, design: 'codex' });
  expect(after.levels).toEqual({ ...before.levels, build: 'high' });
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
  await expect(p.locator('#team-notice span')).toHaveText('만들기와 검토가 같은 AI입니다');
  await expect(p.locator('#team-fix')).toHaveText('검토를 클로드로 변경');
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

const CLAUDE_MODELS = ['', 'claude-opus-5-5', 'claude-fable-5-2', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5', 'claude-fable-5-1', 'claude-sonnet-5', 'claude-haiku-4-5'];
const modelOf = (p, role) => p.evaluate(`document.querySelector('#team tr[data-role="${role}"] select[data-model]').value`);
const modelOptions = (p, role) => p.evaluate(`[...document.querySelectorAll('#team tr[data-role="${role}"] select[data-model] option')].map((o) => o.value + '=' + o.textContent)`);
const setModel = (p, role, value) => p.evaluate(`(() => { const el = document.querySelector('#team tr[data-role="${role}"] select[data-model]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, '${value}'); el.dispatchEvent(new Event('change', { bubbles: true })); return el.value; })()`);

test('모델: 처음은 추천이고, 그 AI의 모델 가운데 직접 고를 수 있다', async ({ tauriPage: p }) => {
  await p.click('#roles-edit');
  // 각 AI에 모델 목록을 물어 채운다. 조금 걸린다.
  await p.waitForFunction(`document.querySelectorAll('#team tr[data-role="build"] select[data-model] option').length > 2`, 30000);
  expect(await modelOf(p, 'build')).toBe('');
  const codex = await modelOptions(p, 'build');
  const claude = await modelOptions(p, 'lead');
  console.log('코덱스 모델:', codex.join(' | '));
  console.log('클로드 모델:', claude.join(' | '));
  // 첫 줄은 추천이고 그 AI의 주력 모델 이름이 함께 보인다. 가벼운 줄과 가장 비싼 줄은 추천하지 않는다.
  // 코덱스는 이 계정으로 쓸 수 있는 모델만 나온다. 주력 줄(Sol)을 쓸 수 없는 계정(무료)에서는 쓸 수 있는 것 가운데 첫째가 추천이다.
  const sol = codex.find((o) => /^gpt-[\d.]+-sol=/.test(o));
  if (sol) expect(codex[0]).toMatch(/^=추천: GPT-.*Sol$/);
  else expect(codex[0]).toBe('=추천: ' + codex[1].split('=')[1].split(': ')[0]);
  expect(codex[0]).not.toMatch(/astra/i);
  expect(claude[0]).toBe('=추천: Opus 5.5');
  // 줄마다 최신 판과 바로 앞 판. 모두 정확한 이름이라 판이 고정된다.
  expect(claude.map((o) => o.split('=')[0])).toEqual(CLAUDE_MODELS);
  // 모델마다 어떤 일에 맞는지 한 줄이 붙는다.
  expect(claude.slice(1, 5)).toEqual(['claude-opus-5-5=Opus 5.5: 복잡한 작업과 일상 업무', 'claude-fable-5-2=Fable 5.2: 최고 난도 작업', 'claude-sonnet-5-5=Sonnet 5.5: 단순 작업에 효율적', 'claude-haiku-5-5=Haiku 5.5: 빠른 응답']);
  expect(claude.slice(5)).toEqual(['claude-opus-5=Opus 5: 복잡한 작업과 일상 업무 (이전 세대)', 'claude-fable-5-1=Fable 5.1: 최고 난도 작업 (이전 세대)', 'claude-sonnet-5=Sonnet 5: 단순 작업에 효율적 (이전 세대)', 'claude-haiku-4-5=Haiku 4.5: 빠른 응답 (이전 세대)']);
  // 코덱스의 줄은 계정에 따라 있거나 없다. 있는 줄만 본다.
  const note = (line, want) => { const o = codex.find((x) => line.test(x)); if (o) expect(o).toMatch(want); return !!o; };
  const seen = [
    note(/^gpt-[\d.]+-sol=/, /: 코딩과 일상 업무의 주력$/),
    note(/astra/, /: 복잡한 전문 작업용 최상위 모델( \(이전 세대\))?$/),
    note(/luna/, /: 간단한 작업용, 빠르고 저렴( \(구형\))?$/),
  ];
  expect(seen.some(Boolean)).toBe(true);
  // 추론 수준은 공식 앱과 같은 다섯 단계다.
  expect(await p.evaluate(`[...document.querySelectorAll('#team tr[data-role="lead"] select[data-level] option')].map((o) => o.value + '=' + o.textContent)`)).toEqual(['low=낮음', 'medium=중간', 'high=높음', 'xhigh=매우 높음', 'max=최대']);

  // 직접 고르면 저장된다. 코덱스는 목록의 마지막 모델을 고른다(추천이 아닌 것. 계정에 따라 목록이 다르다).
  const astra = codex.at(-1).split('=')[0];
  expect(astra).not.toBe('');
  await setModel(p, 'build', astra);
  await setModel(p, 'review', 'claude-fable-5-2');
  await p.click('#team-save');
  await p.waitForFunction(`!document.querySelector('#team')`);
  expect((await team(p)).models).toEqual({ lead: null, design: null, build: astra, review: 'claude-fable-5-2' });
  room.astra = astra;
});

test('모델: 역할을 맡은 AI를 바꾸면 고른 모델은 추천으로 돌아간다', async ({ tauriPage: p }) => {
  await p.click('#roles-edit');
  await p.waitForFunction(`document.querySelectorAll('#team tr[data-role="build"] select[data-model] option').length > 2`, 30000);
  expect([await modelOf(p, 'build'), await modelOf(p, 'review')]).toEqual([room.astra, 'claude-fable-5-2']);
  await pick(p, 'build', 'claude');
  expect(await modelOf(p, 'build')).toBe('');
  expect((await modelOptions(p, 'build')).map((o) => o.split('=')[0])).toEqual(CLAUDE_MODELS);
  // 건드리지 않은 역할의 모델은 그대로다.
  expect(await modelOf(p, 'review')).toBe('claude-fable-5-2');
  await p.click('#team-cancel');
  expect((await team(p)).models.build).toBe(room.astra);
});

const levelOf = (p, role) => p.evaluate(`(() => { const el = document.querySelector('#team tr[data-role="${role}"] select[data-level]'); return el.value + (el.disabled ? ':잠김' : ''); })()`);

test('제미나이: 모델마다 추론 수준이 정해져 있어, 추론 수준이 모델을 따라가고 잠긴다', async ({ tauriPage: p }) => {
  await p.click('#roles-edit');
  await p.waitForFunction(`document.querySelectorAll('#team tr[data-role="build"] select[data-model] option').length > 2`, 30000);
  expect(await levelOf(p, 'review')).toBe('high');
  await toggle(p, 'gemini');
  await pick(p, 'review', 'gemini');
  // 추천은 주력 줄에서 그 역할의 추론 수준에 맞는 모델이다. 추론 수준 칸은 잠긴다.
  const options = await modelOptions(p, 'review');
  console.log('제미나이 모델:', options.join(' | '));
  expect(options[0]).toMatch(/^=추천: Gemini .*\(High\)$/);
  expect(options[0]).not.toMatch(/Flash/);
  expect(await levelOf(p, 'review')).toBe('high:잠김');
  // 다른 모델을 고르면 추론 수준이 그 모델의 것으로 바뀐다.
  // 제미나이의 모델 목록은 구글이 정한다(2026-12-01에는 Hydrogen 네 단계뿐이었다). 낮음 단계의 모델 아무것이나 고른다.
  const low = options.map((o) => o.split('=')[0]).find((id) => /-low$/.test(id));
  await setModel(p, 'review', low);
  expect(await levelOf(p, 'review')).toBe('low:잠김');
  expect(options.find((o) => o.startsWith(low + '='))).toMatch(/\(Low\): .+$/);
  // 다른 AI의 줄은 잠기지 않는다. 다른 AI로 돌리면 다시 풀린다.
  expect(await levelOf(p, 'lead')).not.toMatch(/잠김/);
  await pick(p, 'review', 'claude');
  expect(await levelOf(p, 'review')).toBe('low');
  await p.click('#team-cancel');
});

test('추천으로 돌리고 저장하면 처음 구성으로 돌아간다', async ({ tauriPage: p }) => {
  await p.click('#roles-edit');
  await p.click('#team-recommend');
  await p.click('#team-save');
  await p.waitForFunction(`!document.querySelector('#team')`);
  const t = await team(p);
  expect(t.roles).toEqual({ lead: 'claude', design: 'claude', build: 'codex', review: 'claude' });
  expect(t.levels).toEqual({ lead: 'high', design: 'high', build: 'medium', review: 'high' });
  // 직접 고른 모델도 추천으로 돌아간다.
  expect(t.models).toEqual({ lead: null, design: null, build: null, review: null });
});

test('뒤쪽은 꺼진 AI가 맡은 역할을 받지 않는다', async ({ tauriPage: p }) => {
  const t = await team(p);
  expect(await inv(p, 'room_team_set', { roomId: t.id, ais: ['claude'], roles: t.roles, levels: t.levels })).toEqual({ err: 'bad_roles' });
  expect(await inv(p, 'room_team_set', { roomId: t.id, ais: [], roles: t.roles, levels: t.levels })).toEqual({ err: 'no_ai' });
  expect(await inv(p, 'room_team_set', { roomId: 'none', ais: t.ais, roles: t.roles, levels: t.levels })).toEqual({ err: 'no_room' });
  expect((await team(p)).roles).toEqual(t.roles);
});
