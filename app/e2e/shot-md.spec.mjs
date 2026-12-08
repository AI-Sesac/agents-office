import { test, createRoom, inv } from './fixtures.mjs';
// 답의 마크다운이 모두 들어간 화면을 그림으로 남긴다(e2e/shot-md-1.png, shot-md-2.png). 통과 여부를 따지는 시험이 아니다. AI를 부르지 않는다.
// 시험 창은 뒤에 가려져 있으면 다시 그려지지 않으므로, 찍기 직전에 창을 앞으로 띄운다(포커스를 잠깐 가져간다).
// 사용: e2e/run.sh shot-md.spec.mjs
const settle = (ms = 600) => new Promise((r) => setTimeout(r, ms));
const BODY = `## 가계부 앱 점검 결과

**결론**: 기능은 모두 동작하고, *입력 검증* 하나만 고치면 됩니다. ~~날짜 정렬 오류~~는 이미 고쳤습니다.
자세한 내용은 [Node 시험 문서](https://nodejs.org/api/test.html)를 참고하세요.

> 검토는 클로드가, 만들기는 코덱스가 맡았습니다.
> 서로 다른 AI가 보니 혼자서는 놓친 것이 잡혔습니다.

### 확인한 것
- 지출 추가와 삭제
  - 금액이 0이면 막힘
  - 음수는 수입으로 기록
- 월별 합계
- 내보내기(CSV)

### 남은 일
- [x] 날짜 정렬
- [x] 합계 반올림
- [ ] 금액 칸에 글자를 넣으면 막기

### 다음 순서
1. 입력 검증을 고칩니다.
2. 시험을 다시 돌립니다.
3. 결과를 알려 드립니다.

---

| 항목 | 결과 | 걸린 시간 |
|:---|:---:|---:|
| 지출 추가 | **통과** | 0.4초 |
| 월별 합계 | 통과 | 0.2초 |
| 입력 검증 | \`실패\` | 0.1초 |

고친 코드는 이렇습니다.

\`\`\`js
export function addExpense(list, amount) {
  if (!Number.isFinite(amount) || amount === 0) throw new Error('bad_amount');
  return [...list, { amount, at: Date.now() }];
}
\`\`\`

시험 도구는 Node에 들어 있는 것을 썼습니다[^1].

[^1]: 따로 설치한 것은 없습니다.`;

test('마크다운이 모두 들어간 답', async ({ tauriPage: p }) => {
  test.setTimeout(120000);
  await p.waitForSelector('#my-ais [data-ai="claude"][data-status="ok"]', 60000);
  await createRoom(p, '가계부 앱', ['claude']);
  const room = (await inv(p, 'room_list')).ok.find((r) => r.topic === '가계부 앱');
  const now = new Date().toISOString();
  await inv(p, 'message_add', { message: { id: crypto.randomUUID(), roomId: room.id, author: 'user', ai: null, role: null, body: '가계부 앱 점검 결과를 정리해 주세요.', createdAt: now, attachments: [] } });
  const id = crypto.randomUUID();
  await inv(p, 'message_add', { message: { id, roomId: room.id, author: 'ai', ai: 'claude', role: 'lead', body: BODY, createdAt: now, attachments: [] } });
  // 방을 다시 열어 말을 읽게 한다.
  await createRoom(p, '옆 방', ['claude']);
  await p.evaluate(`([...document.querySelectorAll('#rooms .room')].find((el) => el.querySelector('b').textContent === '가계부 앱').click(), true)`);
  await p.waitForSelector(`#m-${id} table`);
  await inv(p, 'e2e_window', { action: 'show' });
  await settle(1000);
  const scroll = (to) => p.evaluate(`(() => { const log = document.getElementById('log'); const m = document.getElementById('m-${id}'); log.scrollTop = ${to === 'top' ? `log.scrollTop + m.getBoundingClientRect().top - log.getBoundingClientRect().top - 16` : `log.scrollHeight`}; log.dispatchEvent(new Event('scroll')); return true; })()`);
  await scroll('top');
  await settle();
  await p.screenshot({ path: 'e2e/shot-md-1.png' });
  await scroll('end');
  await settle();
  await p.screenshot({ path: 'e2e/shot-md-2.png' });
});
