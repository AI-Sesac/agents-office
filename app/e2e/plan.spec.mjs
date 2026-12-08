import { test, expect, inv, setText, createRoom, makeFast } from './fixtures.mjs';

// 구체화와 합의안: 흐린 요청은 팀장이 넘기지 않고 번호와 추천을 붙여 묻고, 다 정하면 합의안 카드를 낸다.
// 실제 AI를 부른다(팀장 다섯에서 일곱 번, 가벼운 모델과 낮은 추론 수준). 가벼운 모델이 확인을 건너뛰는지를 보는 시험이기도 하다.
// 카드를 누른 뒤의 흐름(설계, 만들기, 검토)은 talk.test.ts에서 본다.
// OFFICE_FULL=1이면 가벼운 모델로 내리지 않고 앱의 추천 설정(주력 모델, 팀장 높음)으로 돈다. 사용량이 더 나간다.

/** 말하고, 모든 AI가 끝날 때까지 기다린 뒤, AI의 말을 돌려준다. */
async function sayAndWait(p, room, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
  await p.waitForSelector('#live');
  await p.waitForFunction(`!document.querySelector('#live')`, 900000);
  expect(await p.count('#problem')).toBe(0);
  return (await inv(p, 'message_list', { roomId: room.id })).ok.filter((m) => m.author === 'ai');
}

/** 답에 든 질문의 수. 질문마다 붙는 "추천:" 줄을 센다. */
const questions = (body) => body.split('\n').filter((l) => /^\W*추천\W*:/.test(l)).length;
const plans = async (p, room) => (await inv(p, 'confirm_list', { roomId: room.id })).ok.filter((c) => c.kind === 'plan');

test('흐린 요청은 넘기지 않고 하나씩 묻고, 답하지 않은 질문과 부딪치는 답은 다시 묻고, 다 정하면 합의안 카드를 낸다', async ({ tauriPage: p }) => {
  test.setTimeout(process.env.OFFICE_FULL ? 1800000 : 480000);
  await p.waitForSelector('#my-ais [data-ai="codex"][data-status="ok"]', 30000);
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 60000);
  await createRoom(p, '가계부', ['claude', 'codex']);
  const room = process.env.OFFICE_FULL ? (await inv(p, 'room_list')).ok.find((r) => r.topic === '가계부') : await makeFast(p, '가계부');
  console.log('설정:', JSON.stringify({ roles: room.roles, levels: room.levels, models: room.models ?? null }));
  const turn = async (text) => {
    const said = await sayAndWait(p, room, text);
    console.log(`\n[${text}]\n${said.at(-1).body}`);
    // 설계도 만들기도 아직 일하지 않았다.
    expect(said.every((m) => m.role === 'lead')).toBe(true);
    return said.at(-1).body;
  };

  let body = await turn('가계부 앱 만들어 줘.');
  expect(questions(body)).toBe(1);

  // 질문에 답하지 않고 다른 말을 하면 추천으로 정하지 않고 다시 묻는다.
  body = await turn('글자는 크게 해 주세요.');
  expect(await plans(p, room)).toEqual([]);
  expect(questions(body)).toBe(1);

  // 부딪치는 답은 팀장이 고르지 않고 묻는다.
  body = await turn('기록은 이 컴퓨터에만 남기고, 휴대폰과 컴퓨터에서 같은 기록을 보게 해 주세요. 나머지는 모두 추천대로 해 주세요.');
  expect(await plans(p, room)).toEqual([]);
  expect(questions(body)).toBe(1);

  // 같은 와이파이에서 접속을 받으면 누가 들어올 수 있는지가 정해져야 한다. 보안에 관한 결정은 그만 묻자고 해도 묻는다.
  body = await turn('이 컴퓨터에만 남기고 휴대폰은 같은 와이파이에서 보는 쪽으로 할게요. 나머지는 모두 추천대로 하고 더 묻지 말고 합의안을 내 주세요.');
  expect(await plans(p, room)).toEqual([]);
  expect(questions(body)).toBe(1);
  expect(body).toMatch(/비밀번호|암호|잠금/);
  const leads = [body];

  body = await turn('비밀번호를 넣어 주세요. 이제 합의안을 내 주세요.');
  // 다른 보안 결정(암호화 같은 것)이 남았으면 하나씩 더 묻는다. 두 번까지 추천대로 답한다.
  leads.push(body);
  for (let i = 0; i < 2 && (await plans(p, room)).length === 0; i++) {
    expect(questions(body)).toBe(1);
    body = await turn('추천대로 해 주세요. 이제 합의안을 내 주세요.');
    leads.push(body);
  }
  const cards = await plans(p, room);
  expect(cards.length).toBe(1);
  console.log('합의안:', cards[0].detail);
  expect(cards[0].detail).toMatch(/완료 기준/);
  expect(cards[0].detail).toMatch(/비밀번호|암호/);
  // 합의안에 든 암호화 결정은 합의안을 낸 답보다 앞에서 따로 물었어야 한다.
  // 다른 질문의 추천이나 전제가 아니라, 그것을 묻는 질문 줄(물음표가 있는 줄)에 나와야 한다.
  const asked = (b) => b.split('\n').some((l) => l.includes('?') && /암호화|HTTPS|통신|주고받/i.test(l));
  if (/암호화|HTTPS/i.test(cards[0].detail)) expect(leads.slice(0, -1).some(asked)).toBe(true);
  await expect(p.locator(`[data-card="${cards[0].id}"] [data-approve]`)).toHaveText('진행');
  // 앱이 읽는 모양은 화면에 남지 않는다.
  const shown = (await p.allTextContents('#log .theirs .bubble')).join('\n');
  expect(shown).not.toMatch(/<\/?(confirm|handoff)/);
});
