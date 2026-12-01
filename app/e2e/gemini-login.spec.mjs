import fs from 'node:fs';
import path from 'node:path';
import { test, expect, setText, inv, DATA } from './fixtures.mjs';

// 제미나이 로그인: 로그인 주소를 내고 인증 코드를 입력으로 받는 가짜 agy(e2e/fake/agy)로 띄운다(e2e/all.sh).
// 실제 앱에서는 주소를 브라우저로 열지만, 시험용 빌드는 열지 않는다. AI를 부르지 않는다.
const MARK = path.join(DATA, 'fake-agy-login');
const gemini = (where, status) => `${where} [data-ai="gemini"][data-status="${status}"]`;
async function openCode(p) {
  await p.click('#ai-setup [data-login="gemini"]');
  await p.waitForSelector('#login-code');
}
const closed = (p) => p.waitForFunction(`!document.querySelector('#login-code')`, 15000);

test('로그인을 누르면 인증 코드 창이 뜨고, 코드는 가려서 받는다', async ({ tauriPage: p }) => {
  fs.rmSync(MARK, { force: true });
  await p.waitForSelector(gemini('#my-ais', 'login'), 30000);
  await p.click('#ai-manage');
  await expect(p.locator('#ai-setup [data-login="gemini"]')).toHaveText('로그인');
  await openCode(p);
  await expect(p.locator('#login-code-title')).toHaveText('제미나이 로그인');
  expect(await p.getAttribute('#login-code-input', 'type')).toBe('password');
  expect(await p.isDisabled('#login-code-ok')).toBe(true);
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
  await p.click('#login-code-ok');
  await closed(p);
  await p.waitForSelector(gemini('#ai-setup', 'login'), 30000);
  expect(fs.existsSync(MARK)).toBe(false);
});

test('브라우저에서 복사한 인증 코드는 칸에 채워진다. 다른 글은 무시한다', async ({ tauriPage: p }) => {
  // 시험용 빌드는 쓰던 클립보드가 아니라 다른 보드(ruler)를 쓴다.
  await openCode(p);
  expect(await inv(p, 'copy_text', { text: '안녕하세요' })).toEqual({ ok: null });
  await new Promise((r) => setTimeout(r, 2500));
  expect(await p.evaluate(`document.querySelector('#login-code-input').value`)).toBe('');
  const code = '4/0AFakeCode_1234567890abcDEF';
  expect(await inv(p, 'copy_text', { text: `${code}\n` })).toEqual({ ok: null });
  await p.waitForFunction(`document.querySelector('#login-code-input').value === ${JSON.stringify(code)}`, 10000);
  expect(await p.isDisabled('#login-code-ok')).toBe(false);
  await p.click('#login-code-cancel');
  await closed(p);
  await p.waitForSelector(gemini('#ai-setup', 'login'), 30000);
});

test('맞는 코드를 넣으면 로그인되고 연결됨으로 바뀐다', async ({ tauriPage: p }) => {
  await openCode(p);
  await setText(p, '#login-code-input', '  good-code  ');
  await p.click('#login-code-ok');
  await closed(p);
  await p.waitForSelector(gemini('#ai-setup', 'ok'), 30000);
  await p.waitForSelector(gemini('#my-ais', 'ok'), 30000);
  expect(fs.existsSync(MARK)).toBe(true);
  // 로그인된 AI에는 로그인 버튼 대신 다시 로그인 버튼이 있다.
  expect(await p.count('#ai-setup [data-login="gemini"]')).toBe(0);
  await expect(p.locator('#ai-setup [data-relogin="gemini"]')).toHaveText('다시 로그인');
});

test('다시 로그인을 누르면 같은 인증 코드 창이 뜨고, 취소하면 연결됨 그대로다', async ({ tauriPage: p }) => {
  await p.click('#ai-setup [data-relogin="gemini"]');
  await p.waitForSelector('#login-code');
  await p.click('#login-code-cancel');
  await closed(p);
  await p.waitForSelector(gemini('#ai-setup', 'ok'), 30000);
  await p.click('#ai-close');
});
