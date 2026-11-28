import { test, setText } from './fixtures.mjs';
// 화면 모양을 그림으로 남긴다(e2e/shot-*.png). 통과 여부를 따지는 시험이 아니다. AI를 부르지 않는다.
// 다른 시험이 만든 자료가 있어야 한다: npm run e2e 다음에 e2e/run.sh shot.spec.mjs
// 화면이 바뀐 직후에 찍으면 바뀌기 전 모습이 찍힌다. 잠깐 기다린다.
const settle = () => new Promise((r) => setTimeout(r, 400));

test('화면 캡처', async ({ tauriPage: p }) => {
  await p.waitForSelector('#rooms .room');
  await p.waitForSelector('#my-ais [data-status]:not([data-status=""])');
  await p.locator('#rooms .room').nth(0).click();
  await p.waitForSelector('#log .bubble');
  await settle();
  await p.screenshot({ path: 'e2e/shot-main.png' });
  await p.click('#ai-manage');
  await settle();
  await p.screenshot({ path: 'e2e/shot-ai.png' });
  await p.click('#ai-close');
  await p.click('#new-room');
  await setText(p, '#new-topic', '블로그 글');
  await settle();
  await p.screenshot({ path: 'e2e/shot-new.png' });
  await p.click('#new-cancel');
});
