import fs from 'node:fs';
import { test, expect, inv, keep, keepMyAisExpanded, setText, createRoom, makeFast, chooseLanguage, restoreLanguage } from './fixtures.mjs';

test('영어 방에서 팀장이 영어로 답한다', async ({ tauriPage: p }) => {
  test.setTimeout(180000);
  const topic = 'English reply ' + crypto.randomUUID();
  const restoreMode = await keep(p, 'office.newroom.mode');
  const restoreAis = await keepMyAisExpanded(p);
  const restoreModels = await keep(p, 'office.models.refused');
  try {
    await p.evaluate("(localStorage.removeItem('office.newroom.mode'), true)");
    await chooseLanguage(p, 'en');
    await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 30000);
    await createRoom(p, topic, ['claude']);
    await makeFast(p, topic);
    await setText(p, '#msg', 'Reply with one short sentence.');
    await p.click('#send');
    await p.waitForFunction("!document.querySelector('#live') && !!document.querySelector('#log .theirs .bubble, #problem')", 120000);
    expect(await p.count('#problem')).toBe(0);
    const reply = await p.textContent('#log .theirs .bubble');
    expect(reply).toMatch(/[a-z]/i);
    expect(reply).not.toMatch(/[가-힣ㄱ-ㅎㅏ-ㅣ]/);
  } finally {
    try {
      const room = (await inv(p, 'room_list')).ok.find(room => room.topic === topic);
      if (room) {
        if (await p.count('#stop')) await p.click('#stop');
        expect(await inv(p, 'room_delete', { id: room.id })).toEqual({ ok: null });
        if (fs.existsSync(room.folder) && fs.readdirSync(room.folder).length === 0) fs.rmdirSync(room.folder);
      }
    } finally {
      await restoreLanguage(p, 'ko');
      await restoreModels();
      await restoreMode();
      await restoreAis();
    }
  }
});
