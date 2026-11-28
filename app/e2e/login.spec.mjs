import { test, expect, inv, setText, openRoom, aiReady } from './fixtures.mjs';

// 클로드만 로그인한 적 없는 설정 폴더로 띄운다(e2e/all.sh). 다른 시험이 만든 방이 있어야 한다.
test('로그인 안 된 AI는 로그인 필요로 보인다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="login"]', 30000);
  await expect(p.locator('#my-ais [data-ai="claude"] .status')).toHaveText('로그인 필요');
  await p.click('#ai-manage');
  await expect(p.locator('#ai-setup [data-ai="claude"] .status')).toHaveText('로그인 필요');
  // 로그인 버튼은 로그인이 필요한 AI에만 있다. 누르면 브라우저가 열리므로 시험에서는 누르지 않는다.
  await expect(p.locator('#ai-setup [data-login="claude"]')).toHaveText('로그인');
  expect(await p.count('#ai-setup [data-login]')).toBe(1);
  await p.click('#ai-find');
  await p.waitForSelector('#ai-setup [data-ai="claude"][data-status="login"]', 30000);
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
