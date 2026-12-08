import fs from 'node:fs';
import { test, setText, createRoom, inv } from './fixtures.mjs';
// 팀장과 작업이 함께 도는 화면을 그림으로 남긴다(e2e/shot-work.png). 통과 여부를 따지는 시험이 아니다. AI를 부르지 않는다.
// 팀장은 몇 초 걸리는 가짜 claude, 만들기는 첫 작업이 오래 걸리는 가짜 codex다.
// 사용: e2e/run.sh shot-work.spec.mjs env PATH=$PWD/e2e/fake-slow:$PWD/e2e/fake-slow-codex:$PATH OFFICE_NO_PATHFIX=1
const settle = () => new Promise((r) => setTimeout(r, 400));
async function send(p, text) {
  await setText(p, '#msg', text);
  await p.click('#send');
}

test('팀장과 작업이 함께 도는 화면', async ({ tauriPage: p }) => {
  test.setTimeout(240000);
  await p.waitForSelector('#my-ais [data-ai="codex"][data-status="ok"]', 30000);
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 60000);
  await createRoom(p, '작업 화면', ['claude', 'codex']);
  const room = (await inv(p, 'room_list')).ok.find((r) => r.topic === '작업 화면');
  fs.mkdirSync(room.folder, { recursive: true });
  // 만들기가 뒤에서 돈다.
  await send(p, '인사 파일을 만들어 주세요. 넘겨줘');
  await p.waitForFunction(`(document.querySelector('#live')?.textContent ?? '').includes('만들기')`, 60000);
  // 팀장이 하나 더 넘기는 동안 다음 말을 보낸다. 팀장이 바쁘므로 쌓인다.
  await send(p, '설명 파일도 넘겨줘');
  await p.waitForFunction(`document.querySelectorAll('#live .by').length === 2`, 30000);
  // 승인한 실행 카드도 작업 줄에서 기다린다. 카드는 말을 보낼 때 화면이 다시 읽는다.
  const card = { id: `shot-${Date.now()}`, roomId: room.id, kind: 'install', summary: '도구를 설치할까요?', detail: 'true', createdAt: new Date().toISOString() };
  await inv(p, 'confirm_add', { confirm: card });
  await send(p, '다 되면 알려 주세요');
  await p.waitForSelector('#jobs li', 60000);
  await p.waitForSelector(`[data-card="${card.id}"] [data-approve]`, 10000);
  await p.click(`[data-card="${card.id}"] [data-approve]`);
  await p.waitForFunction(`document.querySelectorAll('#jobs li').length === 2`, 10000);
  await send(p, '그리고 이것도 봐 주세요');
  await settle();
  await p.screenshot({ path: 'e2e/shot-work.png' });
  // 기다리는 작업을 누르면 맡긴 일 전체가 펼쳐진다.
  await p.click('#jobs li:first-child .text');
  await settle();
  await p.screenshot({ path: 'e2e/shot-work-open.png' });
  await p.click('#stop');
  await p.waitForFunction(`!document.querySelector('#live')`, 60000);
});
