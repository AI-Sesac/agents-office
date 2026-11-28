import { test, expect, inv } from './fixtures.mjs';

// rooms.spec.mjs 다음에, 앱을 껐다 켠 뒤 돌린다.
const TRICKY = '첫째 줄 "따옴표" \'x\'\n둘째 줄 🙂 $HOME `ls` 공백   여러개';

test('앱을 껐다 켜도 방과 고친 주제가 남는다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#rooms .room');
  expect(await p.allTextContents('#rooms .room b')).toEqual(['여행 계획', '여행 계획', '우리 가게 홈페이지']);
  await p.locator('#rooms .room').nth(2).click();
  await expect(p.locator('#topic')).toHaveText('우리 가게 홈페이지');
  await expect(p.locator('#log .mine .bubble')).toHaveText(TRICKY);
  expect(await p.count('#room-roles .roles li')).toBe(4);
});

test('방마다 켠 AI와 네 역할이 남는다', async ({ tauriPage: p }) => {
  for (const room of (await inv(p, 'room_list')).ok) {
    expect(room.ais.length).toBeGreaterThan(0);
    expect(Object.keys(room.roles).sort()).toEqual(['build', 'design', 'lead', 'review']);
    for (const ai of Object.values(room.roles)) expect(room.ais).toContain(ai);
  }
});
