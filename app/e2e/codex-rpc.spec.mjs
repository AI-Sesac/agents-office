import * as fixtures from './fixtures.mjs';
import { checkCodex } from './codex-rpc.mjs';

fixtures.test('코덱스가 수정과 생성을 끝낸 뒤 삭제를 보류하고 승인한 계산만 실행한다', async ({ tauriPage }) => {
  fixtures.test.setTimeout(420000);
  await checkCodex(tauriPage, fixtures.DATA, fixtures);
});
