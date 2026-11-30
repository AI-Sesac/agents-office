import { test, setText, openRoom, aiReady } from './fixtures.mjs';
// 화면 모양을 그림으로 남긴다(e2e/shot-*.png). 통과 여부를 따지는 시험이 아니다. AI를 부르지 않는다.
// 다른 시험이 만든 자료가 있어야 한다: npm run e2e 다음에 e2e/run.sh shot.spec.mjs
// 화면이 바뀐 직후에 찍으면 바뀌기 전 모습이 찍힌다. 잠깐 기다린다.
const settle = () => new Promise((r) => setTimeout(r, 400));

test('화면 캡처', async ({ tauriPage: p }) => {
  await p.waitForSelector('#rooms .room');
  await p.waitForSelector('#my-ais [data-status]:not([data-status=""])');
  await openRoom(p, '인사 파일');
  await p.waitForSelector('#log .bubble');
  await settle();
  await p.screenshot({ path: 'e2e/shot-main.png' });
  await p.waitForSelector('#office-mini[data-ready]', 30000);
  await p.click('#office-mini');
  await p.waitForSelector('#office[data-ready]', 30000);
  await new Promise((r) => setTimeout(r, 1500));
  await p.screenshot({ path: 'e2e/shot-office.png' });
  await p.click('#view-chat');
  await p.click('#ai-manage');
  await settle();
  await p.screenshot({ path: 'e2e/shot-ai.png' });
  await p.click('#ai-close');
  await p.click('#roles-edit');
  await p.waitForFunction(`document.querySelectorAll('#team tr[data-role="build"] select[data-model] option').length > 2`, 30000);
  await p.evaluate(`(document.querySelector('#team tr[data-role="review"] input[data-ai="codex"]').click(), true)`);
  await settle();
  await p.screenshot({ path: 'e2e/shot-roles.png' });
  await p.click('#team-cancel');
  await openRoom(p, '인사 파일');
  await p.click('#room-delete');
  await settle();
  await p.screenshot({ path: 'e2e/shot-delete.png' });
  await p.click('#delete-cancel');
  await openRoom(p, '카드 방');
  await p.waitForSelector('#cards .card');
  await settle();
  await p.screenshot({ path: 'e2e/shot-card.png' });
  await openRoom(p, '색 묻기');
  await p.waitForSelector('#log .bubble');
  await setText(p, '#msg', '이것도 봐 줘 @영');
  await p.waitForSelector('#at-list li');
  await settle();
  await p.screenshot({ path: 'e2e/shot-at.png' });
  await setText(p, '#msg', '');
  await p.evaluate(`window.__TAURI__.event.emit('tauri://drag-enter', { paths: [], position: { x: 1, y: 1 } }).then(() => true)`);
  await settle();
  await p.screenshot({ path: 'e2e/shot-drop.png' });
  await p.evaluate(`window.__TAURI__.event.emit('tauri://drag-leave', {}).then(() => true)`);
  await p.click('#new-room');
  await aiReady(p);
  await setText(p, '#new-topic', '블로그 글');
  await settle();
  await p.screenshot({ path: 'e2e/shot-new.png' });
  await setText(p, '#new-folder-name', '블로그');
  await settle();
  await p.screenshot({ path: 'e2e/shot-new-hangul.png' });
  await p.click('#new-cancel');
});
