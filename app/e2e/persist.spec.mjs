import { test, expect, inv, setText, openRoom } from './fixtures.mjs';

// rooms, chat, flow 시험 다음에, 앱을 껐다 켠 뒤 돌린다. 실제 클로드를 한 번 부른다.
const TRICKY = '첫째 줄 "따옴표" \'x\'\n둘째 줄 🙂 $HOME `ls` 공백   여러개';

test('앱을 껐다 켜도 방과 고친 주제가 남는다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#rooms .room');
  // 새 방이 위에 온다. 다른 시험이 만든 방이 사이에 더 있을 수 있다.
  const topics = await p.allTextContents('#rooms .room b');
  expect(topics.filter((t) => ['제미나이 방', '혼자 하는 방', '인사 파일', '색깔', '여행 계획', '우리 가게 홈페이지'].includes(t))).toEqual(['제미나이 방', '혼자 하는 방', '인사 파일', '색깔', '여행 계획', '여행 계획', '우리 가게 홈페이지']);
  await openRoom(p, '우리 가게 홈페이지');
  await expect(p.locator('#log .mine .bubble')).toHaveText(TRICKY);
  expect(await p.count('#room-roles .roles li')).toBe(4);
});

test('방마다 켠 AI, 네 역할, 생각 깊이가 남는다', async ({ tauriPage: p }) => {
  const rooms = (await inv(p, 'room_list')).ok;
  for (const room of rooms) {
    expect(room.ais.length).toBeGreaterThan(0);
    expect(Object.keys(room.roles).sort()).toEqual(['build', 'design', 'lead', 'review']);
    expect(Object.keys(room.levels).sort()).toEqual(['build', 'design', 'lead', 'review']);
    for (const ai of Object.values(room.roles)) expect(room.ais).toContain(ai);
  }
  expect(rooms.find((r) => r.topic === '색깔').levels.lead).toBe('fast');
});

test('AI와 나눈 말이 남고, 껐다 켠 뒤에도 앞의 대화를 기억한다', async ({ tauriPage: p }) => {
  await openRoom(p, '색깔');
  await p.waitForSelector('#log .theirs .bubble');
  const before = await p.allTextContents('#log .theirs .bubble');
  expect(before.length).toBe(4);
  expect(before[0]).toContain('파랑');
  expect(await p.textContent('#log .theirs .by')).toContain('클로드');

  await setText(p, '#msg', '이 대화에서 내가 맨 처음 답하라고 한 색 이름을 한 단어로 말해.');
  await p.click('#send');
  await p.waitForFunction(`!document.querySelector('#live') && document.querySelectorAll('#log .theirs .bubble').length > 4`, 120000);
  expect((await p.allTextContents('#log .theirs .bubble')).at(-1)).toContain('파랑');
});
