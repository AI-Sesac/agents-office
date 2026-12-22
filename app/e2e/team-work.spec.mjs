import * as fixtures from './fixtures.mjs';
import { checkTeam } from './team-work.mjs';

fixtures.test('세 AI의 역할을 바꿔 두 글을 만들고 같은 대화에서 수정한다', async ({ tauriPage }) => {
  fixtures.test.setTimeout(2000000);
  await checkTeam(tauriPage, fixtures.DATA, fixtures);
});
