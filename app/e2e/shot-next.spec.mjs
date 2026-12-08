import { test, expect, setText, createRoom } from './fixtures.mjs';
// 팀장이 추천한 다음 말이 비어 있는 입력칸에 흐리게 보이고, Tab으로 들어가는 화면(e2e/shot-next*.png). AI를 부르지 않는다.
// 사용: e2e/run.sh shot-next.spec.mjs env PATH=$PWD/e2e/fake-slow:$PATH FAKE_SLOW=1 OFFICE_NO_PATHFIX=1
const settle = () => new Promise((r) => setTimeout(r, 400));
const placeholder = (p) => p.evaluate(`document.getElementById('msg').placeholder`);

test('추천한 다음 말을 Tab으로 넣는다', async ({ tauriPage: p }) => {
  test.setTimeout(120000);
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 60000);
  await createRoom(p, '추천 화면', ['claude']);
  await setText(p, '#msg', '무엇으로 할지 추천해줘');
  await p.click('#send');
  await p.waitForSelector('#next-tab', 30000);
  expect(await placeholder(p)).toBe('A로 해 주세요');
  // 화면의 말에는 추천 태그가 보이지 않는다.
  expect(await p.evaluate(`document.body.innerText.includes('<next>')`)).toBe(false);
  await settle();
  await p.screenshot({ path: 'e2e/shot-next.png' });
  await p.evaluate(`(document.getElementById('msg').focus(), document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })), true)`);
  await p.waitForFunction(`document.getElementById('msg').value === 'A로 해 주세요'`, 5000);
  expect(await p.evaluate(`!document.getElementById('next-tab')`)).toBe(true);
  await settle();
  await p.screenshot({ path: 'e2e/shot-next-tab.png' });
  // 보내면 추천이 지워진다.
  await p.click('#send');
  await p.waitForFunction(`document.getElementById('msg').placeholder === '메시지'`, 5000);
});
