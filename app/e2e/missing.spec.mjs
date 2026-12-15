import fs from 'node:fs';
import path from 'node:path';
import { test, expect, keepMyAisExpanded, DATA } from './fixtures.mjs';

// 클로드가 깔려 있지 않은 사람처럼 띄운다(e2e/all.sh): 홈을 빈 폴더로 바꿔 클로드 공식 앱 안의 것도 못 찾게 한다.
// "설치"를 누르면 앱이 클로드의 공식 설치 스크립트를 돌린다. 홈이 빈 폴더이므로 그 안에만 깔린다(인터넷에서 받는다, 1분 안팎).
const HOME = path.join(DATA, 'nohome');

let restoreAis;
test.beforeEach(async ({ tauriPage: p }) => {
  restoreAis = await keepMyAisExpanded(p);
});
test.afterEach(async () => {
  await restoreAis?.();
});

test('왼쪽 띠에서 설치 필요 행은 AI 연결을 연다', async ({ tauriPage: p }) => {
  fs.rmSync(path.join(HOME, '.local'), { recursive: true, force: true });
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="missing"]', 30000);
  await p.waitForFunction("Array.from(document.querySelectorAll('#my-ais [data-status]')).every(el => el.dataset.status)");
  if (await p.count('#ai-close')) await p.click('#ai-close');
  await p.click('#side-rail');
  const row = '#rail-ais [data-ai="claude"][data-status="missing"]';
  expect(await p.getAttribute(row, 'aria-label')).toBe('클로드: 설치 필요');
  expect(await p.count(row + ' svg.lucide-ban')).toBe(1);
  await expect(p.locator(row)).toHaveText('클로드');
  await p.click(row);
  await expect(p.locator('#ai-setup-title')).toHaveText('AI 연결');
  await p.click('#ai-close');
});

test('깔려 있지 않은 AI는 설치 필요로 보이고, 설치를 누르면 앱이 공식 설치 스크립트로 깐다', async ({ tauriPage: p }) => {
  test.setTimeout(400000);
  fs.rmSync(path.join(HOME, '.local'), { recursive: true, force: true });
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="missing"]', 30000);
  await expect(p.locator('#my-ais [data-ai="claude"] .status')).toHaveText('설치 필요');
  await p.click('#ai-manage');
  // 설치 버튼은 설치가 필요한 AI에만 있다.
  expect(await p.count('#ai-setup [data-install]')).toBe(await p.count('#ai-setup [data-status="missing"]'));
  await p.click('#ai-setup [data-install="claude"]');
  await expect(p.locator('#ai-setup [data-ai="claude"] .status')).toHaveText('설치 중');
  await expect(p.locator('#ai-setup [data-install-cancel="claude"]')).toHaveAttribute('aria-label', '취소 (클로드)');
  await expect(p.locator('#ai-setup [data-install-cancel="claude"]')).toHaveText('취소');
  // 깔리면 다시 찾고, 로그인하지 않았으므로 로그인 필요가 된다.
  await p.waitForSelector('#ai-setup [data-ai="claude"][data-status="login"]', 360000);
  expect(fs.existsSync(path.join(HOME, '.local', 'bin', 'claude'))).toBe(true);
  expect(await p.count('#ai-guide')).toBe(0);
  await expect(p.locator('#ai-setup [data-login="claude"]')).toHaveText('로그인');
  await p.click('#ai-close');
});
