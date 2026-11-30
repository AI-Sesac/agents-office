import { test, expect, setText, createRoom } from './fixtures.mjs';

// 상태 확인은 로그인됨인데 대화는 로그인 실패로 끝나는 가짜 claude(e2e/fake-claude)로 띄운다(e2e/all.sh). AI를 부르지 않는다.
test('대화가 로그인 실패로 끝나면 로그인 필요로 바뀌고, 바로 로그인할 수 있다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  await createRoom(p, '로그인 실패 방', ['claude']);
  await setText(p, '#msg', '안녕');
  await p.click('#send');
  await p.waitForSelector('#problem[data-problem="auth"]', 30000);
  await expect(p.locator('#problem span')).toHaveText('로그인 필요');
  // 상태 확인은 여전히 로그인됨이지만, 실패한 AI는 로그인 필요로 보인다.
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="login"]', 10000);
  await expect(p.locator('#problem-login')).toHaveText('로그인');
  await p.click('#problem-login');
  await p.waitForSelector('#ai-setup [data-login="claude"]');
  // 다시 찾아도 로그인할 때까지는 로그인 필요로 둔다.
  await p.click('#ai-find');
  await p.waitForSelector('#ai-setup [data-ai="claude"][data-status="login"]', 30000);
  await p.click('#ai-close');
});
