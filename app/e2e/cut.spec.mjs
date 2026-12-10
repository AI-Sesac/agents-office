import { test, expect, inv, setText, createRoom, openRoom } from './fixtures.mjs';

// 고른 모델이 거절됐을 때와 답이 서버 오류로 끊겼을 때. 가짜 claude(e2e/fake-cut)로 띄운다(e2e/all.sh). AI를 부르지 않는다. 방은 스스로 만들고 지운다.
const TOPIC = '끊김 확인 방';
const KEY = 'office.models.refused';
const leadModels = (p) => p.evaluate(`[...document.querySelectorAll('#team tr[data-role="lead"] select[data-model] option')].map((o) => o.value + '=' + o.textContent)`);
let room;
// 거절된 모델의 기록은 기기에 남는다. 시험이 끝나면 처음 값으로 돌려놓는다.
let refusedWas;

test('고른 모델이 거절되면 다음 모델로 답하고, 어느 모델로 답했는지 알린다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  refusedWas = await p.evaluate(`localStorage.getItem(${JSON.stringify(KEY)})`);
  await p.evaluate(`(localStorage.removeItem(${JSON.stringify(KEY)}), true)`);
  for (const r of (await inv(p, 'room_list')).ok.filter((x) => x.topic === TOPIC)) await inv(p, 'room_delete', { id: r.id });
  // 새 방 창을 열 때 모델 목록을 다시 읽는다. 지운 기록이 반영된다.
  await createRoom(p, TOPIC, ['claude']);
  room = (await inv(p, 'room_list')).ok.find((r) => r.topic === TOPIC);
  // 앞의 시험이 옆 칸을 접어 두었으면 편다.
  if (await p.evaluate(`document.querySelector('#info').hasAttribute('data-rail')`)) await p.click('#info-side');
  await expect(p.locator('#room-roles li[data-role="lead"] .detail')).toHaveText('Opus 5.5 (높음)');
  await setText(p, '#msg', '안녕');
  await p.click('#send');
  // 추천(Opus 5.5)이 거절되면 CLI의 기본에 맡기지 않고 앱이 다음 모델(Opus 5)로 다시 보낸다. 화면의 이름과 달라졌으므로 대화에 알린다.
  await p.waitForFunction(`[...document.querySelectorAll('#log [data-app-line]')].some((el) => el.textContent === 'Opus 5.5: 이 계정으로 쓸 수 없어 Opus 5 모델로 답했습니다.')`, 30000);
  await p.waitForFunction(`[...document.querySelectorAll('#log .line.theirs .bubble')].some((el) => el.textContent.trim() === '네')`, 30000);
  await p.waitForFunction(`!document.querySelector('#live')`, 30000);
  expect(await p.count('#problem')).toBe(0);
  // 알림은 내 말 다음, 답 앞에 있다.
  expect(await p.evaluate(`[...document.querySelectorAll('#log > *')].map((el) => (el.matches('[data-app-line]') ? 'app' : el.matches('.line.mine') ? 'mine' : el.matches('.line.theirs') ? 'ai' : '?')).join(' ')`)).toBe('mine app ai');
  // 거절된 모델은 기억해 목록에서 뺀다. 역할 목록과 모델 칸이 실제로 도는 모델을 보인다.
  await p.waitForFunction(`document.querySelector('#room-roles li[data-role="lead"] .detail')?.textContent === 'Opus 5 (높음)'`, 30000);
  expect(JSON.parse(await p.evaluate(`localStorage.getItem(${JSON.stringify(KEY)})`)).claude.ids).toEqual(['claude-opus-5-5']);
  await p.click('#roles-edit');
  await p.waitForFunction(`document.querySelectorAll('#team tr[data-role="lead"] select[data-model] option').length > 2`, 30000);
  await p.waitForFunction(`document.querySelector('#team tr[data-role="lead"] select[data-model] option').textContent === '추천: Opus 5'`, 30000);
  const models = await leadModels(p);
  expect(models.some((o) => o.startsWith('claude-opus-5-5='))).toBe(false);
  expect(models.some((o) => o.startsWith('claude-opus-5='))).toBe(true);
  await p.click('#team-cancel');
  await p.waitForFunction(`!document.querySelector('#team')`);
  // 다음 말은 처음부터 되는 모델로 간다. 다시 알리지 않는다.
  await setText(p, '#msg', '하나 더');
  await p.click('#send');
  await p.waitForFunction(`[...document.querySelectorAll('#log .line.theirs .bubble')].filter((el) => el.textContent.trim() === '네').length === 2`, 30000);
  expect(await p.count('#log [data-app-line]')).toBe(1);
});

test('답하다 서버 오류로 끊기면 다시 시도 중임을 알리고, 그때까지의 글을 끊김과 함께 남긴다', async ({ tauriPage: p }) => {
  await openRoom(p, TOPIC);
  await setText(p, '#msg', '끊겨 줘');
  await p.click('#send');
  // CLI가 스스로 다시 시도하는 동안 몇 번째인지와 서버가 낸 상태 코드를 보인다.
  await p.waitForFunction(`/^서버 오류 \\(529\\): 다시 시도 중 \\([12]\\/10\\)$/.test(document.querySelector('#live .note')?.textContent ?? '')`, 30000);
  // 끝내 실패하면 어느 AI인지와 까닭, 상태 코드를 보인다.
  await p.waitForSelector('#problem[data-problem="server"]', 30000);
  await expect(p.locator('#problem span')).toHaveText('서버 오류 (529)');
  await expect(p.locator('#bar-room .bar-problem')).toHaveText('서버 오류');
  await expect(p.locator('#problem-who')).toHaveText('클로드');
  await expect(p.locator('#retry')).toHaveText('다시');
  // 끊기기 전까지 나온 글이 끊김과 함께 남는다. 오류의 안내문은 말로 남지 않는다.
  const last = await p.evaluate(`(() => { const l = [...document.querySelectorAll('#log .line.theirs')].at(-1); return { cut: l.querySelector('.by .cut')?.textContent ?? null, text: l.querySelector('.bubble').textContent }; })()`);
  expect(last.cut).toBe('끊김');
  expect(last.text).toContain('2. 메뉴: 종류별로 묶고');
  expect(last.text).not.toContain('API Error');
  // 끝까지 한 답에는 끊김이 없다.
  expect(await p.count('#log .by .cut')).toBe(1);
  // 저장된 말에도 남는다. 방을 다시 열어도 그대로다.
  const saved = (await inv(p, 'message_list', { roomId: room.id })).ok;
  expect(saved.filter((m) => m.author === 'ai').map((m) => m.cut)).toEqual([false, false, true]);
  expect(saved.at(-1).body).not.toContain('API Error');
});

test('1440 창에서 새 카드가 오면 카드 칸이 생기고 띠는 접힌 채로 남는다', async ({ tauriPage: p }) => {
  await openRoom(p, TOPIC);
  if (!(await p.evaluate("document.querySelector('#info').hasAttribute('data-rail')"))) await p.click('#info-side');
  await p.waitForSelector('#info[data-rail]');
  await p.waitForFunction('innerWidth === 1440');
  await setText(p, '#msg', '카드 줘');
  await p.click('#send');
  await expect(p.locator('#card-col .card b')).toHaveText('시험을 돌릴까요?', { timeout: 30000 });
  expect(await p.count('#info[data-rail]')).toBe(1);
  expect(await p.count('#rail-cards')).toBe(0);
  expect(await p.evaluate("localStorage.getItem('office.info.rail')")).toBe('1');
  await p.waitForFunction("!document.querySelector('#live')", 30000);
  // 같은 명령의 다음 요청이 새 카드로 저장되도록 첫 카드를 닫는다.
  await p.click('#card-col [data-later]');
  await p.waitForSelector('#card-col [data-dismiss]');
  await p.click('#card-col [data-dismiss]');
  await p.waitForFunction("!document.querySelector('#card-col')");
});

test('1100 창에서 새 카드가 오면 띠가 펼쳐지고 역할 아래에 카드가 보인다', async ({ tauriPage: p }) => {
  await openRoom(p, TOPIC);
  expect(await inv(p, 'e2e_window', { action: 'size', width: 1100, height: 900 })).toEqual({ ok: true });
  await p.waitForFunction('innerWidth === 1100');
  expect(await p.count('#info[data-rail]')).toBe(1);
  await setText(p, '#msg', '카드 줘');
  await p.click('#send');
  await p.waitForFunction("!document.querySelector('#info').hasAttribute('data-rail') && document.querySelector('#info #cards .card b')?.textContent === '시험을 돌릴까요?'", 30000);
  expect(await p.evaluate("localStorage.getItem('office.info.rail')")).toBe('0');
  expect(await inv(p, 'e2e_window', { action: 'size', width: 1440, height: 900 })).toEqual({ ok: true });
  await p.waitForFunction('innerWidth === 1440');
  await p.waitForFunction("!document.querySelector('#live')", 30000);
  // 같은 요청을 다시 보내기 전에 카드와 화면을 함께 정리한다.
  await p.click('#card-col [data-later]');
  await p.click('#card-col [data-dismiss]');
  await p.waitForFunction("!document.querySelector('#cards')");
});

test('1100 창에서 좌우를 접으면 새 카드가 카드 칸에 뜨고 오른쪽 띠가 유지된다', async ({ tauriPage: p }) => {
  if (!(await p.count('#info[data-rail]'))) await p.click('#info-side');
  await p.click('#side-rail');
  try {
    expect(await inv(p, 'e2e_window', { action: 'size', width: 1100, height: 900 })).toEqual({ ok: true });
    await p.waitForFunction('innerWidth === 1100');
    await setText(p, '#msg', '카드 줘');
    await p.click('#send');
    await p.waitForFunction("document.querySelector('#card-col #cards .card:has([data-later]) b')?.textContent === '시험을 돌릴까요?'", 30000);
    expect(await p.count('#info[data-rail], nav.side[data-rail]')).toBe(2);
    expect(await p.evaluate("localStorage.getItem('office.info.rail')")).toBe('1');
  } finally {
    await inv(p, 'e2e_window', { action: 'size', width: 1440, height: 900 });
    if (await p.count('#info[data-rail]')) await p.click('#info-side');
  }
});

test('만든 방을 지우고 기록을 돌려놓는다', async ({ tauriPage: p }) => {
  await openRoom(p, TOPIC);
  await p.click('#room-delete');
  await p.click('#delete-confirm');
  await p.waitForFunction(`![...document.querySelectorAll('#rooms .room b')].some((b) => b.textContent === ${JSON.stringify(TOPIC)})`);
  await p.evaluate(`(${JSON.stringify(refusedWas ?? null)} === null ? localStorage.removeItem(${JSON.stringify(KEY)}) : localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(refusedWas ?? '')}), true)`);
});
