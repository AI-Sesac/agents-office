import { test, expect, keepMyAisExpanded, inv, setText, openRoom, aiReady } from './fixtures.mjs';

// 가짜 클로드와 코덱스로 띄운다(e2e/all.sh). 대화 시험에는 앞에서 만든 방을 쓴다.
const claudeRow = '#my-ais [data-ai="claude"][data-status="login"]';
const codexRow = '#my-ais [data-ai="codex"][data-status="ok"]';
const alert = '.sheet .fail[role="alert"]';
let restoreAis;
test.beforeEach(async ({ tauriPage: p }) => {
  restoreAis = await keepMyAisExpanded(p);
});
test.afterEach(async () => {
  await restoreAis?.();
});

test('로그인 안 된 AI는 로그인 필요로 보인다', async ({ tauriPage: p }) => {
  await p.waitForSelector(claudeRow, 30000);
  await expect(p.locator('#my-ais [data-ai="claude"] .status')).toHaveText('로그인 필요');
  await p.click(claudeRow);
  await expect(p.locator('.sheet-head #ai-close')).toHaveAttribute('aria-label', '닫기');
  expect(await p.evaluate(`[...document.querySelector('#ai-setup-title')
    .closest('.sheet').querySelector('.actions').children].map(el => el.id)`)).toEqual(['ai-find']);
  await expect(p.locator('#ai-setup [data-ai="claude"] .status')).toHaveText('로그인 필요');
  await expect(p.locator('#ai-setup [data-login="claude"]')).toHaveText('로그인');
  expect(await p.count('#ai-setup [data-login="codex"]')).toBe(0);
  await p.click('#ai-find');
  await p.waitForSelector('#ai-setup [data-ai="claude"][data-status="login"]', 30000);
  await p.click('#ai-close');
});

test('내 AI를 접은 채 로그인 필요 행을 눌러 AI 연결을 연다', async ({ tauriPage: p }) => {
  await p.click('#ais-fold[aria-expanded="true"]');
  await p.waitForSelector('#my-ais[data-folded="true"]');
  try {
    await p.click(claudeRow);
    await expect(p.locator('#ai-setup-title')).toHaveText('AI 연결');
    expect(await p.count('#usage-pop')).toBe(0);
    await p.click('#ai-close');
  } finally {
    await p.click('#ais-fold[aria-expanded="false"]');
  }
});

test('사용량의 로그인 버튼으로 AI 연결을 열고, 브라우저 대체 경로의 실패를 알린다', async ({ tauriPage: p }) => {
  await p.waitForSelector(codexRow);
  await p.click(codexRow);
  await expect(p.locator('#usage-pop [data-usage="claude"] button')).toHaveText('로그인');
  await expect(p.locator('#usage-pop [data-usage="claude"] button')).toHaveAttribute('aria-label', '로그인 (클로드)');
  await p.click('#usage-pop [data-usage="claude"] button');
  expect(await p.count('#usage-pop')).toBe(0);
  const login = '#ai-setup [data-login="claude"]';
  await p.waitForFunction(`document.activeElement.matches('${login}')`);
  await expect(p.locator(login)).toHaveAttribute('aria-label', '로그인 (클로드)');
  for (const code of ['bad-code', 'good-code']) {
    await p.click(login);
    await expect(p.locator('[data-login-open="claude"]')).toHaveText('브라우저 열기');
    await p.click('[data-login-open="claude"]');
    await p.waitForSelector('#login-code');
    await setText(p, '#login-code-input', code);
    await p.click('#login-code-ok');
    await expect(p.locator(alert)).toHaveText('로그인을 완료하지 못했습니다.');
  }
  await p.click('#ai-close');
});

test('코덱스가 오류 출력에 낸 주소를 기다리는 동안 열 수 있고 취소는 실패로 표시하지 않는다', async ({ tauriPage: p }) => {
  await p.click('#ai-manage');
  await p.click('[data-relogin="codex"]');
  await expect(p.locator('[data-login-open="codex"]')).toHaveText('브라우저 열기');
  await p.click('[data-login-open="codex"]');
  await expect(p.locator('[data-login-cancel="codex"]')).toHaveAttribute('aria-label', '취소 (코덱스)');
  await p.click('[data-login-cancel="codex"]');
  await p.waitForSelector('[data-relogin="codex"]');
  expect(await p.count(alert)).toBe(0);
  await p.click('#ai-close');
});

test('로그인 안 된 AI는 새 방에서 켤 수 없다', async ({ tauriPage: p }) => {
  await p.click('#new-room');
  await aiReady(p);
  expect(await p.isDisabled('.sheet [data-ai="claude"]')).toBe(true);
  expect(await p.isChecked('.sheet [data-ai="claude"]')).toBe(false);
  await p.click('#new-cancel');
});

test('말하면 로그인 필요라고 알리고, 안내문을 답으로 남기지 않는다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#rooms .room');
  await openRoom(p, '색깔');
  await p.waitForSelector('#log .theirs .bubble');
  const before = (await p.allTextContents('#log .theirs .bubble')).length;
  await setText(p, '#msg', '들리니');
  await p.click('#send');
  await p.waitForSelector('#problem[data-problem="auth"]', 30000);
  await expect(p.locator('#problem span')).toHaveText('로그인 필요');
  expect((await p.allTextContents('#log .theirs .bubble')).length).toBe(before);
  expect(await p.count('#retry')).toBe(1);
  expect((await inv(p, 'room_list')).ok.find((r) => r.topic === '색깔').last).toBe('들리니');
});

test('왼쪽 띠에서 로그인 필요 행과 관리는 AI 연결을 연다', async ({ tauriPage: p }) => {
  await p.click('#side-rail');
  const row = '#rail-ais [data-ai="claude"][data-status="login"]';
  expect(await p.getAttribute(row, 'aria-label')).toBe('클로드: 로그인 필요');
  expect(await p.count(row + ' svg.lucide-ban')).toBe(1);
  await expect(p.locator(row)).toHaveText('클로드');
  for (const target of [row, '#rail-ai-manage']) {
    await p.click(target);
    await expect(p.locator('#ai-setup-title')).toHaveText('AI 연결');
    await p.click('#ai-close');
  }
  expect(await p.count('nav.side[data-rail]')).toBe(1);
});
