import { test, expect, inv, createRoom, openRoom } from './fixtures.mjs';

// 오른쪽 칸: 위에 오피스와 역할, 그 아래에 카드. 칸 전체를 옆으로 접는다. AI를 부르지 않는다. 방은 스스로 만들고 지운다.
const TOPIC = '칸 확인 방';
const cols = (p) => p.evaluate(`getComputedStyle(document.querySelector('.app')).gridTemplateColumns.split(' ').length`);
const infoWidth = (p) => p.evaluate(`Math.round(document.querySelector('#info').getBoundingClientRect().width)`);
const railed = (p) => p.evaluate(`document.querySelector('#info').hasAttribute('data-rail')`);
const rect = (p, sel) => p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); })()`);
let room;
// 접힘 상태는 기기에 남는다. 시험이 끝나면 처음 값으로 돌려놓는다.
let railWas;

test('오른쪽 칸을 옆으로 접으면 좁은 띠만 남고 대화 칸이 그만큼 넓어진다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
  railWas = await p.evaluate(`localStorage.getItem('office.info.rail')`);
  // 앞의 실행이 중간에 멈춰 남긴 방이 있으면 치운다.
  for (const r of (await inv(p, 'room_list')).ok.filter((x) => x.topic === TOPIC)) await inv(p, 'room_delete', { id: r.id });
  await createRoom(p, TOPIC, ['claude']);
  room = (await inv(p, 'room_list')).ok.find((r) => r.topic === TOPIC);
  // 접어 둔 채로 떴으면 펴고 시작한다.
  if (await railed(p)) await p.click('#info-side');
  await p.waitForSelector('#room-roles');
  await p.waitForSelector('#office-mini');
  // 위로 접던 단추와 그때의 한 줄은 없다. 접는 방법은 하나다.
  expect(await p.count('#info-fold')).toBe(0);
  expect(await p.count('#info-strip')).toBe(0);
  expect(await infoWidth(p)).toBe(340);
  const wide = { side: await rect(p, '#info-side'), chat: (await rect(p, 'main.chat'))[2] };
  // 접는 단추는 칸 맨 위, 작은 오피스 위에 있다. 세 줄의 오른쪽 끝이 아래 줄(바꾸기)의 오른쪽 끝과 맞는다.
  expect(wide.side[1] + wide.side[3]).toBeLessThanOrEqual((await rect(p, '#office-mini'))[1]);
  expect(await p.evaluate(`(() => { const s = document.querySelector('#info-side svg').getBoundingClientRect(); const e = document.querySelector('#roles-edit').getBoundingClientRect(); return Math.round(s.right - s.width * 5 / 24 - e.right); })()`)).toBe(0);
  expect(await p.getAttribute('#info-side', 'aria-expanded')).toBe('true');

  await p.click('#info-side');
  await p.waitForFunction(`document.querySelector('#info').hasAttribute('data-rail')`);
  expect(await p.count('#room-roles')).toBe(0);
  expect(await p.count('#office-mini')).toBe(0);
  // 띠에는 역할의 그림과 상태 점이 세로로 놓인다.
  expect(await p.evaluate(`[...document.querySelectorAll('#info-rail li')].map((li) => li.dataset.role + ':' + !!li.querySelector('svg') + ':' + !!li.querySelector('.dot'))`)).toEqual(['lead:true:true', 'design:true:true', 'build:true:true', 'review:true:true']);
  expect(await p.evaluate(`new Set([...document.querySelectorAll('#info-rail li')].map((li) => Math.round(li.getBoundingClientRect().top))).size`)).toBe(4);
  expect(await p.getAttribute('#info-side', 'aria-expanded')).toBe('false');
  expect(await p.evaluate(`localStorage.getItem('office.info.rail')`)).toBe('1');
  // 칸은 그대로 셋이고, 오른쪽 칸이 줄어든 만큼 대화 칸이 넓어진다.
  expect(await cols(p)).toBe(3);
  expect(await infoWidth(p)).toBe(59);
  expect((await rect(p, 'main.chat'))[2]).toBe(wide.chat + 340 - 59);
  // 단추는 접어도 같은 자리에 있다. 포인터를 옮기지 않고 다시 편다.
  expect(await rect(p, '#info-side')).toEqual(wide.side);
  // 카드가 없으면 카드의 수도 없다.
  expect(await p.count('#rail-cards')).toBe(0);

  // 띠의 어디를 눌러도 펴진다.
  await p.click('#info-rail');
  await p.waitForSelector('#room-roles');
  expect(await railed(p)).toBe(false);
  expect(await infoWidth(p)).toBe(340);
  expect(await p.evaluate(`localStorage.getItem('office.info.rail')`)).toBe('0');
});

test('카드는 역할 아래에 있고, 접으면 띠에 카드의 수만 남는다', async ({ tauriPage: p }) => {
  for (const n of [1, 2, 3]) {
    const c = { id: crypto.randomUUID(), roomId: room.id, kind: 'run', summary: `${n}번째 시험을 돌릴까요?`, detail: `echo ${n}`, status: 'pending', result: null, createdAt: new Date(Date.now() + n).toISOString(), decidedAt: null };
    expect(await inv(p, 'confirm_add', { confirm: c })).toEqual({ ok: null });
  }
  // 다른 방에 다녀와야 카드를 다시 읽는다.
  await p.evaluate(`([...document.querySelectorAll('#rooms .room')].find((el) => el.dataset.room !== ${JSON.stringify(room.id)})?.click(), true)`);
  await openRoom(p, TOPIC);
  if (await railed(p)) await p.click('#info-side');
  await p.waitForFunction(`document.querySelectorAll('#cards .card').length === 3`);
  expect(await p.evaluate(`document.querySelector('#cards').closest('aside').id`)).toBe('info');
  expect(await cols(p)).toBe(3);
  expect(await p.evaluate(`document.querySelector('#room-roles').getBoundingClientRect().bottom <= document.querySelector('#cards').getBoundingClientRect().top`)).toBe(true);
  // 카드의 단추는 칸 밖으로 나가지 않는다.
  expect(await p.evaluate(`[...document.querySelectorAll('#cards .card button')].every((b) => b.getBoundingClientRect().right <= b.closest('.card').getBoundingClientRect().right)`)).toBe(true);

  await p.click('#info-side');
  await p.waitForFunction(`document.querySelector('#info').hasAttribute('data-rail')`);
  // 접으면 카드는 그리지 않고 그 수만 보인다. 앱이 스스로 펴지 않는다.
  expect(await p.count('#cards')).toBe(0);
  await expect(p.locator('#rail-cards')).toHaveText('3');
  expect(await p.evaluate(`document.querySelector('#rail-cards').getBoundingClientRect().top > document.querySelector('#info-rail').getBoundingClientRect().bottom`)).toBe(true);
  // 카드의 수를 누르면 펴지고 카드가 보인다.
  await p.click('#rail-cards');
  await p.waitForFunction(`document.querySelectorAll('#cards .card').length === 3`);
  expect(await railed(p)).toBe(false);
});

test('글자 크기: 고르거나 단축키를 누르면 화면 전체의 배율이 바뀌고 기기에 남는다. 메뉴에는 닫기 단추가 없다', async ({ tauriPage: p }) => {
  await openRoom(p, TOPIC);
  const pickSize = (id) => p.evaluate(`(document.querySelector('#size-menu [data-item="${id}"]').click(), true)`);
  const esc = () => p.evaluate(`(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true)`);
  const saved = () => p.evaluate(`localStorage.getItem('office.size')`);
  // 보통에서 시작한다.
  await p.click('#size');
  await p.waitForSelector('#size-menu');
  await pickSize('normal');
  await p.waitForFunction(`document.querySelector('#size').dataset.size === 'normal'`);
  await new Promise((r) => setTimeout(r, 500));
  const normal = await p.evaluate(`window.innerWidth`);
  expect(await p.evaluate(`[...document.querySelectorAll('#size-menu button')].map((b) => b.textContent + ':' + b.getAttribute('aria-checked'))`)).toEqual(['작게:false', '보통:true', '크게:false']);
  expect(await p.count('#size-close')).toBe(0);
  // 크게: 화면 전체가 커져 같은 창에 들어가는 너비(CSS px)가 준다. 고른 값은 기기에 남고, 메뉴는 떠 있다.
  await pickSize('large');
  await p.waitForFunction(`window.innerWidth < ${normal} - 40`, 10000);
  expect(await saved()).toBe('large');
  expect(await p.getAttribute('#size', 'data-size')).toBe('large');
  expect(await p.count('#size-menu')).toBe(1);
  // 배율이 바뀌어도 메뉴는 창 안, 단추 아래에 있다.
  await p.waitForFunction(`(() => { const m = document.querySelector('#size-menu').getBoundingClientRect(); const b = document.querySelector('#size').getBoundingClientRect(); return m.right <= innerWidth && m.left >= 0 && m.top >= b.bottom; })()`, 5000);
  // 작게를 고르고 곧바로 Esc로 닫는다. 배율이 걸린 뒤에도 메뉴가 다시 열리지 않는다.
  await pickSize('small');
  await esc();
  await p.waitForFunction(`window.innerWidth > ${normal} + 40`, 10000);
  await new Promise((r) => setTimeout(r, 500));
  expect(await p.count('#size-menu')).toBe(0);
  expect(await saved()).toBe('small');
  // 단축키: Cmd와 함께 +는 한 단계 크게, -는 한 단계 작게, 0은 보통. 메뉴를 열지 않아도 되고, 단추의 표시도 따라 바뀐다.
  const press = (code, key, meta = true) => p.evaluate(`(window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}', key: '${key}', metaKey: ${meta}, bubbles: true, cancelable: true })), true)`);
  const shown = () => p.getAttribute('#size', 'data-size');
  expect(await p.getAttribute('#size', 'title')).toBe('글자 크기 (⌘ +, ⌘ -, ⌘ 0)');
  await press('Equal', '=');
  await p.waitForFunction(`window.innerWidth === ${normal}`, 10000);
  expect([await saved(), await shown()]).toEqual([null, 'normal']);
  await press('Equal', '+');
  await p.waitForFunction(`window.innerWidth < ${normal} - 40`, 10000);
  expect([await saved(), await shown()]).toEqual(['large', 'large']);
  // 가장 큰 단계에서 더 키우면 그대로다.
  await press('Equal', '=');
  await new Promise((r) => setTimeout(r, 300));
  expect([await saved(), await shown()]).toEqual(['large', 'large']);
  await press('Digit0', '0');
  await p.waitForFunction(`window.innerWidth === ${normal}`, 10000);
  expect([await saved(), await shown()]).toEqual([null, 'normal']);
  // Cmd 없이 친 글자는 단축키가 아니다.
  await press('Minus', '-', false);
  await new Promise((r) => setTimeout(r, 300));
  expect(await shown()).toBe('normal');
  await press('Minus', '-');
  await p.waitForFunction(`window.innerWidth > ${normal} + 40`, 10000);
  expect([await saved(), await shown()]).toEqual(['small', 'small']);
  expect(await p.count('#size-menu')).toBe(0);
  // 보통으로 돌려놓는다. 보통은 따로 남기지 않는다. 단추를 다시 누르면 닫힌다.
  await p.click('#size');
  await p.waitForSelector('#size-menu');
  await pickSize('normal');
  await p.waitForFunction(`window.innerWidth === ${normal}`, 10000);
  expect(await saved()).toBeNull();
  await p.click('#size');
  await p.waitForFunction(`!document.querySelector('#size-menu')`);
});

test('만든 방을 지운다', async ({ tauriPage: p }) => {
  await openRoom(p, TOPIC);
  await p.click('#room-delete');
  await p.click('#delete-confirm');
  await p.waitForFunction(`![...document.querySelectorAll('#rooms .room b')].some((b) => b.textContent === ${JSON.stringify(TOPIC)})`);
  // 접힘 상태를 처음 값으로 돌려놓는다.
  await p.evaluate(`(${JSON.stringify(railWas ?? null)} === null ? localStorage.removeItem('office.info.rail') : localStorage.setItem('office.info.rail', ${JSON.stringify(railWas ?? '0')}), true)`);
});

test('내 AI를 접으면 AI마다 점과 사용량만 한 줄로 남고, 방 목록이 그만큼 길어진다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#ais-fold');
  if (await p.getAttribute('#my-ais', 'data-folded') === 'true') await p.click('#ais-fold');
  await p.waitForSelector('#my-ais[data-folded="false"]');
  // 방 목록과 내 AI 사이에 줄이 있고, 접는 단추는 그 줄에 있다.
  expect(await p.evaluate(`(() => { const l = document.querySelector('#ais-fold').parentElement; return l.className === 'fold-line' && l.previousElementSibling.id === 'rooms' && l.nextElementSibling.id === 'my-ais'; })()`)).toBe(true);
  const rooms = () => p.evaluate(`Math.round(document.querySelector('#rooms').getBoundingClientRect().height)`);
  const tall = () => p.evaluate(`Math.round(document.querySelector('#my-ais').getBoundingClientRect().height)`);
  const before = [await rooms(), await tall()];
  await p.click('#ais-fold');
  await p.waitForSelector('#my-ais[data-folded="true"]');
  expect(await p.evaluate(`localStorage.getItem('office.ais.folded')`)).toBe('1');
  expect(await tall()).toBeLessThan(60);
  expect(await rooms()).toBeGreaterThan(before[0] + 100);
  // AI 셋이 같은 높이에 나란히 있고, 상태는 그대로 읽힌다(다른 시험들이 이 값으로 기다린다).
  expect(await p.evaluate(`new Set([...document.querySelectorAll('#my-ais .ai-row')].map((r) => Math.round(r.getBoundingClientRect().top))).size`)).toBe(1);
  expect(await p.count('#my-ais [data-ai][data-status]')).toBe(3);
  expect(await p.evaluate(`getComputedStyle(document.querySelector('#ai-manage').parentElement).display`)).toBe('none');
  // 접은 채로도 누르면 사용량 창이 뜬다.
  await p.click('#usage-open');
  await p.waitForSelector('#usage-pop');
  await p.evaluate(`(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true)`);
  await p.waitForFunction(`!document.querySelector('#usage-pop')`);
  await p.click('#ais-fold');
  await p.waitForSelector('#my-ais[data-folded="false"]');
  expect(await p.evaluate(`localStorage.getItem('office.ais.folded')`)).toBe('0');
  expect(await tall()).toBe(before[1]);
});

test('방 머리: 대화, 터미널, 분할은 한 덩어리로 붙고, 글자 크기와 폴더와 삭제는 떨어져 있다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#pane-talk');
  const gaps = await p.evaluate(`(() => { const r = ['#pane-talk', '#pane-term', '#pane-split', '#size', '#room-folder', '#room-delete'].map((s) => document.querySelector(s).getBoundingClientRect()); return r.slice(1).map((x, i) => Math.round(x.left - r[i].right)); })()`);
  // 전환 셋은 테두리를 함께 쓴다(-1). 전환과 단추 사이(24)는 단추끼리(12)의 두 배다. 글자 크기 단추는 전환과 폴더 사이에 있다.
  expect(gaps).toEqual([-1, -1, 24, 12, 12]);
  // 붙은 쪽 모서리는 각지고, 바깥쪽만 둥글다.
  expect(await p.evaluate(`[getComputedStyle(document.querySelector('#pane-talk')).borderTopRightRadius, getComputedStyle(document.querySelector('#pane-term')).borderTopLeftRadius, getComputedStyle(document.querySelector('#pane-talk')).borderTopLeftRadius]`)).toEqual(['0px', '0px', '6px']);
});

test('분할을 고르면 위에 대화, 아래에 터미널이 함께 보인다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#pane-split');
  await expect(p.locator('#pane-split')).toHaveText('분할');
  const box = (sel) => p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? [Math.round(r.top), Math.round(r.bottom), Math.round(r.height)] : null; })()`);
  // 처음에는 대화만 있다.
  expect(await p.count('#part-term')).toBe(0);
  const whole = await box('#part-talk');
  await p.click('#pane-split');
  await p.waitForSelector('#part-term');
  expect(await p.getAttribute('#pane-split', 'aria-pressed')).toBe('true');
  const talk = await box('#part-talk');
  const term = await box('#part-term');
  // 대화가 위, 터미널이 아래. 둘이 가운데 칸을 3:2로 나눠 가진다.
  expect(talk[1]).toBe(term[0]);
  expect(talk[2] + term[2]).toBe(whole[2]);
  expect(Math.abs(talk[2] / term[2] - 1.5)).toBeLessThan(0.02);
  // 대화의 입력칸과 터미널(또는 새 터미널 단추)이 함께 있다.
  expect(await p.count('#part-talk #msg')).toBe(1);
  await p.waitForSelector('#part-term #term-new');
  // 터미널만, 대화만으로 돌아갈 수 있다.
  await p.click('#pane-term');
  await p.waitForFunction(`!document.querySelector('#part-talk')`);
  expect((await box('#part-term'))[2]).toBe(whole[2]);
  await p.click('#pane-talk');
  await p.waitForFunction(`!document.querySelector('#part-term')`);
  expect(await box('#part-talk')).toEqual(whole);
});
