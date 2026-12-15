import { test, expect, inv, createRoom, openRoom, keep, keepSize, shortcut, openSections, aiReady, setText } from './fixtures.mjs';

// 오른쪽 칸: 오피스와 역할, 창 너비에 따른 확인 카드의 자리. 칸 전체를 옆으로 접는다. AI를 부르지 않는다. 방은 스스로 만들고 지운다.
const TOPIC = '칸 확인 방';
const OTHER = '칸 확인 옆 방';
const size = async (p, width, height = 900) => {
  expect(await inv(p, 'e2e_window', { action: 'size', width, height })).toEqual({ ok: true });
  await p.waitForFunction('innerWidth === ' + width);
};
const cardParent = "document.querySelector('#cards')?.closest('aside')?.id ?? null";
const waitPlace = (p, id) => p.waitForFunction('(' + cardParent + ') === ' + JSON.stringify(id));
const colWidths = (p) => p.evaluate("getComputedStyle(document.querySelector('.app')).gridTemplateColumns.split(' ').map((v) => Math.round(parseFloat(v)))");
const addCard = (p, n, roomId = room.id) => inv(p, 'confirm_add', { confirm: {
  id: crypto.randomUUID(), roomId, kind: 'run', summary: n + '번째 시험을 돌릴까요?',
  detail: 'echo ' + n, status: 'pending', result: null, createdAt: new Date(Date.now() + n).toISOString(), decidedAt: null,
} });
const reread = async (p) => {
  await openRoom(p, OTHER);
  await openRoom(p, TOPIC);
};
const cols = (p) => p.evaluate(`getComputedStyle(document.querySelector('.app')).gridTemplateColumns.split(' ').length`);
const infoWidth = (p) => p.evaluate(`Math.round(document.querySelector('#info').getBoundingClientRect().width)`);
const railed = (p) => p.evaluate(`document.querySelector('#info').hasAttribute('data-rail')`);
const rect = (p, sel) => p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); })()`);
let room;
// 접힘 상태는 기기에 남는다. 시험이 끝나면 처음 값으로 돌려놓는다.
let restoreRail;
let restoreSize;
let restoreAis;
let restoreOffice;
let restoreRoles;

test.beforeEach(async ({ tauriPage: p }) => {
  await p.waitForSelector('#settings');
  restoreSize = await keepSize(p);
  restoreOffice = await keep(p, 'office.mini.folded');
  restoreRoles = await keep(p, 'office.roles.folded');
  restoreAis = await keep(p, 'office.ais.folded');
  restoreRail = await keep(p, 'office.info.rail');
  await shortcut(p, 'Digit0', '0');
});

test.afterEach(async () => {
  await restoreRail?.();
  await restoreAis?.();
  await restoreSize?.();
  await restoreOffice?.();
  await restoreRoles?.();
});

test('오른쪽 칸을 옆으로 접으면 좁은 띠만 남고 대화 칸이 그만큼 넓어진다', async ({ tauriPage: p }) => {
  await p.waitForFunction(`!!document.querySelector('#my-ais [data-ai="claude"][data-status="ok"]')`, 30000);
  // 앞의 실행이 중간에 멈춰 남긴 방이 있으면 치운다.
  for (const r of (await inv(p, 'room_list')).ok.filter((x) => [TOPIC, OTHER].includes(x.topic))) await inv(p, 'room_delete', { id: r.id });
  await createRoom(p, OTHER, ['claude']);
  await createRoom(p, TOPIC, ['claude']);
  await size(p, 1440);
  room = (await inv(p, 'room_list')).ok.find((r) => r.topic === TOPIC);
  // 접어 둔 채로 떴으면 펴고 시작한다.
  if (await railed(p)) await p.click('#info-side');
  await openSections(p);
  await p.waitForSelector('#room-roles');
  await p.waitForSelector('#office-mini');
  // 위로 접던 단추와 그때의 한 줄은 없다. 접는 방법은 하나다.
  expect(await p.count('#info-fold')).toBe(0);
  expect(await p.count('#info-strip')).toBe(0);
  expect(await infoWidth(p)).toBe(340);
  const wide = { side: await rect(p, '#info-side'), chat: (await rect(p, 'main.chat'))[2] };
  // 접는 단추는 칸 맨 위, 작은 오피스 위에 있다.
  expect(wide.side[1] + wide.side[3]).toBeLessThanOrEqual((await rect(p, '#office-mini'))[1]);
  expect(wide.side.slice(2)).toEqual([38, 38]);
  expect(await p.count('#info-side svg.lucide-panel-right [fill="currentColor"]')).toBe(1);
  expect(await p.getAttribute('#info-side', 'aria-expanded')).toBe('true');

  await p.click('#info-side');
  await p.waitForFunction(`document.querySelector('#info').hasAttribute('data-rail')`);
  expect(await p.count('#room-roles')).toBe(0);
  expect(await p.count('#office-mini')).toBe(0);
  // 띠에는 역할의 그림과 상태 점이 세로로 놓인다.
  expect(await p.evaluate(`[...document.querySelectorAll('#info-rail li')].map((li) => li.dataset.role + ':' + !!li.querySelector('svg') + ':' + !!li.querySelector('.dot'))`)).toEqual(['lead:true:true', 'design:true:true', 'build:true:true', 'review:true:true']);
  expect(await p.evaluate(`new Set([...document.querySelectorAll('#info-rail li')].map((li) => Math.round(li.getBoundingClientRect().top))).size`)).toBe(4);
  expect(await p.getAttribute('#info-side', 'aria-expanded')).toBe('false');
  expect(await p.count('#info-side svg.lucide-panel-right')).toBe(1);
  expect(await p.count('#info-side svg [fill="currentColor"]')).toBe(0);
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

const railButtons = "[...document.querySelectorAll('nav.side button')].filter(b => b.offsetWidth).map(b => b.id)";
const leftRail = 'nav.side[data-rail]';

test('왼쪽 칸을 접으면 세 버튼과 하단 상태 줄이 보인다', async ({ tauriPage: p }) => {
  await size(p, 1440);
  if (await railed(p)) await p.click('#info-side');
  const buttonRect = () => p.evaluate("document.getElementById('side-rail').getBoundingClientRect().toJSON()");
  const before = await buttonRect();
  expect([before.width, before.height]).toEqual([38, 38]);
  expect(await p.count('#side-rail svg.lucide-panel-left [fill="currentColor"]')).toBe(1);
  const chat = (await rect(p, 'main.chat'))[2];
  expect(await p.getAttribute('#side-rail', 'aria-expanded')).toBe('true');
  const height = async (sel) => (await rect(p, sel))[3];
  const chatHeights = () => p.evaluate("['.app', 'main.chat', '#log'].map(sel => document.querySelector(sel).getBoundingClientRect().height)");
  const tall = await chatHeights();
  expect(await p.count('#statusbar')).toBe(1);
  expect(await height('#statusbar')).toBe(32);
  expect(await p.count('#bar-room')).toBe(1);
  expect(await p.count('#rail-ais')).toBe(0);
  await p.click('#side-rail');
  await p.waitForSelector(leftRail);
  expect(await buttonRect()).toEqual(before);
  expect((await rect(p, 'nav.side'))[2]).toBe(59);
  expect((await rect(p, 'main.chat'))[2]).toBe(chat + 241);
  expect(await p.getAttribute('#side-rail', 'aria-expanded')).toBe('false');
  expect(await p.count('#side-rail svg.lucide-panel-left')).toBe(1);
  expect(await p.count('#side-rail svg [fill="currentColor"]')).toBe(0);
  expect(await p.evaluate("localStorage.getItem('office.side.rail')")).toBe('1');
  expect(await p.evaluate(railButtons)).toEqual(['side-rail', 'settings', 'help']);
  expect(await p.evaluate(`['.version-area', '#new-room', '#rooms', '.fold-line', '#my-ais', '.brand-name']
    .map(sel => document.querySelector(sel).offsetWidth)`)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(await rect(p, '#statusbar')).toEqual([0, (await p.evaluate('innerHeight')) - 32, 1440, 32]);
  expect(await p.count('#statusbar #rail-ais')).toBe(1);
  expect(await chatHeights()).toEqual(tall);
  await p.click('#settings');
  await p.waitForSelector('#settings-sheet');
  expect(await p.count(leftRail)).toBe(1);
  await p.click('#settings-close');

  await p.click('#office-mini');
  await p.waitForSelector('.office:not(.mini)');
  expect((await rect(p, '.office:not(.mini)'))[2]).toBe(1440 - 59);
  expect(await p.count('#rail-ais')).toBe(1);
  const officeHeight = await height('.office:not(.mini)');
  for (const folded of [false, true]) {
    await p.click('#side-rail');
    expect(await p.count(leftRail)).toBe(Number(folded));
    expect(await height('.office:not(.mini)')).toBe(officeHeight);
    expect(await height('.app')).toBe(tall[0]);
  }
  await p.click('#view-chat');
  await p.click('#pane-split');
  const split = await chatHeights();
  for (const folded of [false, true]) {
    await p.click('#side-rail');
    expect(await p.count(leftRail)).toBe(Number(folded));
    expect(await chatHeights()).toEqual(split);
  }
  await p.click('#pane-talk');
  await p.click('#info-side');
  expect(await colWidths(p)).toEqual([59, 1322, 59]);
  await p.click('#info-side');
  await p.click(leftRail);
  await p.waitForFunction("!document.querySelector('#rail-ais')");
  expect(await p.count('#statusbar #bar-room')).toBe(1);
  expect(await chatHeights()).toEqual(tall);
  expect(await p.evaluate("localStorage.getItem('office.side.rail')")).toBe('0');
  expect(await p.getAttribute('#side-rail', 'aria-expanded')).toBe('true');
  await size(p, 1100);
  try {
    // innerWidth가 바뀐 뒤 방 머리의 줄바꿈도 적용되어야 높이가 확정된다.
    await p.waitForSelector('main.chat[data-head-wrap]');
    const narrow = await chatHeights();
    for (const folded of [true, false]) {
      await p.click('#side-rail');
      expect(await p.count(leftRail)).toBe(Number(folded));
      expect(await chatHeights()).toEqual(narrow);
    }
  } finally {
    await size(p, 1440);
  }
});

const cardsBelowRoles = "document.querySelector('#room-roles').getBoundingClientRect().bottom <= document.querySelector('#cards').getBoundingClientRect().top";
const cardButtonsFit = "[...document.querySelectorAll('#cards .card button')].every((b) => b.getBoundingClientRect().right <= b.closest('.card').getBoundingClientRect().right)";
const sectionButtons = (p, section) => p.evaluate(`[...document.querySelectorAll('#${section} button')].filter(b => b.offsetWidth).map(b => b.id)`);
const stored = (p, key) => p.evaluate(`localStorage.getItem(${JSON.stringify(key)})`);
const collapse = async (p, id) => {
  if (await p.count(`#${id}[aria-expanded="true"]`)) await p.click(`#${id}`);
};
const expectFoldAlignment = async (p) => {
  const [office, roles] = await p.evaluate(`['#office-fold', '#roles-fold'].map(sel => {
    const button = document.querySelector(sel);
    const svg = button.querySelector('svg').getBoundingClientRect();
    const text = document.createRange();
    text.selectNodeContents([...button.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()));
    return { left: svg.left, right: svg.right, textLeft: text.getBoundingClientRect().left };
  })`);
  for (const { right, textLeft } of [office, roles]) expect(right).toBeLessThan(textLeft);
  expect(Math.abs(office.left - roles.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(office.textLeft - roles.textLeft)).toBeLessThanOrEqual(1);
};

async function closeCards(p, count) {
  for (const c of (await inv(p, 'confirm_list', { roomId: room.id })).ok) {
    expect(await inv(p, 'confirm_decide', { id: c.id, approve: false, at: new Date().toISOString() })).toEqual({ ok: null });
  }
  await reread(p);
  for (let n = count; n > 0; n--) {
    await p.waitForFunction("document.querySelectorAll('#info [data-dismiss]').length === " + n);
    await p.click('#info [data-dismiss]');
  }
  await waitPlace(p, null);
}

test('카드는 창 너비와 배율에 상관없이 역할 아래에 있고 격자는 3열이다', async ({ tauriPage: p }) => {
  if (await railed(p)) await p.click('#info-side');
  for (const n of [1, 2, 3]) expect(await addCard(p, n)).toEqual({ ok: null });
  await reread(p);
  for (const width of [1440, 1200, 1100]) {
    await size(p, width);
    await waitPlace(p, 'info');
    expect(await colWidths(p)).toEqual([300, width - 640, 340]);
    expect(await p.evaluate(cardsBelowRoles)).toBe(true);
    expect(await p.evaluate(`[...document.querySelectorAll('#info .card .row')].every(row => {
      const buttons = [...row.querySelectorAll('button')];
      const [run, remember, later] = buttons.map(button => button.getBoundingClientRect());
      return buttons.length === 3 && run.bottom <= remember.top && remember.top === later.top
        && Math.abs(remember.width - later.width) <= 1 && Math.abs(run.width - row.clientWidth) <= 1
        && buttons.every(button => button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight);
    })`)).toBe(true);
  }
  await size(p, 1440);
  await shortcut(p, 'Equal', '=');
  await p.waitForFunction('Math.abs(innerWidth - 1440 / 1.15) <= 1');
  expect(await cols(p)).toBe(3);
  expect(await p.evaluate(cardParent)).toBe('info');
  expect(await p.evaluate(cardsBelowRoles)).toBe(true);
  await shortcut(p, 'Digit0', '0');
  await p.waitForFunction('innerWidth === 1440');

  await p.click('#info-side');
  expect(await colWidths(p)).toEqual([300, 1081, 59]);
  await expect(p.locator('#rail-cards')).toHaveText('3');
  expect(await p.evaluate("document.querySelector('#rail-cards').getBoundingClientRect().top > document.querySelector('#info-rail').getBoundingClientRect().bottom")).toBe(true);
  await openRoom(p, OTHER);
  await p.waitForFunction("!document.querySelector('#rail-cards')");
  await openRoom(p, TOPIC);
  await expect(p.locator('#rail-cards')).toHaveText('3');
  expect(await railed(p)).toBe(true);
  await p.click('#rail-cards');
  await waitPlace(p, 'info');
  expect(await p.evaluate(cardsBelowRoles)).toBe(true);

  await p.click('#side-rail');
  expect(await colWidths(p)).toEqual([59, 1041, 340]);
  await size(p, 1100);
  await p.click('#info-side');
  expect(await colWidths(p)).toEqual([59, 982, 59]);
  await p.click('#info-side');
  await p.click('#side-rail');
  await size(p, 1440);

  await p.click('#office-mini');
  await p.waitForSelector('.office:not(.mini)');
  expect((await rect(p, '.office:not(.mini)'))[2]).toBe(1440 - 300);
  await p.click('#view-chat');
  await waitPlace(p, 'info');
  const before = await colWidths(p);
  await closeCards(p, 3);
  expect(await colWidths(p)).toEqual(before);
});

const roleStates = (p, selector) => p.evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(li => [
  li.dataset.role, li.dataset.state, li.title, li.querySelector('svg').getAttribute('class'),
  li.querySelector('.dot').className, li.querySelector('.dot').hasAttribute('title'),
])`);

test('팀 방의 역할을 접으면 이름, 셰브론, 바꾸기와 상태 줄만 남는다', async ({ tauriPage: p }) => {
  const rail = await rect(p, '#info-side');
  await collapse(p, 'roles-fold');
  expect(await p.count('#room-roles[data-folded="true"]')).toBe(1);
  expect(await p.count('#room-roles .roles')).toBe(0);
  expect(await sectionButtons(p, 'room-roles')).toEqual(['roles-fold', 'roles-edit']);
  await expect(p.locator('#roles-fold')).toHaveText('역할');
  expect(await p.getAttribute('#roles-fold', 'aria-expanded')).toBe('false');
  expect(await p.count('#roles-fold svg.lucide-chevron-down')).toBe(1);
  expect(await stored(p, 'office.roles.folded')).toBe('1');
  expect((await rect(p, '#room-roles > .row'))[3]).toBe(38);
  const strip = '#room-roles #roles-strip li';
  const states = await roleStates(p, strip);
  expect(states.map(([role]) => role)).toEqual(['lead', 'design', 'build', 'review']);
  const bounds = await p.evaluate(`[...document.querySelectorAll('${strip}')].map(li => {
    const { left, top, right } = li.getBoundingClientRect();
    return { left, top, right };
  })`);
  expect(bounds.every(({ top }) => Math.abs(top - bounds[0].top) <= 1)).toBe(true);
  expect(await p.evaluate("document.querySelector('#roles-strip').getBoundingClientRect().height")).toBeLessThanOrEqual(24);
  expect(await p.evaluate(`Math.abs(document.querySelector('${strip}').getBoundingClientRect().left
    - document.querySelector('#roles-fold svg').getBoundingClientRect().left)`)).toBeLessThanOrEqual(1);
  expect(await p.evaluate(`Math.abs(document.querySelector('${strip}:last-child').getBoundingClientRect().right
    - document.querySelector('#roles-edit').getBoundingClientRect().right)`)).toBeLessThanOrEqual(1);
  await p.click('#info-side');
  expect(await roleStates(p, '#info-rail li')).toEqual(states);
  await p.click('#info-side');
  expect(await rect(p, '#info-side')).toEqual(rail);
  await p.click('#roles-fold');
  expect(await p.count('#room-roles .roles li')).toBe(4);
  expect(await p.count('#roles-strip')).toBe(0);
  expect(await stored(p, 'office.roles.folded')).toBe('0');
  expect(await p.count('#roles-fold svg.lucide-chevron-up')).toBe(1);
  expect(await rect(p, '#info-side')).toEqual(rail);
});

test('1:1 방의 역할을 접으면 팀으로, 사용량과 새 대화가 숨는다', async ({ tauriPage: p }) => {
  await p.click('#new-room');
  await aiReady(p);
  await p.click('#new-mode-solo');
  await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="claude"]').click(), true)`);
  await setText(p, '#new-topic', '칸 확인 1:1');
  await p.click('#new-create');
  await p.waitForSelector('#room-solo');
  try {
    await collapse(p, 'roles-fold');
    await expectFoldAlignment(p);
    expect(await sectionButtons(p, 'room-solo')).toEqual(['roles-fold', 'roles-edit']);
    expect(await p.count('#to-team, #room-solo .meter, #room-solo [data-renew]')).toBe(0);
    const strip = '#room-solo #roles-strip li';
    expect((await roleStates(p, strip)).map(([role]) => role)).toEqual(['lead']);
    expect(await p.evaluate(`Math.abs(document.querySelector('${strip}').getBoundingClientRect().left
      - document.querySelector('#roles-fold svg').getBoundingClientRect().left)`)).toBeLessThanOrEqual(1);
    await p.click('#roles-fold');
    expect(await p.count('#roles-strip')).toBe(0);
    expect(await p.count('#to-team')).toBe(1);
    expect(await p.count('#room-solo .meter')).toBe(1);
  } finally {
    await p.click('#room-delete');
    await p.click('#delete-confirm');
    await openRoom(p, TOPIC);
  }
});

test('오피스를 접으면 작은 오피스가 사라지고 역할이 올라온다', async ({ tauriPage: p }) => {
  await expect(p.locator('#office-fold')).toHaveText('오피스');
  expect((await rect(p, '#office-fold'))[1]).toBe((await rect(p, '#info-side'))[1]);
  const before = (await rect(p, '#room-roles'))[1];
  await p.click('#office-fold');
  expect(await p.count('#office-mini')).toBe(0);
  expect(await stored(p, 'office.mini.folded')).toBe('1');
  expect(Math.abs(before - (await rect(p, '#room-roles'))[1] - 272)).toBeLessThanOrEqual(1);
  await p.click('#office-fold');
  await p.waitForSelector('#office-mini[data-ready]');
  const [mini, canvas] = await p.evaluate(`['#office-mini', '#office-mini canvas'].map(sel => {
    const el = document.querySelector(sel);
    return [el.clientWidth, el.clientHeight];
  })`);
  expect(Math.abs(mini[0] - canvas[0])).toBeLessThanOrEqual(1);
  expect(Math.abs(mini[1] - canvas[1])).toBeLessThanOrEqual(1);
});

test('오른쪽 띠와 오피스, 역할의 접힘은 서로 독립이다', async ({ tauriPage: p }) => {
  const ids = ['office-fold', 'roles-fold'];
  const railKey = 'office.info.rail';
  const before = await stored(p, railKey);
  for (const id of ids) await collapse(p, id);
  await expectFoldAlignment(p);
  expect(await stored(p, railKey)).toBe(before);
  await p.click('#info-side');
  expect(await p.count('#office-fold, #roles-fold')).toBe(0);
  await p.click('#info-side');
  for (const id of ids) expect(await p.getAttribute('#' + id, 'aria-expanded')).toBe('false');
  expect(await stored(p, 'office.mini.folded')).toBe('1');
  expect(await stored(p, 'office.roles.folded')).toBe('1');
  await openSections(p);
  expect(await stored(p, railKey)).toBe('0');
});

test('두 섹션을 접으면 카드가 올라오고 마지막 카드까지 스크롤된다', async ({ tauriPage: p }) => {
  await size(p, 1440, 640);
  try {
    for (let n = 1; n <= 6; n++) expect(await addCard(p, n)).toEqual({ ok: null });
    await reread(p);
    await collapse(p, 'office-fold');
    await collapse(p, 'roles-fold');
    expect(await p.count('#roles-strip')).toBe(1);
    const [ , top, , height] = await rect(p, '#room-roles > .row');
    expect((await rect(p, '#cards'))[1] - (top + height)).toBeLessThanOrEqual(60);
    expect(await p.evaluate("document.querySelector('#info').scrollHeight > document.querySelector('#info').clientHeight")).toBe(true);
    expect(await p.evaluate(`(() => {
      const info = document.querySelector('#info');
      info.scrollTop = info.scrollHeight;
      return document.querySelector('#cards .card:last-child').getBoundingClientRect().bottom <= info.getBoundingClientRect().bottom;
    })()`)).toBe(true);
    expect(await p.evaluate(cardButtonsFit)).toBe(true);
    await closeCards(p, 6);
  } finally {
    await size(p, 1440);
  }
});

test('오피스와 띠를 접고 펴도 오른쪽 띠 단추 자리가 같다', async ({ tauriPage: p }) => {
  const before = await rect(p, '#info-side');
  await collapse(p, 'office-fold');
  expect(await rect(p, '#info-side')).toEqual(before);
  await p.click('#info-side');
  expect(await rect(p, '#info-side')).toEqual(before);
  await p.click('#info-side');
  await openSections(p);
  expect(await rect(p, '#info-side')).toEqual(before);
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

test('방 머리: 대화, 터미널, 분할은 한 덩어리로 붙고, 폴더와 삭제는 떨어져 있다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#pane-talk');
  const gaps = await p.evaluate(`(() => { const r = ['#pane-talk', '#pane-term', '#pane-split', '#room-folder', '#room-delete'].map((s) => document.querySelector(s).getBoundingClientRect()); return r.slice(1).map((x, i) => Math.round(x.left - r[i].right)); })()`);
  // 전환 셋은 테두리를 함께 쓴다(-1). 전환과 단추 사이(24)는 단추끼리(12)의 두 배다.
  expect(gaps).toEqual([-1, -1, 24, 12]);
  // 붙은 쪽 모서리는 각지고, 바깥쪽만 둥글다.
  expect(await p.evaluate(`[getComputedStyle(document.querySelector('#pane-talk')).borderTopRightRadius, getComputedStyle(document.querySelector('#pane-term')).borderTopLeftRadius, getComputedStyle(document.querySelector('#pane-talk')).borderTopLeftRadius]`)).toEqual(['0px', '0px', '6px']);
  const narrow = await p.evaluate(`(() => {
    const chat = document.querySelector('main.chat');
    const head = chat.querySelector('header.head');
    const flags = ['data-head-wrap', 'data-head-tight', 'data-head-icons'].filter(name => !chat.hasAttribute(name));
    for (const flag of flags) chat.setAttribute(flag, '');
    head.style.width = '240px';
    try {
      const [tab, folder, remove] = ['#pane-talk', '#room-folder', '#room-delete'].map(s => head.querySelector(s).getBoundingClientRect());
      return [Math.round(tab.width), Math.round(tab.height), folder.top > tab.top, Math.round(remove.top - folder.top)];
    } finally {
      head.style.removeProperty('width');
      for (const flag of flags) chat.removeAttribute(flag);
    }
  })()`);
  expect(narrow).toEqual([38, 38, true, 0]);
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

test('펼친 상태 줄에 답을 기다리는 카드 수가 보인다', async ({ tauriPage: p }) => {
  const other = (await inv(p, 'room_list')).ok.find(r => r.topic === OTHER);
  const rereadOther = async () => {
    await openRoom(p, TOPIC);
    await openRoom(p, OTHER);
  };
  await openRoom(p, OTHER);
  await expect(p.locator('#bar-room')).toHaveText('');
  for (const n of [4, 5]) expect(await addCard(p, n, other.id)).toEqual({ ok: null });
  await rereadOther();
  await expect(p.locator('#bar-room .bar-cards')).toHaveText('확인 대기 2');
  const list = (await inv(p, 'confirm_list', { roomId: other.id })).ok;
  for (const card of list) {
    expect(await inv(p, 'confirm_decide', { id: card.id, approve: false, at: new Date().toISOString() })).toEqual({ ok: null });
  }
  await rereadOther();
  await expect(p.locator('#bar-room')).toHaveText('');
  await p.click('#side-rail');
  expect(await p.count('#bar-room')).toBe(0);
});

test('왼쪽 띠와 상태 줄은 두 너비, 두 높이, 다섯 배율에서 넘치지 않는다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#my-ais [data-status="ok"][data-used]', 30000);
  await openRoom(p, TOPIC);
  expect(await addCard(p, 1)).toEqual({ ok: null });
  await reread(p);
  await expect(p.locator('#bar-room .bar-cards')).toHaveText('확인 대기 1');
  try {
    for (const width of [1100, 1440]) {
      for (const height of [640, 900]) {
        expect(await inv(p, 'e2e_window', { action: 'size', width, height })).toEqual({ ok: true });
        for (const percent of [100, 90, 85, 115, 125]) {
          await shortcut(p, 'Digit0', '0');
          for (let n = 0; n < ({ 85: 2, 90: 1, 100: 0, 115: 1, 125: 2 }[percent]); n++) {
            await shortcut(p, percent < 100 ? 'Minus' : 'Equal', percent < 100 ? '-' : '+');
          }
          await p.waitForFunction(`Math.abs(innerWidth - ${width * 100 / percent}) <= 1`);
          expect(await p.evaluate(`(() => {
            const brand = document.querySelector('.brand');
            return brand.lastElementChild.getBoundingClientRect().right <= brand.getBoundingClientRect().right + 1;
          })()`), `브랜드 ${width} × ${height} ${percent}%`).toBe(true);
          const heights = () => p.evaluate(`new Promise(resolve => {
            const read = () => resolve(['.app', 'main.chat', '#log'].map(sel => document.querySelector(sel).getBoundingClientRect().height));
            // 가려진 웹뷰에서는 화면 갱신 콜백이 멈출 수 있다.
            const fallback = setTimeout(read, 250);
            requestAnimationFrame(() => requestAnimationFrame(() => {
              clearTimeout(fallback);
              read();
            }));
          })`);
          const before = await heights();
          for (const folded of [false, true]) {
            if (folded) {
              await p.click('#side-rail');
              expect(await p.evaluate(railButtons)).toEqual(['side-rail', 'settings', 'help']);
            }
            expect(await p.evaluate(`(() => {
              const bounds = sel => document.querySelector(sel).getBoundingClientRect();
              const fits = (r, b) => r.left >= b.left - 1 && r.top >= b.top - 1 && r.right <= b.right + 1 && r.bottom <= b.bottom + 1;
              const rail = bounds('nav.side'), bar = bounds('#statusbar');
              const parts = [...document.querySelectorAll('#bar-global button, #bar-room > span, .rail-ai, .rail-ai > *, #rail-ai-manage')]
                .filter(el => el.getClientRects().length);
              return fits(bar, { left: 0, top: 0, right: innerWidth, bottom: innerHeight })
                && ['#side-rail', '#settings', '#help'].every(sel => fits(bounds(sel), rail))
                && parts.every(el => fits(el.getBoundingClientRect(), bar))
                && fits(bounds('#send'), bounds('main.chat'));
            })()`), `${width} × ${height} ${percent}% / 접힘 ${folded}`).toBe(true);
            expect(await heights(), `${width} × ${height} ${percent}% / 접힘 ${folded}`).toEqual(before);
          }
          await p.click('#side-rail');
        }
      }
    }
  } finally {
    await shortcut(p, 'Digit0', '0');
    await size(p, 1440);
  }
});

test('만든 방 둘을 지운다', async ({ tauriPage: p }) => {
  for (const topic of [TOPIC, OTHER]) {
    await openRoom(p, topic);
    await p.click('#room-delete');
    await p.click('#delete-confirm');
    await p.waitForFunction(`![...document.querySelectorAll('#rooms .room b')].some((b) => b.textContent === ${JSON.stringify(topic)})`);
  }
});
