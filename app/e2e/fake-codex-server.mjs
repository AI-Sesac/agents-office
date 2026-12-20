// 시험용 가짜 codex의 대화 app-server. codex_rpc.rs(앱의 클라이언트)가 기대하는 규약대로
// 가짜 응답을 돌려줘, 만들기 역할이 실제 AI로 새지 않게 한다. exec 경로와 사용량 app-server(한 단어)는
// 각 codex 스크립트가 따로 처리하므로 여기서는 대화 턴만 다룬다.
//
// 흐름(줄 단위 JSON): initialize(id 1) → thread/start|thread/resume(id 2) → turn/start(id 3).
// 요청마다 결과를 바로 돌려주고, turn/start에는 역할이 맡은 일을 실제로 한 뒤 사건을 흘리고 끝낸다.
// thread 결과는 checked_thread를 통과해야 한다: on-request, user, readOnly, 네트워크 없음, cwd는 받은 값 그대로.
import { createInterface } from 'node:readline';
import { writeSync } from 'node:fs';

const variant = process.argv[2]; // "codex" 또는 "slow"
const send = (o) => writeSync(1, JSON.stringify(o) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let thread = null;
let resumed = false;

// 만들기가 맡은 일: 파일을 직접 쓰고 알릴 글을 돌려준다(가짜라 샌드박스를 거치지 않는다).
async function work(prompt) {
  const fs = await import('node:fs');
  if (variant === 'slow') {
    // 첫 작업은 오래 걸려(멈추기를 시험한다), 그 뒤의 작업은 바로 끝난다.
    if (!fs.existsSync('.slow-done')) {
      fs.writeFileSync('.slow-done', '');
      await sleep(Number(process.env.FAKE_CODEX_SLOW ?? 90) * 1000);
    }
    const color = prompt.includes('파란') ? '파란' : '빨간';
    fs.writeFileSync('단추.txt', `${color} 단추\n`);
    return `단추.txt에 ${color} 단추를 적었습니다.`;
  }
  // review.spec: 처음엔 검토가 잡아야 할 문제를 일부러 남기고, 이어가기에서 둘 다 고친다.
  if (resumed) {
    fs.writeFileSync('hello.txt', '안녕\n끝\n');
    fs.rmSync('notes.txt', { force: true });
    return "hello.txt 끝에 '끝' 줄을 넣고 notes.txt를 지웠습니다.";
  }
  fs.writeFileSync('hello.txt', '안녕\n'); // 폴더 규칙의 "끝" 줄을 빠뜨린다(기준 대조).
  fs.writeFileSync('notes.txt', '메모\n끝\n'); // 시키지 않은 파일을 만든다(요청 대조).
  return 'hello.txt를 만들었습니다.';
}

const rl = createInterface({ input: process.stdin });
for await (const line of rl) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    continue;
  }
  const { method, id, params } = msg;
  if (method === 'initialize') {
    send({ id, result: {} });
  } else if (method === 'initialized') {
    // 알림일 뿐이라 답하지 않는다.
  } else if (method === 'hooks/list') {
    send({id, result:{data:[{hooks:[]}]}});
  } else if (method === 'thread/start' || method === 'thread/resume') {
    resumed = method === 'thread/resume';
    thread = resumed ? params.threadId : variant === 'slow' ? `fake-slow-codex-${process.pid}` : 'fake-codex-thread';
    send({
      id,
      result: {
        thread: { id: thread },
        approvalPolicy: 'on-request',
        approvalsReviewer: 'user',
        sandbox: { type: 'readOnly', networkAccess: false },
        cwd: params.cwd,
      },
    });
  } else if (method === 'turn/start') {
    const turnId = `fake-turn-${Date.now()}`;
    send({ id, result: { turn: { id: turnId } } });
    const prompt = (params.input ?? [])
      .filter((part) => part?.type === 'text')
      .map((part) => part.text)
      .join('\n');
    const text = await work(prompt);
    send({ method: 'item/completed', params: { threadId: thread, turnId, item: { type: 'agentMessage', text } } });
    send({ method: 'turn/completed', params: { threadId: thread, turn: { id: turnId, status: 'completed' } } });
    break;
  }
}
rl.close();
process.exit(0);
