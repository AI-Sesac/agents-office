import { test, expect } from './fixtures.mjs';
// 같은 화면을 일반 브라우저(Chromium)에서 띄우고 뒤쪽은 가짜 응답으로 바꾼다. 화면만 빠르게 볼 때 쓴다.
test('브라우저 모드: 화면이 뜨고 보내기가 동작한다', async ({ tauriPage: p }) => {
  await p.fill('#msg', '브라우저 모드 입력');
  await p.click('#send');
  await expect(p.locator('#status')).toContainText('끝 0');
  console.log('UA:', (await p.evaluate('navigator.userAgent')).slice(0, 90));
  await p.screenshot({ path: 'e2e/shot-browser.png' });
});
