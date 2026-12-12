import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const cards = {
  delete: ['Delete the old draft?', 'old/지난 초안.txt'],
  export: ['Export the final draft?', 'final/최종 초안.txt'],
  install: ['Install the packages?', 'npm install'],
  uninstall: ['Remove the package?', 'npm uninstall example'],
  publish: ['Publish the release?', 'npm publish'],
  pay: ['Buy extra storage?', 'example purchase'],
  run: ['Run the checks?', 'npm test'],
  start: ['Start the preview?', 'npm start'],
  plan: ['Proceed with the draft?', 'Review the outline and prepare the draft.'],
  halt: ['Pause the work?', 'Wait for the revised outline.'],
  browse: ['Open the reference?', 'https://example.com/reference'],
};

export async function seedChat(invoke, room) {
  const createdAt = new Date().toISOString();
  await invoke('room_create', { room });
  mkdirSync(path.join(room.folder, 'old'), { recursive: true });
  writeFileSync(path.join(room.folder, cards.delete[1]), 'draft');
  for (const [author, body, extra] of [
    ['user', 'Please review the draft.'],
    ['ai', 'The outline is ready.\n\n- Review the draft\n- Confirm the changes', { took: 72 }],
    ['app', 'The team added a draft to the workspace.'],
    ['user', 'Check the updated outline as well.'],
  ]) {
    assert.ok(await invoke('message_add', { message: {
      id: randomUUID(), roomId: room.id, author, body, createdAt, attachments: [],
      ai: author === 'ai' ? 'claude' : null, role: author === 'ai' ? 'lead' : null, ...extra,
    } }));
  }
  for (const [kind, [summary, detail]] of Object.entries(cards)) {
    await invoke('confirm_add', { confirm: { id: randomUUID(), roomId: room.id, kind, summary, detail, createdAt } });
  }
}

export async function checkChat({ page, dataDir, room, check, click, visible }) {
  await click(`#rooms [data-room="${room.id}"]`);
  if (await page.locator('#info[data-rail]').count()) await click('#info-side');
  await visible('#log .theirs .bubble');
  assert.equal(await page.locator('#cards .card').count(), Object.keys(cards).length);
  for (const kind of Object.keys(cards)) {
    const card = `#cards [data-kind="${kind}"]`;
    await page.locator(`${card} details`).evaluateAll(els => els.forEach(el => { el.open = true; }));
    await page.locator(card).evaluate(el => el.scrollIntoView({ block: 'center' }));
    await check(`card-${kind}`, card, [
      `${card} > b`, `${card} .effect`, `${card} [data-approve]`, `${card} [data-later]`,
      `${card} ${['delete', 'export'].includes(kind) ? '.files' : 'pre'}`,
      ...(['run', 'browse'].includes(kind) ? [`${card} [data-remember]`] : []),
    ]);
  }

  await page.locator('#log .mine').first().evaluate(el => el.scrollIntoView({ block: 'start' }));
  await check('chat', '#log', ['#log .mine .bubble']);
  const reply = '#log .theirs .bubble > p:first-child';
  await page.locator(reply).first().evaluate(el => el.scrollIntoView({ block: 'center' }));
  await check('chat-reply', '#log', [reply]);
  await page.locator('#log [data-app-line]').evaluate(el => el.scrollIntoView({ block: 'center' }));
  await check('chat-note', '#log', ['#log [data-app-line]']);
  await page.locator('#map .tick').first().focus();
  await check('chat-map', '#map-list', ['#map-find', '#map-list [data-map-row]']);
  await page.locator('#msg').focus();
  const finish = path.join(dataDir, 'finish-turn');
  rmSync(finish, { force: true });
  try {
    await page.locator('#msg').fill('Check the draft again.');
    await click('#send');
    await page.waitForFunction(() => document.querySelector('#live .note')?.textContent.includes('npm test'));
    await page.locator('#live .note').evaluate(el => el.scrollIntoView({ block: 'nearest' }));
    await check('chat-tool', '#live', ['#live .note', '#elapsed']);
  } finally {
    writeFileSync(finish, '');
  }
  await visible('#problem[data-problem="server"]');
  await page.locator('#problem').evaluate(el => el.scrollIntoView({ block: 'nearest' }));
  await check('chat-error', '#problem', ['#problem-who', '#problem > span', '#retry']);
}
