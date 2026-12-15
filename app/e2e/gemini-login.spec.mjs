import fs from 'node:fs';
import path from 'node:path';
import { test, expect, setText, openRoom, createRoom, inv, keepMyAisExpanded, makeFast, DATA } from './fixtures.mjs';

// 제미나이 로그인: 로그인 주소를 내고 인증 코드를 입력으로 받는 가짜 agy(e2e/fake/agy)로 띄운다(e2e/all.sh).
// 실제 앱에서는 주소를 브라우저로 열지만, 시험용 빌드는 열지 않는다. AI를 부르지 않는다.
const MARK = path.join(DATA, 'fake-agy-login');
const PLAN = path.join(DATA, 'fake-agy-plan');
const INELIGIBLE = path.join(DATA, 'fake-agy-ineligible');
let restoreAis;
test.beforeEach(async ({ tauriPage: p }) => {
  restoreAis = await keepMyAisExpanded(p);
});
test.afterEach(async () => {
  await restoreAis?.();
});
const gemini = (where, status) => `${where} [data-ai="gemini"][data-status="${status}"]`;
async function clickReady(p, selector) {
  const ready = `${selector}:not(:disabled)`;
  await p.waitForSelector(ready, 30000);
  await p.click(ready);
}
async function openCode(p, action = 'login') {
  await clickReady(p, `#ai-setup [data-${action}="gemini"]`);
  await p.waitForSelector('#login-code');
}
const closed = (p) => p.waitForFunction(`!document.querySelector('#login-code')`, 15000);

test('로그인을 누르면 인증 코드 창이 뜨고, 코드는 가려서 받는다', async ({ tauriPage: p }) => {
  fs.rmSync(MARK, { force: true });
  fs.rmSync(PLAN, { force: true });
  await p.waitForSelector(gemini('#my-ais', 'login'), 30000);
  await p.click('#ai-manage');
  await expect(p.locator('#ai-setup [data-login="gemini"]')).toHaveText('로그인');
  await openCode(p);
  await expect(p.locator('#login-code-title')).toHaveText('제미나이 로그인');
  expect(await p.getAttribute('#login-code-input', 'type')).toBe('password');
  expect(await p.isDisabled('#login-code-ok')).toBe(true);
  // 브라우저가 열리지 않았을 때 직접 여는 단추가 있다. 시험용 빌드는 실제로 열지 않는다.
  await expect(p.locator('#login-code-open')).toHaveText('브라우저 열기');
  await p.click('#login-code-open');
  expect(await p.count('#login-code')).toBe(1);
  // 로그인하는 동안 그 AI의 버튼은 취소로 바뀐다.
  await expect(p.locator('#ai-setup [data-login-cancel="gemini"]')).toHaveText('취소');
});

test('취소하면 창이 닫히고 로그인 필요 그대로다', async ({ tauriPage: p }) => {
  await p.click('#login-code-cancel');
  await closed(p);
  await p.waitForSelector(gemini('#ai-setup', 'login'), 30000);
  expect(fs.existsSync(MARK)).toBe(false);
});

test('틀린 코드면 로그인 필요 그대로다', async ({ tauriPage: p }) => {
  await openCode(p);
  await setText(p, '#login-code-input', 'bad-code');
  await clickReady(p, '#login-code-ok');
  await closed(p);
  await p.waitForSelector(gemini('#ai-setup', 'login'), 30000);
  expect(fs.existsSync(MARK)).toBe(false);
});

test('맞는 코드를 넣으면 로그인되고 연결됨으로 바뀐다', async ({ tauriPage: p }) => {
  await openCode(p);
  await setText(p, '#login-code-input', '  good-code  ');
  await clickReady(p, '#login-code-ok');
  await closed(p);
  await p.waitForSelector(gemini('#ai-setup', 'ok'), 30000);
  await p.waitForSelector(gemini('#my-ais', 'ok'), 30000);
  expect(fs.existsSync(MARK)).toBe(true);
  // 로그인된 AI에는 로그인 버튼 대신 다시 로그인 버튼이 있다.
  expect(await p.count('#ai-setup [data-login="gemini"]')).toBe(0);
  await expect(p.locator('#ai-setup [data-relogin="gemini"]')).toHaveText('다시 로그인');
});

test('다시 로그인을 누르면 같은 인증 코드 창이 뜨고, 취소하면 연결됨 그대로다', async ({ tauriPage: p }) => {
  await openCode(p, 'relogin');
  await p.click('#login-code-cancel');
  await closed(p);
  await p.waitForSelector(gemini('#ai-setup', 'ok'), 30000);
  await clickReady(p, '#ai-close');
});

// 유료에서 무료로 바꿔 로그인하면 고를 수 있는 모델이 달라진다. 역할 창을 열지 않아도(열면 어차피 다시 읽는다) 역할 목록의 모델이 바로 맞춰져야 한다.
// flow.spec이 만든 "제미나이 방"의 팀장은 Hydrogen(낮음)을 골라 두었다. 무료 계정의 목록(가짜 agy)에는 Flash만 있다.
const leadModel = `(document.querySelector('#room-roles [data-role="lead"] .detail')?.textContent ?? '')`;
test('앱에서 다른 플랜으로 다시 로그인하면 모델 목록이 바로 바뀐다', async ({ tauriPage: p }) => {
  if (!(await inv(p, 'room_list')).ok.some((room) => room.topic === '제미나이 방')) {
    await createRoom(p, '제미나이 방', ['gemini']);
    await makeFast(p, '제미나이 방');
  }
  await openRoom(p, '제미나이 방');
  await p.waitForFunction(`${leadModel}.includes('Hydrogen')`, 30000);
  fs.writeFileSync(PLAN, 'free');
  await p.click('#ai-manage');
  await openCode(p, 'relogin');
  await setText(p, '#login-code-input', 'good-code');
  await clickReady(p, '#login-code-ok');
  await closed(p);
  await p.waitForSelector(gemini('#ai-setup', 'ok'), 30000);
  await clickReady(p, '#ai-close');
  await p.waitForFunction(`${leadModel}.includes('Flash')`, 30000);
  expect(await p.evaluate(leadModel)).toBe('Gemini 3.8 Flash (낮음)');
});

test('다른 곳에서 로그인하고 앱으로 돌아오면 모델 목록이 바뀐다', async ({ tauriPage: p }) => {
  test.setTimeout(90000);
  // 터미널이나 공식 앱에서 유료 계정으로 로그인한 것처럼 표시를 바꾼다. 앱은 모른다.
  fs.writeFileSync(MARK, 'pro');
  // 앱으로 돌아올 때 확인하는 간격(15초)이 지나야 다시 읽는다.
  await new Promise((r) => setTimeout(r, 16000));
  expect(await p.evaluate(leadModel)).toContain('Flash');
  await p.evaluate(`(window.dispatchEvent(new Event('focus')), true)`);
  await p.waitForFunction(`${leadModel}.includes('Hydrogen')`, 30000);
  fs.rmSync(PLAN, { force: true });
});

test('로그인 후 계정 확인이 필요하면 확인과 다시 로그인 버튼을 보인다', async ({ tauriPage: p }) => {
  fs.rmSync(MARK, { force: true });
  await p.click('#ai-manage');
  await clickReady(p, '#ai-find');
  await p.waitForSelector(gemini('#ai-setup', 'login'), 30000);
  await openCode(p);
  fs.writeFileSync(INELIGIBLE, '');
  try {
    await setText(p, '#login-code-input', 'good-code');
    await clickReady(p, '#login-code-ok');
    await closed(p);
    const row = gemini('#ai-setup', 'verify');
    await expect(p.locator(`${row} .status`)).toHaveText('계정 확인 필요');
    expect(await p.count('.login-fail')).toBe(0);
    await expect(p.locator(`${row} [data-verify="gemini"]`)).toHaveText('계정 확인');
    await expect(p.locator(`${row} [data-verify="gemini"]`)).toHaveAttribute('aria-label', '계정 확인 (제미나이)');
    await expect(p.locator(`${row} [data-relogin="gemini"]`)).toHaveText('다시 로그인');
    await expect(p.locator(`${gemini('#my-ais', 'verify')} .status`)).toHaveText('계정 확인 필요');
  } finally {
    fs.rmSync(INELIGIBLE, { force: true });
  }
});

test('대화 중 계정 확인이 필요하면 실패 줄에서 확인할 수 있다', async ({ tauriPage: p }) => {
  const turnIneligible = path.join(DATA, 'fake-agy-turn-ineligible');
  await clickReady(p, '#ai-find');
  await p.waitForSelector(gemini('#ai-setup', 'ok'), 30000);
  await clickReady(p, '#ai-close');
  await openRoom(p, '제미나이 방');
  fs.writeFileSync(turnIneligible, '');
  try {
    await setText(p, '#msg', '안녕');
    await p.click('#send');
    await p.waitForSelector('#problem[data-problem="verify"]', 30000);
    await expect(p.locator('#problem span')).toHaveText('계정 확인 필요');
    await expect(p.locator(`${gemini('#my-ais', 'verify')} .status`)).toHaveText('계정 확인 필요');
    await expect(p.locator('#problem-verify')).toHaveText('계정 확인');
    await p.click('#problem-verify');
    const verify = '#ai-setup [data-verify="gemini"]';
    await p.waitForSelector(verify);
    expect(await p.evaluate(`document.activeElement?.matches('${verify}')`)).toBe(true);
    fs.writeFileSync(INELIGIBLE, '');
    await clickReady(p, verify);
    await p.waitForSelector(`${verify}:not(:disabled)`, 30000);
    fs.rmSync(INELIGIBLE, { force: true });
    await p.evaluate(`(window.dispatchEvent(new Event('focus')), true)`);
    await p.waitForSelector(gemini('#ai-setup', 'ok'), 30000);
    await clickReady(p, '#ai-close');
  } finally {
    fs.rmSync(turnIneligible, { force: true });
    fs.rmSync(INELIGIBLE, { force: true });
  }
});
