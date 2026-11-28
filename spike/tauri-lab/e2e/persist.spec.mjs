import fs from 'node:fs';
import { test, expect, inv } from './fixtures.mjs';
test('앱을 껐다 켜도 저장한 내용이 남는다', async ({ tauriPage: p }) => {
  const token = fs.readFileSync(new URL('./.token', import.meta.url), 'utf8');
  expect((await inv(p, 'db_list')).ok).toContain(token);
});
