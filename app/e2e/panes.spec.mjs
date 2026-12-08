import { test, expect, inv, createRoom, openRoom } from './fixtures.mjs';

// 오른쪽 칸: 오피스와 역할, 창 너비에 따른 확인 카드의 자리. 칸 전체를 옆으로 접는다. AI를 부르지 않는다. 방은 스스로 만들고 지운다.
const TOPIC = '칸 확인 방';
const OTHER = '칸 확인 옆 방';
const size = async (p, width) => {
  expect(await inv(p, 'e2e_window', { action: 'size', width, height: 900 })).toEqual({ ok: true });
  await p.waitForFunction('innerWidth === ' + width);
};
const cardParent = "document.querySelector('#cards')?.closest('aside')?.id ?? null";
const waitPlace = (p, id) => p.waitForFunction('(' + cardParent + ') === ' + JSON.stringify(id));
const colWidths = (p) => p.evaluate("getComputedStyle(document.querySelector('.app')).gridTemplateColumns.split(' ').map((v) => Math.round(parseFloat(v)))");
const addCard = (p, n) => inv(p, 'confirm_add', { confirm: {
  id: crypto.randomUUID(), roomId: room.id, kind: 'run', summary: n + '번째 시험을 돌릴까요?',
  detail: 'echo ' + n, status: 'pending', result: null, createdAt: new Date(Date.now() + n).toISOString(), decidedAt: null,
} });
const reread = async (p) => {
  await openRoom(p, OTHER);
  await openRoom(p, TOPIC);
};
const pickSize = (p, id) => p.evaluate('(document.querySelector(\'#size-menu [data-item="' + id + '"]\').click(), true)');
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
  for (const r of (await inv(p, 'room_list')).ok.filter((x) => [TOPIC, OTHER].includes(x.topic))) await inv(p, 'room_delete', { id: r.id });
  await createRoom(p, OTHER, ['claude']);
  await createRoom(p, TOPIC, ['claude']);
  await p.click('#size');
  await p.waitForSelector('#size-menu');
  await pickSize(p, 'normal');
  await p.click('#size');
  await size(p, 1440);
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
  expect(await p.count(".app[data-cardcol]")).toBe(0);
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

test('넓은 창에서는 카드 칸이 따로 생기고, 좁은 창에서는 역할 아래에, 좁은 창의 띠에서는 수만 남는다', async ({ tauriPage: p }) => {
  for (const n of [1, 2, 3]) expect(await addCard(p, n)).toEqual({ ok: null });
  await reread(p);
  await waitPlace(p, 'card-col');
  expect(await p.count('.app[data-cardcol]')).toBe(1);
  expect(await colWidths(p)).toEqual([300, 460, 340, 340]);
  const [left, , width] = await rect(p, 'main.chat');
  expect((await rect(p, '#card-col'))[0]).toBe(left + width);
  expect(await infoWidth(p)).toBe(340);
  expect(await p.count('#info #room-roles, #info #office-mini')).toBe(2);
  expect(await p.getAttribute('#card-col', 'aria-label')).toBe('확인 카드');
  expect(await p.evaluate("[...document.querySelectorAll('#cards .card button')].every((b) => b.getBoundingClientRect().right <= b.closest('.card').getBoundingClientRect().right)")).toBe(true);

  await p.click('#info-side');
  await p.waitForSelector('#info[data-rail]');
  expect(await p.evaluate(cardParent)).toBe('card-col');
  expect(await colWidths(p)).toEqual([300, 741, 340, 59]);
  expect(await p.count('#rail-cards')).toBe(0);

  await size(p, 1200);
  expect(await p.evaluate(cardParent)).toBe('card-col');
  expect(await colWidths(p)).toEqual([300, 501, 340, 59]);

  await p.click('#info-rail');
  await waitPlace(p, 'info');
  expect(await cols(p)).toBe(3);
  expect(await p.count('#card-col')).toBe(0);
  expect(await p.evaluate("document.querySelector('#room-roles').getBoundingClientRect().bottom <= document.querySelector('#cards').getBoundingClientRect().top")).toBe(true);

  await p.click('#info-side');
  await waitPlace(p, 'card-col');
  await size(p, 1100);
  await p.waitForSelector('#rail-cards');
  expect(await p.evaluate(cardParent)).toBeNull();
  expect(await cols(p)).toBe(3);
  await expect(p.locator('#rail-cards')).toHaveText('3');
  expect(await p.evaluate("document.querySelector('#rail-cards').getBoundingClientRect().top > document.querySelector('#info-rail').getBoundingClientRect().bottom")).toBe(true);
  await p.click('#rail-cards');
  await waitPlace(p, 'info');
  expect(await railed(p)).toBe(false);

  await size(p, 1400);
  await waitPlace(p, 'card-col');
  expect((await rect(p, 'main.chat'))[2]).toBe(420);
  expect(await p.evaluate("(() => { const main = document.querySelector('main.chat'); return main.scrollWidth <= main.clientWidth && document.querySelector('#send').getBoundingClientRect().right <= main.getBoundingClientRect().right; })()")).toBe(true);

  await size(p, 1440);
  await p.click('#size');
  await p.waitForSelector('#size-menu');
  await pickSize(p, 'large');
  await p.waitForFunction('innerWidth < 1400');
  await waitPlace(p, 'info');
  await p.click('#size');
  await p.click('#info-side');
  await waitPlace(p, 'card-col');
  await p.click('#info-rail');
  await waitPlace(p, 'info');
  await p.click('#size');
  await p.waitForSelector('#size-menu');
  await pickSize(p, 'normal');
  await p.waitForFunction('innerWidth === 1440');
  await waitPlace(p, 'card-col');
  await p.click('#size');

  await p.waitForSelector('#office-mini');
  await p.click('#office-mini');
  await p.waitForSelector('.office:not(.mini)');
  expect(await p.count('#card-col, .app[data-cardcol]')).toBe(0);
  expect((await rect(p, '.office:not(.mini)'))[2]).toBe(1440 - 300);
  await p.click('#view-chat');
  await waitPlace(p, 'card-col');

  const sides = [(await rect(p, 'nav.side'))[2], await infoWidth(p)];
  for (const c of (await inv(p, 'confirm_list', { roomId: room.id })).ok) {
    expect(await inv(p, 'confirm_decide', { id: c.id, approve: false, at: new Date().toISOString() })).toEqual({ ok: null });
  }
  await reread(p);
  for (const n of [3, 2, 1]) {
    await p.waitForFunction("document.querySelectorAll('#card-col [data-dismiss]').length === " + n);
    await p.click('#card-col [data-dismiss]');
  }
  await waitPlace(p, null);
  expect(await p.count('#card-col, .app[data-cardcol]')).toBe(0);
  expect(await cols(p)).toBe(3);
  expect([(await rect(p, 'nav.side'))[2], await infoWidth(p)]).toEqual(sides);
});

test('카드 칸이 사라져 대화 칸이 넓어져도 보던 자리를 지킨다', async ({ tauriPage: p }) => {
  expect(await addCard(p, 1)).toEqual({ ok: null });
  for (let n = 1; n <= 40; n++) {
    const message = {
      id: crypto.randomUUID(), roomId: room.id, author: 'user', ai: null, role: null,
      body: n + '번째 말 ' + '창의 너비에 따라 줄이 바뀌는 대화입니다. '.repeat(8),
      createdAt: new Date(Date.now() + n).toISOString(), attachments: [],
    };
    expect((await inv(p, 'message_add', { message })).ok).toBe(n);
  }
  await reread(p);
  await waitPlace(p, 'card-col');
  await p.waitForFunction("document.querySelectorAll('#log .line').length === 40");
  const bottom = "(() => { const log = document.querySelector('#log'); return log.scrollHeight - log.scrollTop - log.clientHeight < 80; })()";
  await p.waitForFunction(bottom);
  await size(p, 1300);
  await waitPlace(p, 'info');
  await p.waitForFunction(bottom);

  await size(p, 1440);
  await waitPlace(p, 'card-col');
  const { id, offset } = await p.evaluate(`(() => {
    const log = document.querySelector('#log');
    log.scrollTop = (log.scrollHeight - log.clientHeight) / 2;
    log.dispatchEvent(new Event('scroll'));
    const top = log.getBoundingClientRect().top;
    const line = [...log.children].find((el) => el.getBoundingClientRect().bottom > top);
    return { id: line.id, offset: line.getBoundingClientRect().top - top };
  })()`);
  await p.waitForSelector('#to-end');
  await size(p, 1300);
  await waitPlace(p, 'info');
  await p.waitForFunction("Math.abs(document.getElementById(" + JSON.stringify(id) + ").getBoundingClientRect().top - document.querySelector('#log').getBoundingClientRect().top - " + offset + ") <= 2");
  await size(p, 1440);
  await waitPlace(p, 'card-col');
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

test('만든 방 둘을 지운다', async ({ tauriPage: p }) => {
  for (const topic of [TOPIC, OTHER]) {
    await openRoom(p, topic);
    await p.click('#room-delete');
    await p.click('#delete-confirm');
    await p.waitForFunction(`![...document.querySelectorAll('#rooms .room b')].some((b) => b.textContent === ${JSON.stringify(topic)})`);
  }
  // 접힘 상태를 처음 값으로 돌려놓는다.
  await p.evaluate(`(${JSON.stringify(railWas ?? null)} === null ? localStorage.removeItem('office.info.rail') : localStorage.setItem('office.info.rail', ${JSON.stringify(railWas ?? '0')}), true)`);
});
