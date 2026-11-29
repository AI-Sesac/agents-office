import { test, expect } from './fixtures.mjs';

// 클로드가 깔려 있지 않은 사람처럼 띄운다(e2e/all.sh): 홈을 빈 폴더로 바꿔 클로드 공식 앱 안의 것도 못 찾게 한다.
test('깔려 있지 않은 AI는 설치 필요로 보이고, 설치 방법을 알려 준다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="missing"]', 30000);
  await expect(p.locator('#my-ais [data-ai="claude"] .status')).toHaveText('설치 필요');
  await p.click('#ai-manage');
  expect(await p.count('#ai-guide')).toBe(0);
  await p.click('#ai-setup [data-guide="claude"]');
  expect(await p.allTextContents('#ai-guide li')).toEqual(['맥에 Claude 앱을 설치하세요.', '앱을 열고 로그인하세요.', '여기로 돌아와 다시 찾기를 누르세요.']);
  // 설치 방법 버튼은 설치가 필요한 AI에만 있다.
  expect(await p.count('#ai-setup [data-guide]')).toBe(await p.count('#ai-setup [data-status="missing"]'));
  await p.click('#ai-close');
});
