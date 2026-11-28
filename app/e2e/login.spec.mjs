import { test, expect, inv, setText } from './fixtures.mjs';

// 로그인한 적 없는 설정 폴더로 띄운다(e2e/all.sh). 다른 시험이 만든 방이 있어야 한다.
test('쓸 수 있는 AI가 없으면 연결 화면이 먼저 뜬다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#ai-setup [data-ai="claude"][data-status="login"]');
  await expect(p.locator('#ai-setup [data-ai="claude"] .status')).toHaveText('로그인 필요');
  await p.click('#ai-find');
  await p.waitForSelector('#ai-setup [data-ai="claude"][data-status="login"]');
  await p.click('#ai-close');
  await expect(p.locator('#my-ais [data-ai="claude"] .status')).toHaveText('로그인 필요');
});

test('연결된 AI가 없으면 방을 만들 수 없다', async ({ tauriPage: p }) => {
  await p.click('#new-room');
  await setText(p, '#new-topic', '만들 수 없는 방');
  expect(await p.isDisabled('.sheet [data-ai="claude"]')).toBe(true);
  expect(await p.isChecked('.sheet [data-ai="claude"]')).toBe(false);
  expect(await p.isDisabled('#new-create')).toBe(true);
  await p.click('#new-cancel');
});

test('말하면 로그인 필요라고 알리고, 안내문을 답으로 남기지 않는다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#rooms .room');
  await p.locator('#rooms .room').nth(0).click();
  await expect(p.locator('#topic')).toHaveText('색깔');
  await p.waitForSelector('#log .theirs .bubble');
  const before = (await p.allTextContents('#log .theirs .bubble')).length;
  await setText(p, '#msg', '들리니');
  await p.click('#send');
  await p.waitForSelector('#problem[data-problem="auth"]', 30000);
  await expect(p.locator('#problem span')).toHaveText('로그인 필요');
  expect((await p.allTextContents('#log .theirs .bubble')).length).toBe(before);
  expect(await p.count('#retry')).toBe(1);
  const room = (await inv(p, 'room_list')).ok[0];
  expect(room.last).toBe('들리니');
});
