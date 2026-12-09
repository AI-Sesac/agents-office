import { test, expect, inv, setText, createRoom, makeFast } from './fixtures.mjs';

// 실제 클로드와 대화한다(팀장이 바로 답하는 경우). 구독 사용량이 나가므로 가벼운 모델과 낮은 추론 수준으로 네 번만 부른다.
const said = (p) => p.allTextContents('#log .theirs .bubble');

async function say(p, text) {
  const before = (await said(p)).length;
  await setText(p, '#msg', text);
  await p.click('#send');
  await p.waitForSelector('#live');
  return before;
}
/** 답이 끝나 말풍선으로 남을 때까지 기다리고 그 글을 돌려준다. */
async function answer(p, before) {
  await p.waitForFunction(`!document.querySelector('#live') && document.querySelectorAll('#log .theirs .bubble').length > ${before}`, 120000);
  expect(await p.count('#problem')).toBe(0);
  return (await said(p)).at(-1);
}

test('방을 만들고 가벼운 모델과 낮은 추론 수준으로 내린다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  await createRoom(p, '색깔', ['claude']);
  expect((await inv(p, 'room_list')).ok[0].levels).toEqual({ lead: 'high', design: 'high', build: 'medium', review: 'high' });
  await makeFast(p, '색깔');
});

test('말하면 실제 답이 흘러나와 남는다', async ({ tauriPage: p }) => {
  const before = await say(p, '한 단어로 "파랑"이라고만 답해.');
  expect(await p.textContent('#live .by')).toContain('클로드');
  expect(await p.textContent('#live .by')).toContain('팀장');
  expect(await p.count('#stop')).toBe(1);
  expect(await answer(p, before)).toContain('파랑');
  expect(await p.count('#send')).toBe(1);
});

test('다음 말이 앞의 대화를 기억한다', async ({ tauriPage: p }) => {
  const before = await say(p, '방금 네가 답한 낱말만 다시 말해.');
  expect(await answer(p, before)).toContain('파랑');
});

test('한글과 줄바꿈이 섞인 긴 말이 끝까지 전달된다', async ({ tauriPage: p }) => {
  const filler = Array.from({ length: 70 }, (_, i) => `${i + 1}번째 줄: "따옴표" 'x' 🙂 $HOME \`ls\` 공백   여러개 가나다라마바사`).join('\n');
  const text = `아래 글의 맨 마지막 줄에 적힌 암호만 그대로 답해. 다른 말은 하지 마.\n\n${filler}\n암호: 얼룩말-7391-쿼카`;
  expect(text.length).toBeGreaterThan(3000);
  const before = await say(p, text);
  expect(await answer(p, before)).toContain('얼룩말-7391-쿼카');
  expect((await p.allTextContents('#log .mine .bubble')).at(-1)).toBe(text);
});

test('멈추면 바로 끝나고 AI 프로세스가 남지 않는다', async ({ tauriPage: p }) => {
  const before = await say(p, '1부터 300까지 숫자를 한 줄에 하나씩 써 줘.');
  await p.waitForSelector('#live .bubble', 60000);
  // Esc로 멈춘다. 열려 있는 창이 있으면 Esc는 그 창을 닫을 뿐이고, 일은 이어진다.
  const esc = () => p.evaluate(`(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true)`);
  await p.click('#settings');
  await p.waitForSelector('#settings-sheet');
  await esc();
  await p.waitForFunction(`!document.querySelector('#settings-sheet')`);
  expect(await p.count('#live')).toBe(1);
  expect(await p.count('#stop')).toBe(1);
  await esc();
  await p.waitForFunction(`!document.querySelector('#live')`, 10000);
  expect(await p.count('#problem')).toBe(0);
  expect(await p.count('#send')).toBe(1);
  // 그때까지 나온 글은 남는다.
  const kept = await said(p);
  expect(kept.length).toBe(before + 1);
  expect(kept.at(-1)).toContain('1\n2');
  expect(kept.at(-1)).not.toContain('300');
  await new Promise((r) => setTimeout(r, 1500));
  expect((await inv(p, 'run_cli', { runId: 'pg', cmd: 'pgrep', args: ['-f', '--', '--permission-prompts none'], prompt: '' })).err).toMatch(/^exit:1/);
});
