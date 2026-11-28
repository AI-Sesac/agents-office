import { test, setText } from './fixtures.mjs';
// 화면 모양을 그림으로 남긴다(e2e/shot-*.png). 통과 여부를 따지는 시험이 아니다.
test('화면 캡처', async ({ tauriPage: p }) => {
  await p.waitForSelector('#rooms .room');
  await p.locator('#rooms .room').nth(2).click();
  await p.screenshot({ path: 'e2e/shot-main.png' });
  await p.click('#topic-edit');
  await p.screenshot({ path: 'e2e/shot-topic.png' });
  await p.click('#topic-cancel');
  await p.click('#new-room');
  await p.waitForSelector('[data-ai="claude"]:checked');
  await setText(p, '#new-topic', '블로그 글');
  await p.screenshot({ path: 'e2e/shot-new.png' });
  await p.click('#new-cancel');
});
