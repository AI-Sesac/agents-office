import fs from 'node:fs';
import path from 'node:path';
import { test, expect, inv, setText, createRoom, makeFast } from './fixtures.mjs';

// 작업 중의 방향 바꾸기: 만들기가 도는 동안 사용자가 바꾸라고 하면, 팀장이 진행을 보고 판단해 사용자에게 묻고,
// 멈추기를 승인하면 작업을 멈춘 뒤 고칠 일을 넘긴다.
// 만들기는 가짜 codex(e2e/fake-slow-codex, 첫 작업은 오래 걸린다)다. 팀장과 검토는 실제 클로드다(네댓 번, 가벼운 모델과 낮은 추론 수준).
// 사용: e2e/run.sh change.spec.mjs env PATH=$PWD/e2e/fake-slow-codex:$PATH OFFICE_NO_PATHFIX=1

const said = async (p, room) => (await inv(p, 'message_list', { roomId: room.id })).ok.filter((m) => m.author === 'ai');
const halts = async (p, room) => (await inv(p, 'confirm_list', { roomId: room.id })).ok.filter((c) => c.kind === 'halt');
async function send(p, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
}
/** 팀장의 답이 n개가 되고 팀장이 쉴 때까지 기다린다(작업은 돌고 있어도 된다). */
async function leadSaid(p, room, n) {
  for (let i = 0; i < 240; i++) {
    const leads = (await said(p, room)).filter((m) => m.role === 'lead');
    if (leads.length >= n && (await p.count('#live .by')) <= 1) return leads;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('팀장의 답을 기다리다 시간이 지났다');
}

test('작업 중에 바꾸라고 하면 팀장이 진행을 보고 사용자에게 묻고, 멈추기를 승인하면 멈춘 뒤 고칠 일을 넘긴다', async ({ tauriPage: p }) => {
  test.setTimeout(480000);
  await p.waitForSelector('#my-ais [data-ai="codex"][data-status="ok"]', 30000);
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 60000);
  await createRoom(p, '단추 방', ['claude', 'codex']);
  const room = await makeFast(p, '단추 방');
  fs.mkdirSync(room.folder, { recursive: true });

  await send(p, '단추.txt 파일에 빨간 단추라고 한 줄 써 주세요.');
  // 팀장이 넘기면 만들기가 뒤에서 돈다.
  await p.waitForFunction(`(document.querySelector('#live')?.textContent ?? '').includes('만들기')`, 180000);
  await send(p, '아, 빨간 말고 파란 단추로 바꿔 주세요.');
  let leads = await leadSaid(p, room, 2);
  console.log('팀장의 판단:\n' + leads[1].body);
  // 팀장이 혼자 정해 일을 넘기지 않고 사용자에게 물었다: 멈추기 카드를 냈거나 묻는 말로 끝났다.
  let cards = await halts(p, room);
  if (!cards.length) {
    expect(leads[1].body).toMatch(/[?？]|할까요|드릴까요/);
    await send(p, '지금 작업을 멈추고 고쳐 주세요.');
    leads = await leadSaid(p, room, 3);
    console.log('팀장:\n' + leads.at(-1).body);
    cards = await halts(p, room);
  }
  expect(cards.length).toBe(1);
  // 아직 만들기는 끝나지 않았다(첫 작업이 붙잡혀 있다).
  expect((await said(p, room)).some((m) => m.role === 'build')).toBe(false);
  await p.click(`[data-card="${cards[0].id}"] [data-approve]`);

  await p.waitForFunction(`!document.querySelector('#live')`, 300000);
  expect(await p.count('#problem')).toBe(0);
  const all = await said(p, room);
  console.log('흐름:', all.map((m) => `${m.role}/${m.ai}`).join(' → '));
  // 멈춘 뒤 팀장이 고칠 일을 넘겼고, 만들기와 검토를 거쳐 팀장이 알렸다.
  expect(all.at(-1).role).toBe('lead');
  expect(all.some((m) => m.role === 'review')).toBe(true);
  expect(fs.readFileSync(path.join(room.folder, '단추.txt'), 'utf8')).toBe('파란 단추\n');
});
