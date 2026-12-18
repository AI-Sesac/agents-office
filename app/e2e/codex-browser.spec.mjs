// 구독을 쓰는 별도 시험. e2e/run.sh codex-browser.spec.mjs
import { randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { test, expect, inv, aiReady, setText, makeFast, DATA } from './fixtures.mjs';

test('코덱스가 전용 탭에서 한 번 신청하고 이어지는 말로 상세 화면을 연다', async ({ tauriPage: p }) => {
  test.setTimeout(300000);
  const title = '밤하늘 산책';
  const receipt = String(randomInt(100000, 1000000));
  const detail = String(randomInt(1000000, 10000000));
  const posted = [];
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.method === 'POST' && req.url === '/save') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const value = new URLSearchParams(body).get('title');
        posted.push(value);
        res.end(value === title ? `<h1>접수번호 ${receipt}</h1><a href="/detail">상세 보기</a>` : '제목 오류');
      });
    } else if (req.url === '/') {
      res.end('<form method="post" action="/save"><label>제목<input name="title" required></label><button>신청하기</button></form>');
    } else if (req.url === '/detail' && posted.length === 1) {
      res.end(`<h1>확인 코드 ${detail}</h1>`);
    } else res.writeHead(404).end();
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  try {
    const address = `http://127.0.0.1:${server.address().port}/`;
    const topic = '브라우저 입력 확인';
    await p.waitForSelector('#my-ais [data-ai="codex"][data-status="ok"]', 35000);
    await p.click('#new-room');
    await aiReady(p);
    await p.click('#new-mode-solo');
    await p.evaluate(`(document.querySelector('.sheet [data-solo-ai="codex"]').click(), true)`);
    await setText(p, '#new-topic', topic);
    await p.click('#new-create');
    await expect(p.locator('#topic')).toHaveText(topic);
    const room = await makeFast(p, topic);
    expect(room.folder.startsWith(DATA + '/')).toBe(true);
    const roomId = room.id;
    async function ask(text, expected, page) {
      await setText(p, '#msg', text);
      await p.click('#send');
      await p.waitForSelector('#live', 15000);
      await p.waitForFunction("!document.querySelector('#live,#stop')", 120000);
      const reply = (await inv(p, 'message_list', { roomId })).ok.at(-1);
      expect(posted).toEqual([title]);
      expect(reply.author).toBe('ai');
      expect(reply.body).toContain(expected);
      expect((await inv(p, 'browser_look', { roomId, shot: false })).ok.url).toBe(address + page);
    }
    await ask(`${address} 에서 오피스 브라우저로 제목에 ‘${title}’을 입력하고 신청해 줘. 완료 화면에 나온 접수번호를 알려줘.`, receipt, 'save');
    await ask('방금 신청한 화면에서 상세 보기를 눌러 확인 코드를 알려줘. 다시 신청하지 마.', detail, 'detail');
  } finally {
    server.close();
    server.closeAllConnections();
    const stopped = await inv(p, 'browser_set', { on: false });
    expect(stopped.ok?.running).toBe(false);
  }
});
