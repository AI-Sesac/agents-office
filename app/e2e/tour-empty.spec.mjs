import fs from 'node:fs';
import { test, expect, inv, keep, shortcut, openTour, tourStep, nextTour, deleteSample, DATA } from './fixtures.mjs';

const folders = (base) => fs.existsSync(base) ? fs.readdirSync(base).sort() : [];

test('빈 자료는 자동 시드를 하지 않고 시작 가이드에서 샘플 방을 열고 삭제한다', async ({ tauriPage: p }) => {
  await p.waitForSelector('#empty-tour');
  const widths = await p.evaluate(`[...document.querySelectorAll('#empty > button')].map(button => Math.round(button.getBoundingClientRect().width))`);
  expect(widths).toEqual([180, 180]);
  const restore = await keep(p, 'office.tour');
  const saved = () => p.evaluate("localStorage.getItem('office.tour')");
  const initial = await saved();
  const base = (await inv(p, 'base_folder')).ok;
  expect(base).toBe(DATA + '/rooms');
  const before = folders(base);
  try {
    expect(await inv(p, 'tour_auto')).toEqual({ ok: false });
    expect(await inv(p, 'room_list')).toEqual({ ok: [] });
    expect(await p.count('.tour')).toBe(0);
    expect(await saved()).toBe(initial);

    await p.click('#empty-tour');
    await tourStep(p, 1, '#log');
    await expect(p.locator('#topic')).toHaveText('시작 가이드');
    await p.waitForFunction("document.querySelectorAll('#log .bubble').length === 5");
    expect(await p.count('#msg, #pane-term, #room-folder, #roles-edit')).toBe(0);
    expect(await p.count('#sample-new')).toBe(1);
    const { id } = (await inv(p, 'room_list')).ok[0];
    const message = { id: 'sample-test', roomId: id, author: 'user', body: '시험', createdAt: new Date().toISOString() };
    expect(await inv(p, 'message_add', { message })).toEqual({ err: 'sample_room' });
    expect(await inv(p, 'room_open_folder', { id })).toEqual({ err: 'sample_room' });
    expect(folders(base)).toEqual(before);

    for (const [index, selector] of ['#log [data-role="review"]', '#room-roles', '.office.mini', '#my-ais', '.brand .tools', '#sample-new'].entries()) {
      await nextTour(p);
      await tourStep(p, index + 2, selector);
    }
    expect(await p.evaluate(`(() => {
      const target = document.querySelector('#sample-new');
      const box = target.getBoundingClientRect();
      return target.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })()`)).toBe(true);
    await p.click('#sample-new');
    await p.waitForSelector('#new-topic');
    expect(await p.count('.tour')).toBe(0);
    expect(await saved()).toBe('done');
    await p.click('#new-cancel');

    await deleteSample(p);
    await p.waitForSelector('#empty-tour');
    await openTour(p);
    const rooms = (await inv(p, 'room_list')).ok;
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({ kind: 'sample', topic: '시작 가이드' });
    expect(rooms[0].id).not.toBe(id);
    const esc = await p.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))");
    expect(esc).toBe(false);
    await p.waitForFunction("!document.querySelector('.tour')");
    expect(await saved()).toBe('done');
  } finally {
    if (await p.count('.tour')) await shortcut(p, 'Escape', 'Escape', false);
    if (await p.count('#new-cancel')) await p.click('#new-cancel');
    await deleteSample(p);
    await restore();
  }
  expect(await inv(p, 'room_list')).toEqual({ ok: [] });
  expect(folders(base)).toEqual(before);
  expect(await saved()).toBe(initial);
});
