import { test, expect, inv } from './fixtures.mjs';

// 아이콘으로 띄운 것과 같은 최소 환경(PATH=/usr/bin:/bin)으로 띄운다(e2e/all.sh). 앱이 로그인 셸에 PATH를 물어 채워야 AI를 찾는다.
test('최소 PATH로 띄워도 AI를 찾는다', async ({ tauriPage: p }) => {
  const path = (await inv(p, 'env_path')).ok;
  const where = (await inv(p, 'which', { cmd: 'claude' })).ok;
  console.log(`PATH 항목 ${path.split(':').length}개, claude=${where}`);
  expect(path.split(':').length).toBeGreaterThan(2);
  expect(where).toBeTruthy();
});
