import fs from 'node:fs';
import { test, expect, languageAtStartup, restartLangFile, restoreLanguage, restorePaneState } from './fixtures.mjs';

test('다시 켜면 첫 화면부터 영어로 보인다', async ({ tauriPage: p }) => {
  // en.spec이 남긴 원래 값을 보관한다. 중단됐으면 이 시험을 실행해 복구한다.
  const original = JSON.parse(fs.readFileSync(restartLangFile, 'utf8'));
  try {
    expect(languageAtStartup(p)).toMatchObject({ lang: 'en', saved: 'en', newRoom: 'New room', settings: 'Settings' });
  } finally {
    // 전역 복구가 이번 실행에서 읽은 en을 다시 쓰기 전에 먼저 끝낸다.
    await restorePaneState(p);
    await restoreLanguage(p, original);
    fs.unlinkSync(restartLangFile);
  }
});
