import { test, expect, inv, setText, aiReady, openSections, keepSize, shortcut } from './fixtures.mjs';
import { inspectEnglish, resize, setTextSize } from './en-check.mjs';

// 새 방 창에서 역할 바꾸기. 처음에는 추천이 채워져 있고, 바꾸기를 누르면 역할 창과 같은 표로 고친다. AI를 부르지 않는다.
const picked = (p, role) => p.evaluate(`document.querySelector('#new-team tr[data-role="${role}"] input:checked').dataset.ai`);
const pick = (p, role, ai) => p.evaluate(`(document.querySelector('#new-team tr[data-role="${role}"] input[data-ai="${ai}"]').click(), true)`);
const level = (p, role, value) => p.evaluate(`(() => { const el = document.querySelector('#new-team tr[data-role="${role}"] select[data-level]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, '${value}'); el.dispatchEvent(new Event('change', { bubbles: true })); return el.value; })()`);
const onlyAis = (p, ais) => p.evaluate(`document.querySelectorAll('.sheet .checks [data-ai]').forEach((el) => { if (el.checked !== ${JSON.stringify(ais)}.includes(el.dataset.ai)) el.click(); })`);

test('새 방 창에는 추천 역할이 모델과 추론 수준과 함께 보이고, 바꾸기로 고칠 수 있다', async ({ tauriPage: p }) => {
  for (const ai of ['claude', 'codex']) await p.waitForSelector(`#my-ais [data-ai="${ai}"][data-status="ok"]`, 30000);
  await p.click('#new-room');
  await aiReady(p);
  await onlyAis(p, ['claude', 'codex']);
  // 처음에는 추천: 클로드 팀장, 설계, 검토와 코덱스 만들기.
  await p.waitForFunction(`document.querySelector('.sheet [data-role="build"] .who')?.textContent.includes('코덱스')`);
  expect(await p.evaluate(`[...document.querySelectorAll('.sheet .roles li')].map((li) => li.dataset.role + ':' + li.querySelector('small').textContent)`)).toEqual(
    // 모델 이름은 모델 목록을 읽은 뒤에 붙는다. 추론 수준은 바로 보인다.
    expect.arrayContaining([expect.stringMatching(/^lead:.*높음\)?$/), expect.stringMatching(/^build:.*중간\)?$/)]));
  // 창의 너비는 그대로다. 고치기 전에는 왼쪽 칸(방의 정보)이 넓고, 표로 고칠 때만 왼쪽이 좁아진다.
  const wide = () => p.evaluate(`[document.querySelector('.sheet'), document.querySelector('#new-topic'), document.querySelector('#new-roles')].map((el) => Math.round(el.getBoundingClientRect().width))`);
  const before = await wide();
  expect(before[0]).toBe(1280);
  expect(before[1]).toBeGreaterThan(700);
  expect(before[2]).toBe(380);
  await p.click('#new-roles-edit');
  await p.waitForSelector('#new-team');
  expect(await picked(p, 'build')).toBe('codex');
  const [sheetWidth, infoWidth, rolesWidth] = await wide();
  expect([sheetWidth, infoWidth]).toEqual([1280, 400]);
  expect(rolesWidth).toBeGreaterThan(before[2]);
  // 새 방 창에서는 AI를 위에서 고른다. 표의 칸 머리에는 체크가 없다.
  expect(await p.count('#new-team thead input')).toBe(0);
  await pick(p, 'build', 'claude');
  // 만들기와 검토가 같은 AI면 알려 준다.
  await p.waitForSelector('#new-team-notice');
  await level(p, 'design', 'xhigh');
  // 완료를 누르면 고친 것을 그대로 둔 채 목록으로 돌아가고, 다시 바꾸기로 들어갈 수 있다.
  await p.click('#new-roles-done');
  await p.waitForFunction(`!document.querySelector('#new-team')`);
  expect(await wide()).toEqual(before);
  await p.waitForFunction(`document.querySelector('.sheet [data-role="build"] .who')?.textContent.includes('클로드')`);
  expect(await p.evaluate(`document.querySelector('.sheet [data-role="design"] small').textContent`)).toMatch(/매우 높음\)?$/);
  await p.click('#new-roles-edit');
  await p.waitForSelector('#new-team');
  expect(await picked(p, 'build')).toBe('claude');
  // 창 위로 화면의 다른 것이 올라오지 않는다: 창 안의 어느 자리를 짚어도 창의 것이다(대화 맵이 역할 위로 올라온 적이 있다).
  expect(await p.evaluate(`(() => { const r = document.querySelector('.sheet').getBoundingClientRect(); const pts = []; for (let x = r.left + 20; x < r.right; x += 40) for (let y = r.top + 20; y < r.bottom; y += 40) pts.push([x, y]); return pts.every(([x, y]) => document.elementFromPoint(x, y)?.closest('.sheet')); })()`)).toBe(true);
  // 두 칸 사이에 줄이 있다.
  expect(await p.evaluate(`getComputedStyle(document.querySelector('#new-roles')).borderLeftWidth`)).toBe('1px');
  await setText(p, '#new-topic', '역할 고른 방');
  await p.click('#new-create');
  await expect(p.locator('#topic')).toHaveText('역할 고른 방');
  await openSections(p);
  const room = (await inv(p, 'room_list')).ok.find((r) => r.topic === '역할 고른 방');
  expect(room.roles).toEqual({ lead: 'claude', design: 'claude', build: 'claude', review: 'claude' });
  expect(room.levels.design).toBe('xhigh');
  expect(room.levels.build).toBe('medium');
});

test('켠 AI를 바꾸면 역할은 다시 추천으로 맞춘다', async ({ tauriPage: p }) => {
  await p.click('#new-room');
  await aiReady(p);
  await onlyAis(p, ['claude', 'codex']);
  await p.click('#new-roles-edit');
  await p.waitForSelector('#new-team');
  await pick(p, 'build', 'claude');
  expect(await picked(p, 'build')).toBe('claude');
  await onlyAis(p, ['claude']);
  await p.waitForFunction(`!document.querySelector('#new-team tr[data-role="build"] input[data-ai="codex"]:not(:disabled)')`);
  await onlyAis(p, ['claude', 'codex']);
  await p.waitForFunction(`document.querySelector('#new-team tr[data-role="build"] input:checked')?.dataset.ai === 'codex'`);
  await p.click('#new-cancel');
});

test('1:1도 역할이 있다: 팀장 하나를 그 AI가 맡고, 바꾸기로 추론 수준과 모델을 고른다', async ({ tauriPage: p }) => {
  const TOPIC = '혼자 묻는 새 방';
  for (const r of (await inv(p, 'room_list')).ok.filter((x) => x.topic === TOPIC)) await inv(p, 'room_delete', { id: r.id });
  await p.click('#new-room');
  await aiReady(p);
  await p.click('#new-mode-solo');
  await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="claude"]').click(), true)`);
  // 팀과 같은 두 칸이고, 오른쪽에는 팀장 한 줄만 있다.
  await p.waitForSelector('#new-roles');
  expect(await p.evaluate(`[...document.querySelectorAll('#new-roles .roles li')].map((li) => li.dataset.role + ':' + li.querySelector('.role').textContent + ':' + li.querySelector('.who').textContent)`)).toEqual(['lead:팀장:클로드']);
  await p.waitForFunction(`/높음\\)?$/.test(document.querySelector('#new-roles .detail').textContent)`);
  expect(await p.evaluate(`Math.round(document.querySelector('.sheet').getBoundingClientRect().width)`)).toBe(1280);
  expect(await p.evaluate(`getComputedStyle(document.querySelector('#new-roles')).borderLeftWidth`)).toBe('1px');
  // 바꾸기: 추론 수준을 낮추면 줄의 글이 따라 바뀐다. 완료로 돌아가도 남는다.
  await p.click('#new-roles-edit');
  await p.waitForSelector('#new-solo-level');
  await p.evaluate(`(() => { const el = document.querySelector('#new-solo-level'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, 'low'); el.dispatchEvent(new Event('change', { bubbles: true })); return el.value; })()`);
  await p.waitForFunction(`/낮음\\)?$/.test(document.querySelector('#new-roles .detail').textContent)`);
  await p.click('#new-roles-done');
  await p.waitForFunction(`!document.querySelector('#new-solo-level')`);
  expect(await p.evaluate(`document.querySelector('#new-roles .detail').textContent`)).toMatch(/낮음\)?$/);
  // AI를 바꾸면 그 AI가 팀장이 된다.
  await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="codex"]').click(), true)`);
  await p.waitForFunction(`document.querySelector('#new-roles .who').textContent === '코덱스'`);
  await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="claude"]').click(), true)`);
  await setText(p, '#new-topic', TOPIC);
  await p.click('#new-create');
  await expect(p.locator('#topic')).toHaveText(TOPIC);
  await openSections(p);
  const room = (await inv(p, 'room_list')).ok.find((r) => r.topic === TOPIC);
  expect(room.mode).toBe('solo');
  expect(room.ais).toEqual(['claude']);
  expect(room.roles.lead).toBe('claude');
  expect(room.levels).toEqual({ lead: 'low', design: 'low', build: 'low', review: 'low' });
  await expect(p.locator('#room-solo .detail')).toHaveText(/낮음\)$/);
  // 만든 방의 오른쪽 칸도 같은 모양이다: 역할, 팀장 한 줄.
  await expect(p.locator('#room-solo h2')).toHaveText('역할');
  expect(await p.evaluate(`[...document.querySelectorAll('#room-solo .roles li')].map((li) => li.dataset.role + ':' + li.querySelector('.role').textContent + ':' + li.querySelector('.who').textContent)`)).toEqual(['lead:팀장:클로드']);
  // 옆으로 접어도 띠에 팀장의 그림 하나가 남는다.
  const was = await p.evaluate(`document.querySelector('#info').hasAttribute('data-rail')`);
  if (!was) await p.click('#info-side');
  await p.waitForSelector('#info-rail');
  expect(await p.evaluate(`[...document.querySelectorAll('#info-rail li')].map((li) => li.dataset.role + ':' + !!li.querySelector('svg'))`)).toEqual(['lead:true']);
  if (!was) await p.click('#info-side');
  await p.waitForSelector('#room-solo');
  expect(await inv(p, 'room_delete', { id: room.id })).toEqual({ ok: null });
});

test('한국어 새 방의 역할 표에 잘린 글이나 가로 스크롤이 없다', async ({ tauriPage: p }) => {
  const restoreSize = await keepSize(p);
  await shortcut(p, 'Digit0', '0');
  const initialSize = await p.evaluate('[innerWidth, innerHeight]');
  try {
    await p.click('#new-room');
    await p.click('#new-mode-team');
    await p.waitForFunction("document.querySelectorAll('.sheet .checks input:checked').length === 3", 30000);
    await p.click('#new-roles-edit');
    await p.waitForFunction("document.querySelector('#new-team [data-role=review] select[data-model]')?.selectedOptions[0]?.textContent.startsWith('추천: Gemini')", 30000);
    for (const [width, height] of [[1440, 900], [1100, 640]]) {
      await shortcut(p, 'Digit0', '0');
      await resize(p, width, height);
      for (const percent of [100, 115, 125]) {
        await setTextSize(p, width, percent);
        await p.evaluate("document.querySelector('#new-team').scrollIntoView({ block: 'center' })");
        const issues = await inspectEnglish(p, `shot-ko-new-roles-${width}-${percent}.png`, {
          scope: '.sheet.new-team.editing', checkHangul: false,
        });
        expect.soft(issues, `${width} ${percent}%\n${issues.join('\n')}`).toEqual([]);
      }
    }
  } finally {
    if (await p.count('#new-cancel')) await p.click('#new-cancel');
    await shortcut(p, 'Digit0', '0');
    await resize(p, ...initialSize);
    await restoreSize();
  }
});
