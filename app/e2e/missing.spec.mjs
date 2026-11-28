import { test, expect } from './fixtures.mjs';

// 클로드가 깔려 있지 않은 사람처럼 띄운다(e2e/all.sh): 홈을 빈 폴더로 바꿔 클로드 공식 앱 안의 것도 못 찾게 한다.
test('깔려 있지 않은 AI는 설치 필요로 보이고, 설치 방법을 알려 준다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="missing"]', 30000);
  await expect(p.locator('#my-ais [data-ai="claude"] .status')).toHaveText('설치 필요');
  await p.click('#ai-manage');
  expect(await p.count('#ai-guide')).toBe(0);
  await p.click('#ai-setup [data-guide="claude"]');
  expect(await p.allTextContents('#ai-guide li')).toEqual(['Claude 맥용 공식 앱을 설치합니다.', 'Claude 앱을 열어 로그인합니다.', '여기서 다시 찾기를 누릅니다.']);
  // 설치 방법 버튼은 설치가 필요한 AI에만 있다.
  expect(await p.count('#ai-setup [data-guide]')).toBe(await p.count('#ai-setup [data-status="missing"]'));
  await p.click('#ai-close');
});
