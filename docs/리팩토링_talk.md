# 설계: `talk.ts`의 `createTalk` 나누기 (리팩토링 5d)

- 이 설계에는 **클로드 Fable 5.2(추론 수준 high)** 를 썼다. 교차 검토 없음(설계만 했다).
- 기준: main `00ba5b0`, `app/src/talk.ts` 1,090줄(`createTalk`는 106~1089줄, 984줄).
- 코드를 고치지 않았고 커밋하지 않았다(`git status` 0건). 실제 AI를 부르지 않았다.
- 돌린 것: `npx vitest run src/talk.test.ts` 144건 통과, `npm test` 683건 통과(4초).
- 잠복 동작 셋은 저장소 밖의 임시 시험으로 확인했다: `/tmp/office-talk-probe/probe.test.ts` (`cd /tmp/office-talk-probe && npx vitest run --disable-console-intercept`, 3건 통과 = 아래 2.9의 동작이 지금 코드에 있다).

> 진행(2026-12-11): 0단계, H1~H3 고치기, 1-1~3-4를 했다(`5e4c7f4`~`4f6c2a5`). 2-3과 4단계는 하지 않았다. 결과는 [작업 기록](작업기록.md#최근-작업-2026-12-12) 인계 기록의 "리팩토링 5d".

## 한눈에

| 물음 | 답 |
| --- | --- |
| 나눌 수 있는가 | 잎(순수 함수, 턴 실행, 흐름 종료 추적, 브라우저 차례, 실행 카드)은 나눌 수 있다. 흐름의 몸통(`chain`, `pump`, `leadNext`, `say`, `decide`, `stop`)은 서로를 부르는 한 덩어리라 파일로 쪼개지 않는 편이 낫다. |
| 얼마나 줄어드는가 | `createTalk` 984줄에서 약 680줄(3단계까지), `ask`까지 옮기면 약 530줄. 0이 되지는 않는다. |
| 가장 큰 위험 | 동기 구간(첫 `await` 앞)과 `finally` 안의 순서. 시험이 `onChange`와 백엔드 호출의 **전체 순서**를 고정하지 않는다. |
| 먼저 할 것 | 시험만 더하는 0단계(흐름 트레이스 특성 시험, 빈틈 시험). 리팩토링을 하지 않더라도 남는 값이다. |
| 따로 정할 것 | 읽다가 찾은 잠복 동작 셋(2.9). 리팩토링 커밋에서 고치지 않는다. 고칠지와 순서는 대표님이 정한다. |

---

## 1. 지도

### 1.1 블록

모듈 수준(1~105줄): 타입(`Live`, `Problem`, `TalkState`, `Ended`, `Job`, `Waiting`, `Inbox`, `Queued`, `Said`, `Blocked`), 예외(`Steer`, `Stop`), 순수 함수(`busyOf`, `busyRooms`, `slot`, `taskOf`, `join`, `stamp`, `formatBlocked`), 상수 여섯.

`createTalk` 안(106~1089줄):

| 줄 | 이름 | 하는 일 | 읽는 상태 | 쓰는 상태 | 부르는 안쪽 함수 |
| --- | --- | --- | --- | --- | --- |
| 118~125 | `tellRefused` | 모델이 거절돼 다른 모델로 답했다고 대화에 한 줄 | `told` | `told` | (`onChange` log) |
| 136~145 | `reach` | 셸 범위의 재료를 한 번만 묻는다 | `paths` | `paths` | |
| 151~160 | `syncRules` | 지침 파일 맞추고 만든 것을 대화에 한 줄 | | | (`onChange` log) |
| 171~185 | `workNote` | 팀장에게 붙이는 작업 진행 글 | `current`, `jobs`, `states` | | |
| 187 | `halt` | 멈춤 표시의 열쇠(팀장: 방 id, 작업: `방|work`) | | | |
| 189~193 | `idle` | 그 방이 쉬는지 | `states`, `pumping`, `jobs`, `inbox` | | |
| 200~210 | `hold`, `release`, `follow` | 흐름에 딸린 뒷일 세기 | `tails` | `tails` | `quiet` |
| 213~239 | `quiet` | 흐름의 끝을 판정해 `settled`를 한 번 알린다 | `active`, `tails`, `byUser`, `fresh`, `states` | `active`, `fresh`, `endings`, `tails`, `byUser` | `idle`, `hold`, `release` |
| 241~253 | `settled`, `set` | 기다리기와 상태 저장. `set`은 저장, `onChange(live)`, 기다리는 것 깨우기, `quiet`를 한다 | `states`, `waiters` | `states`, `waiters` | `idle`, `quiet` |
| 256~363 | `turn` (108줄) | AI를 한 번 띄워 끝까지 읽는다: 훅과 MCP 읽기, 인자, 사건 해석, 코덱스 기록 읽기, 글 파일 고치기, 성공 판정 | `stopped` | (인자로 받은 `live`를 제자리에서 고침) | `set`(`show`), `reach` |
| 366~369 | `full` | 팀장 대화가 70% 찼는지 | | | |
| 375~385 | `pastFor` | 새 대화에 건넬 앞선 대화 글 | | | |
| 391~409 | `handover` | 인계 노트를 받고 대화 id를 버린다 | `stopped` | | `turn`, `set` |
| 411~418 | `addCard` | 확인 카드를 만들고 이번 흐름의 카드로 적는다 | `fresh` | `fresh` | |
| 420~466 | `browseBatch` (47줄) | 브라우저 명령 묶음 하나 실행, 화면 읽기 | `stopped` | | `set`, `addCard` |
| 469~621 | `ask` (153줄) | 역할 하나에게 묻고 답을 남긴다(아래 1.2) | `steering`, `stopped`, `workBrowser`, `leadBrowser`, `current`, `jobs` | `leadBrowser`, `workBrowser`, `nexts`, `keysSent` | `set`, `full`, `handover`, `pastFor`, `workNote`, `turn`, `tellRefused`, `browseBatch`, `closePlans`, `addCard` |
| 627~629 | `resetSessions` | 넘겨받은 일마다 새 대화로 | | | |
| 633~643 | `openPlan`, `closePlans` | 합의안 카드가 떠 있는지, 닫기 | | | |
| 647~660 | `build` | 만들기, 검토, 고치기의 고리 | | | `resetSessions`, `ask` |
| 667~743 | `chain` (77줄) | 팀장의 차례 하나. 끝에서 뒷일(자동 실행 카드, 키 결과, 다음 말)을 건다 | `states`, `stopped`, `steering`, `keysSent`, `keyRounds` | `active`, `stopped`, `steering`, `keysSent`, `keyRounds` | `hold`, `set`, `syncRules`, `ask`, `openPlan`, `enqueue`, `allowedCard`, `follow`, `decide`, `chain`, `leadNext`, `release` |
| 746 | `placeholder` | 곧 답할 자리의 `Live` | | | |
| 749~755 | `enqueue` | 작업을 쌓고 돌린다 | `jobs` | `active`, `jobs`, `failedJob` | `follow`, `pump` |
| 761~809 | `pump` (49줄) | 쌓인 작업을 하나 돌리고 결과를 팀장에게 | `pumping`, `jobs`, `stopped`, `inbox` | `jobs`(제자리 `shift`), `pumping`, `current`, `failedJob`, `stopped`, `workBrowser`, `inbox` | `hold`, `set`, `runCard`, `build`, `resetSessions`, `ask`, `follow`, `leadNext`, `pump`, `release` |
| 812~819 | `leadNext` | 팀장이 쉬면 다음 것(먼저 보내기, 결과, 쌓인 말) | `states`, `queues`, `inbox` | `inbox`(제자리 `shift`) | `chain`, `sendNext` |
| 826~832 | `allowedCard` | 계속 허용한 실행 카드 하나 | `autoRuns` | `autoRuns` | |
| 835~841 | `sendNext` | 쌓인 말의 맨 앞을 보낸다 | `queues` | `queues`(제자리 `shift`) | `say` |
| 844~859 | `say` | 사용자의 말. 팀장이 답하는 중이면 쌓는다 | `states` | `byUser`, `nexts`, `queues`, `autoRuns`, `keyRounds` | `chain`, `settled` |
| 867~910 | `decide` (44줄) | 확인 카드의 결정. 합의안, 멈추기, 실행 카드의 세 갈래 | `current` | `inbox` | `hold`, `enqueue`, `settled`, `stopWork`, `leadNext`, `release` |
| 913~974 | `runCard` (62줄) | 승인한 카드를 돌린다: 사이트 열기, 터미널에 띄우기, 셸 명령, 지우기와 내보내기 | `leadBrowser`, `stopped` | `workBrowser` | |
| 977~980 | `dismiss` | 나중에로 둔 카드 삭제 | | | |
| 983~990 | `stopLane` | 한 자리의 AI를 멈춘다(취소가 들을 때까지 되풀이) | `states`, `stopped` | `stopped` | |
| 993~996 | `later` | 버린 작업의 실행 카드를 나중에로 | | | |
| 999~1006 | `stopWork` | 도는 작업을 멈추고 기다리는 작업을 버린다 | `jobs`, `current`, `states`, `pumping` | `jobs` | `later`, `stopLane` |
| 1008~1088 | 돌려주는 객체 | `ended`, `state`, `say`, `jobs`, `unjob`, `next`, `queue`, `unqueue`, `sendNow`, `retry`, `decide`, `dismiss`, `renew`, `stop` | 거의 전부 | `jobs`, `queues`, `steering`, `byUser`, `inbox`, `stopped` | |

### 1.2 `ask`의 안쪽 (153줄, 여섯 국면)

| 줄 | 국면 | 내용 |
| --- | --- | --- |
| 471~475 | 자리 잡기 | 먼저 보내기면 `Steer`, `Live`를 만들어 `set` |
| 476~500 | 준비 | 브라우저 켜짐, 대화 옮기기(`full`, `handover`), 앞선 대화, 터미널 상황, 작업 진행, 지시문과 판, 이어갈 대화 id, 모델, 글 조립기 `first`, `again` |
| 501~525 | 답 받기와 복구 | `turn`, 대화가 사라졌으면 새 대화로 한 번 더, 모델 거절이면 다음 모델로 될 때까지 |
| 526~578 | 브라우저 왕복 | 명령 묶음, 탭의 차례(팀장과 작업), 결과를 다음 턴으로, 대화가 사라지면 새 대화 |
| 579~603 | 남기기 | 보이는 글, 추천 다음 말, 말 저장, 실패 분류(`Stop`), 대화 id와 사용량 저장 |
| 604~619 | 뒷일 | 확인 카드 만들기(합의안, 멈추기 규칙), 터미널 키 보내기 |

### 1.3 상태(클로저 변수 23개)

| 묶음 | 변수 | 무엇 |
| --- | --- | --- |
| 화면 상태 | `states`, `waiters` | 방마다 `TalkState`. 쓰는 곳은 `set` 하나 |
| 멈춤 | `stopped` | 멈춤 표시(자리별 열쇠). 넣는 곳 `stopLane`, 빼는 곳 `chain`과 `pump`와 `renew`의 `finally` |
| 팀장 쪽 | `queues`, `steering`, `nexts`, `autoRuns`, `keysSent`, `keyRounds` | 쌓인 말, 먼저 보내기, 추천 다음 말, 자동 실행 횟수, 보낸 키, 키 결과 횟수 |
| 작업 줄 | `jobs`, `inbox`, `pumping`, `failedJob`, `current` | 기다리는 작업, 팀장에게 갈 결과, 도는 방, 실패한 작업, 지금 작업 |
| 흐름 종료(4.20) | `active`, `tails`, `byUser`, `fresh`, `endings` | 기술명세 4.20에 이름째 적힌 계약 |
| 브라우저 차례 | `leadBrowser`, `workBrowser` | 팀장이 탭을 쓰는 동안의 약속, 탭을 쓰는 작업의 역할 |
| 앱 전체 | `told`, `paths` | 방과 무관(모델 거절 알림 기록, 셸 범위 캐시) |

### 1.4 의존

```
say ─▶ chain ─▶ ask ─▶ turn
        │  ▲      └─▶ handover ─▶ turn
        │  │
        │  └── leadNext ◀── pump(finally) ◀── enqueue ◀── chain, decide, retry
        │         └─▶ sendNext ─▶ say
        └─(finally)─▶ decide ─▶ enqueue / stopWork / leadNext
pump ─▶ build ─▶ ask      pump ─▶ runCard
모든 곳 ─▶ set ─▶ idle, quiet        hold/release/follow ─▶ quiet
```

`chain`, `pump`, `leadNext`, `sendNext`, `say`, `decide`, `enqueue`는 고리로 묶여 있다. 그래서 한 클로저다. 잎은 `turn`, `quiet` 묶음, `browseBatch`, `runCard`, 글 조립이다.

### 1.5 같은 일을 두 번 하는 곳

| 번호 | 무엇 | 곳 |
| --- | --- | --- |
| D1 | 앱이 쓰는 말 저장(`author: "app"`인 `addMessage`) | 123, 157 |
| D2 | `Live` 만들기(같은 모양의 객체) | 473, 746(`placeholder`), 1071 |
| D3 | `catch`에서 `Stop`을 `problem`, `who`, `code`로 풀기 | 714~716, 791~793 |
| D4 | 자리를 비우며 문제 적기(`set(… problem ? {…} : {…})`) | 723, 804 |
| D5 | 저장된 방 다시 읽기(`listRooms().find … ?? stale`) | 679, 777, 1070 |
| D6 | 지도에 든 배열 뒤에 붙이기(`m.set(id, [...(m.get(id) ?? []), x])`) | 618, 751, 801, 849, 899 |
| D7 | 팀장이 탭을 놓을 때까지 기다리기 | 545, 918 |
| D8 | 승인한 카드를 나중에로 돌리기(`decideConfirm(id, false)`) | 875, 920, 932, 994 |
| D9 | 자리의 `Live`를 고쳐 `set` | 273(`show`), 433, 558. 558만 `problem: null`이 없다. 합칠 때 주의 |
| D10 | 이어가던 대화가 사라졌을 때 새 대화로 다시 | 503~507, 520(`keep`), 564~566. 셋이 조금씩 달라 합치지 않는다 |

### 1.6 이름이 실제 일과 어긋나는 곳

| 이름 | 어긋남 | 제안 |
| --- | --- | --- |
| `halt(roomId, role)` | 멈춤 표시의 열쇠를 만든다. 확인 카드 종류 `halt`(멈추기 카드)와 같은 말이다 | `stopKey` |
| `turn(…, quiet = false)` | 인자 `quiet`가 바깥 함수 `quiet`(흐름 종료 판정)를 가린다 | 인자를 `silent`로 |
| `slot(role)`과 `stopLane(…, lane)` | 같은 것("live" 또는 "work")을 두 이름으로 부른다 | `laneOf`, `type Lane` |
| `chain` | 예전에는 팀장, 만들기, 검토를 이었으나 지금은 팀장의 차례 하나다 | 그대로 둔다(기술명세 4.7, 4.16, 4.20이 이 이름을 쓴다) |
| `fresh` | 이번 흐름에서 생긴 카드 id다. 기술명세 398줄은 같은 이름을 "넘겨받은 일마다 새 대화"로 쓴다(실제 함수는 `resetSessions`) | 코드는 그대로, 문서를 바로잡는다 |
| `first` | 네 가지 뜻: `Inbox.first`, `chain`의 인자, `ask`의 글 조립기, `sendNext`의 맨 앞 말 | `ask`의 조립기만 `opening`으로 |
| `used` | `turn`에서는 대화의 크기, `ask`에서는 쓴 모델 | `ask` 쪽을 `usedModel`로 |
| `set` | 저장만이 아니라 알림, 깨우기, 종료 판정까지 한다 | 그대로 두고 주석에 넷을 적는다(쓰는 곳이 많다) |
| `later` | 버린 작업의 카드를 나중에로 돌린다 | `shelve` (선택) |
| 주석 | 631~632줄의 주석은 `closePlans`의 것인데 `openPlan` 위에 있다. 645~646줄과 822~823줄은 주석이 겹치거나 깨졌다. 98~105줄의 머리 주석에 `models`, `settled`가 없다 | 바로잡는다 |

---

## 2. 문제점

### 2.1 흐름의 몸통이 고리다

1.4의 고리 때문에 `chain`, `pump`, `decide`, `say`를 파일로 나누면 서로를 늦게 묶는 큰 맥락 객체가 필요하다. 결합은 줄지 않고 자리만 옮겨 간다. 나눌 값이 있는 것은 잎이다.

### 2.2 동기 구간에 기대는 잠금

방마다 한 번에 하나만 돌게 하는 잠금이 "첫 `await` 앞에서 자리를 잡는다"는 순서뿐이다. 이 구간에 `await`가 하나 끼면 둘이 함께 시작한다.

| 곳 | 동기 구간 |
| --- | --- |
| `chain` 668~672 | `live` 확인, `active.add`, `hold`, `set({ live: placeholder })` |
| `pump` 762~769 | `pumping` 확인, `shift`, `hold`, `pumping.add`, `current.set`, `set({ work })` |
| `leadNext` 813~816 | `live` 확인부터 `chain`의 동기 구간까지 이어져야 한다 |
| `enqueue` 750~754 | 전부(안에서 `pump`의 동기 구간까지) |
| `say` 846~852, `sendNow` 1039~1047 | `live` 확인과 쌓기 |
| `stop` 1082~1086, `stopLane` 984~985 | 상태 찍기, `byUser`, `inbox.delete`, `stopped.add` |

### 2.3 `finally` 안의 순서

- `chain`의 `finally`(718~741): `halted`를 먼저 재고 `stopped`와 `steering`을 지운다. `set({ live: null })` 다음에 `await allowedCard`가 있어 그동안 방이 쉬는 것으로 보인다(기술명세 4.20에 적힌 틈). 그 뒤 `keysSent`를 읽고, 뒷일을 `follow`로 잡은 **다음** `release` 한다(수가 0이 되지 않게).
- `pump`의 `finally`(796~807): `follow(leadNext)`가 `set({ work: null })`보다 **먼저**다. `leadNext`가 동기 구간에서 팀장 자리를 잡아야 쉬는 틈이 없다. 쌓인 말로 가는 길(`sendNext`, `say`)은 `addMessage`를 기다리므로 이 틈이 생긴다(4.20에 적힌 대로, `tails`가 알림을 막는다).
- `quiet`(213~239): 카드 수를 세는 동안 자기 `hold`로 다시 들어옴을 막고, 돌아와 `tails`, `states`의 **같은 객체인지**, `byUser`, `idle`을 다시 본다. 끝에서는 `release`가 아니라 `tails.delete`를 직접 한다.

### 2.4 제자리에서 바꾸는 값

- `Live` 객체는 `states`에 든 것과 같은 객체다. `turn`은 `Object.assign(live, …)`로 고치고 `set` 한다. 505줄과 519줄은 `live.runId`를 `set` 없이 바꾼다(`onChange`가 없다). `stopLane`은 되풀이마다 `states`에서 `runId`를 다시 읽는다.
- 배열은 붙일 때 새로 만들고, 꺼낼 때 제자리에서 `shift` 한다(`jobs`, `inbox`, `queues`). `talk.queue()`는 저장된 배열을 그대로 돌려준다.
- 리팩토링에서 이것을 "깨끗하게"(복사, 새 객체) 고치면 `onChange` 순서나 화면의 비교가 달라질 수 있다. 그대로 둔다.

### 2.5 멈춤 표시의 수명

`stopped`의 열쇠는 `stopLane`이 넣고, 그 자리의 흐름이 `finally`에서 뺀다. `handover`는 `halt()`를 거치지 않고 방 id로 직접 본다(403줄). `pump`와 `runCard`는 설계 작업에도 `halt(…, "build")`를 쓴다(작업 자리라는 뜻). `stopWork`는 첫 `await later(…)` 뒤에야 줄을 비우고 표시를 넣는다. 띄우기 전의 확인은 `turn`에만 있고 실행 카드에는 없다(2.9의 첫째).

### 2.6 `ask`가 허브다

`ask`는 안쪽 함수 열 개를 부르고 상태 여덟 개를 만진다. 파일로 옮기려면 의존을 열두 개쯤 넘겨야 한다. 먼저 안에서 국면별로 이름을 붙이는 것이 순서다.

### 2.7 가드 시험이 파일 이름에 묶여 있다

- `i18n/hangul.test.ts`: 한글 리터럴 허용 목록이 파일 이름과 함수 이름으로 적혀 있다(`"talk.ts": ["workNote", "pastFor"]`, 리터럴 14개). 한글이 든 코드를 새 파일로 옮기면 같은 커밋에서 목록을 **옮겨야** 한다. 늘리면 안 된다.
- `layers.test.ts`: 로직 파일은 React와 화면을 들이지 않는다. 새 파일도 같다. `src/talk/` 폴더는 `help.ts`와 `help/`처럼 `talk.ts`와 함께 둘 수 있다.
- `contract.test.ts`: `id`, `className`, 저장 키, 백엔드 명령을 본다. `talk`는 걸리지 않지만 스냅숏이 바뀌면 안 된다.
- 시험 도우미를 시험이 아닌 파일(`*.ts`)로 두면 위 세 시험이 읽는다. 도우미는 시험 파일 안에 둔다.

### 2.8 시험이 덮지 않는 경로

`talk.test.ts`(144건)를 훑어 찾았다(검색으로 본 것이다. 커버리지 도구는 깔려 있지 않다).

| 번호 | 경로 | 줄 |
| --- | --- | --- |
| G1 | **`onChange`와 백엔드 호출의 전체 순서.** 지금 시험은 일부만 본다(`live`의 글, `settled` 횟수). 이번 일의 계약이 바로 이것이다 | 전체 |
| G2 | 한도(`limit`)로 끝난 턴이 `Stop("limit")`이 되는 것 | 331, 598 |
| G3 | `codex_mcp_timeout`, `codex_mcp_*`가 `mcpTimeout`, `mcp`가 되는 것 | 361, 598 |
| G4 | 실패 분류의 우선순위 조합(로그인과 계정 확인, 한도, 서버와 연결과 모델과 훅, MCP, 그 밖) | 332, 598 |
| G5 | 훅 끔이면 MCP 목록을 읽지 않는 것, 제미나이는 `hooksGet`을 부르지 않는 것, MCP 읽기 실패에도 띄우는 것 | 291~296 |
| G6 | `fixText`: 쓰는 턴에만, 띄우기 전에 멈춰도 부르는 것 | 345 |
| G7 | 사이트 열기 카드의 실행(`runCard`의 `browse` 갈래), `not_running`, 탭을 기다리다 멈춤 | 916~936 |
| G8 | 계속 허용 저장(`addAllow`)이 실패하면 승인을 되돌리는 것 | 873~877 |
| G9 | 키 결과 횟수의 상한(`MAX_KEY_ROUNDS`) | 731 |
| G10 | 계속 실행 카드에서 터미널 열기가 실패한 길 | 946~949 |
| G11 | 실패한 작업을 다시 할 때의 순서(기다리던 작업 뒤에 붙는다) | 1054~1058 |
| G12 | 모델 거절과 이어가기(`keep`), 모델 거절 뒤 대화가 사라진 조합 | 513~525 |
| G13 | `ask` 안에서 대화를 옮기는 중(자동 인계)에 멈춘 길. `renew` 쪽은 시험이 있다 | 403, 482 |

### 2.9 읽다가 찾은 잠복 동작 (임시 시험으로 확인)

리팩토링과 별개다. **리팩토링 커밋에서 고치지 않는다.** 고칠지는 대표님이 정한다.

| 번호 | 동작 | 까닭 | 무게 |
| --- | --- | --- | --- |
| H1 | 실행 카드를 승인한 직후(명령이 뜨기 전) 멈추기를 누르면 명령이 그래도 돈다. 결과는 팀장에게 가지 않는다 | `pump`가 `listRooms`와 `runConfirm`을 기다리는 사이에는 취소할 실행이 아직 없고, `runCard`는 띄우기 전에 `stopped`를 보지 않는다(`turn`은 본다) | 창이 수 ms라 드물다. 다만 명령 실행 경로다 |
| H2 | 작업이 실패했고 기다리는 작업이 있을 때 "다시"를 누르지 않고 팀장과 새로 말하면, 기다리던 작업이 목록에 남은 채 돌지 않는다. 그 방은 `idle`이 거짓으로 남아 `say()`의 약속이 끝나지 않고 완료 알림(`settled`)이 오지 않는다. 다음 넘기기가 오면 그때 함께 돈다 | 문제가 풀리면(`problem: null`) `idle`이 남은 작업을 다시 세는데, `pump`를 깨우는 것은 `enqueue`뿐이다 | 한도로 만들기가 실패한 뒤에 있을 법하다 |
| H3 | 새 대화(`renew`)가 도는 동안 보낸 말은 쌓인 채 남는다(끝나도 보내지지 않는다). 그 말에 먼저 보내기를 눌러 두면, 다음에 보낸 말은 저장만 되고 팀장이 답하지 않으며 쌓였던 말이 대신 간다 | `renew`의 `finally`가 `leadNext`를 부르지 않고 `steering`을 지우지 않는다 | 새 대화 버튼을 누르고 기다리며 글을 보낼 때 |

참고(작은 것): 문제가 풀려도 `who`와 `code`가 상태에 남는다(화면은 `problem`이 있을 때만 쓴다). `told`는 방이 아니라 앱 전체에서 한 번이다(문서대로다).

### 2.10 문서와 어긋난 곳

- 기술명세 398줄: "`talk.ts`의 `fresh`"는 `resetSessions`가 맞다.
- ROADMAP의 "981줄"은 지금 984줄이다.
- `talk.ts` 머리 주석(98~105줄)에 `onChange`의 `models`, `settled`가 없다.

---

## 3. 단계 계획

### 3.1 목표 모양

```
app/src/talk.ts            조립과 흐름의 몸통: chain, leadNext, sendNext, say, enqueue, pump, build, decide, stop, 공개 객체.
                           공개 이름(타입, 상수, busyOf, busyRooms, formatBlocked, stamp, createTalk, Talk)은 모두 여기서 그대로 내보낸다.
app/src/talk/types.ts      타입과 예외(Live, Problem, TalkState, Ended, Job, Waiting, Inbox, Queued, Said, Blocked, Stop, Steer, Lane)
app/src/talk/outcome.ts    순수: 실패 분류(problemOf), 실패 사건의 우선순위(nextFail), 턴의 성공 판정
app/src/talk/notes.ts      순수: AI에게 붙이는 글(workNote, pastNote, 첫 턴과 이어가는 턴의 글 조립)
app/src/talk/turn.ts       createTurn: AI 한 번 띄우기(훅과 MCP 읽기, 인자, 사건 읽기, 코덱스 기록, fixText, reach 캐시)
app/src/talk/flow.ts       createFlow: 흐름 종료 추적(active, tails, byUser, fresh, endings, hold, release, follow, quiet)
app/src/talk/tab.ts        브라우저 탭의 차례(leadBrowser, workBrowser)와 browseBatch
app/src/talk/cards.ts      실행 카드 돌리기(runCard), 합의안 카드(openPlan, closePlans)
```

쓰는 곳(`hooks/useTalk.ts`, 화면, `notify.ts` 등 12곳과 시험 3곳)의 `import … from "./talk"`는 한 글자도 바뀌지 않는다.

### 3.2 모든 단계의 규칙

1. 한 단계가 한 커밋이다. 커밋마다 `npx tsc --noEmit`과 `npm test`가 통과한다.
2. **스냅숏을 갱신하지 않는다**(`vitest -u` 금지). 트레이스가 한 줄이라도 달라지면 멈추고 보고한다.
3. 옮기는 커밋은 옮기기만 한다. 고치기와 이름 바꾸기를 같은 커밋에 섞지 않는다. 검토는 `git diff --color-moved=dimmed-zebra --color-moved-ws=ignore-all-space`로 옮긴 줄이 그대로인지 본다.
4. 2.2의 동기 구간에 `await`를 넣지 않는다. 2.3의 `finally` 순서를 바꾸지 않는다. 동기 함수를 `async`로 바꾸지 않는다.
5. 2.4의 제자리 변경(`Object.assign(live, …)`, `shift`, `queue()`가 돌려주는 배열)을 그대로 둔다.
6. `ask` 안의 백엔드 호출 순서를 그대로 둔다: `browserStatus`, `listUsage`, (인계), `listMessages`, `getHandover`, 터미널 상황, `getSession`, `getRules`, 모델 목록, [`turn`: `hooksGet`, `mcpList`와 `mcpDisabled`, `reachPaths`, `runCli`, `fixText`, 코덱스 기록], `addMessage`, `setSession`, `setUsage`, 카드, 키.
7. `ai/*.ts`(인자와 권한 옵션), `useTalk.ts`, `backend.ts`는 건드리지 않는다.
8. `hangul.test.ts`의 허용 목록은 옮기기만 한다. 항목 수가 늘면 안 된다.
9. 2.9의 잠복 동작을 고치지 않는다(따로 정한 커밋에서만).

### 3.3 단계 표

위험: 낮음(시험이나 이름만), 중간(옮기기), **높음**(순서가 걸린 것). 검토는 CLAUDE.md의 짝대로(코덱스가 만들면 클로드 Opus). Fable 후보는 표시만 하고 지휘가 정한다.

| 단계 | 커밋 | 옮기거나 하는 것 | 새 파일과 이름 | 바뀌지 않음을 보는 법 | 위험 |
| --- | --- | --- | --- | --- | --- |
| 0-1 | 흐름 트레이스 특성 시험 | 소스 변경 없음. 4.1의 시나리오 15개를 스냅숏으로 고정 | `src/talk.trace.test.ts`, `src/__snapshots__/talk.trace.test.ts.snap` | 두 번 돌려 같은지, 일부러 한 줄을 바꿔 실패하는지 본 뒤 되돌린다 | 낮음 |
| 0-2 | 빈틈 시험 | 소스 변경 없음. 2.8의 G2~G13을 `talk.test.ts`에 더한다 | 없음 | 지금 코드에서 통과 | 낮음 |
| 0-3 | 알려진 동작 적기 | 소스 변경 없음. 2.9의 H1~H3을 바라는 동작으로 쓰고 `it.fails`로 건다(지금은 실패해야 통과). 리팩토링이 이 동작을 모르고 바꾸면 걸린다 | 없음 | 지금 코드에서 통과 | 낮음 |
| (결정) | 잠복 동작 | 대표님이 고치기로 하면 **리팩토링 앞에** 하나씩 따로 커밋한다(시험을 `it`로 뒤집는다). H1은 명령 실행 경로라 Fable 검토 후보 | | | |
| 1-1 | 주석과 이름 | `talk.ts` 안에서만. 깨진 주석 바로잡기, `halt`를 `stopKey`로, `turn`의 인자 `quiet`를 `silent`로, `slot`을 `laneOf`로(`type Lane`) | 없음 | 트레이스 0줄 변경 | 낮음 |
| 1-2 | 작은 중복 빼기 | `talk.ts` 안에서만. D1 `appNote`, D2 `newLive`(`placeholder`를 세 곳이 쓴다), D3 `failureOf`, D4 `endLane`, D5 `currentRoom`, D6 `append`. D9와 D10은 합치지 않는다 | 없음 | 트레이스 0줄 변경 | 낮음 |
| 2-1 | 타입 떼기 | 타입, `Stop`, `Steer`. `talk.ts`가 `export type { … } from "./talk/types"`로 다시 내보낸다 | `talk/types.ts` | `tsc`, `layers.test`, 쓰는 곳의 import 변경 0 | 낮음 |
| 2-2 | 실패 분류 떼기 | 598줄의 조건을 `problemOf(r)`로, 332줄을 `nextFail(prev, e)`로, 346~349와 361~362줄을 턴 결과 판정으로. 표 모양의 단위 시험을 더한다 | `talk/outcome.ts`, `talk/outcome.test.ts` | 트레이스, 0-2의 G2~G4 | 중간 |
| 2-3 | 붙이는 글 떼기 (선택) | `workNote`의 글 만들기, `pastFor`의 글 조립, `first`와 `again`. 상태와 백엔드 읽기는 `talk.ts`에 남기고 글만 옮긴다. `hangul.test.ts`의 허용 목록을 옮긴다 | `talk/notes.ts`, `talk/notes.test.ts` | 트레이스(프롬프트 원문이 들어 있다), `hangul.test` | 중간 |
| 3-1 | 턴 실행 떼기 | `turn`과 `reach`를 그대로 옮긴다. `createTurn(backend, { show, stopped })`. `show`는 지금의 `set(room.id, { [lane]: Object.assign(live, change), problem: null })` 그대로다 | `talk/turn.ts` | 트레이스의 `runCli` 인자와 순서, 0-2의 G5와 G6, `ai/*.test`. 권한 인자의 입력(`write`, `hooks`, `mcp`)이 지나는 길이라 Fable 검토 후보 | 중간 |
| 3-2 | 흐름 종료 추적 떼기 | `active`, `tails`, `byUser`, `fresh`, `endings`, `hold`, `release`, `follow`, `quiet`. `createFlow({ idle, stored, pendingCards, onSettled })`. `stored`는 `states.get` 그대로(같은 객체인지 비교한다). `set`은 `talk.ts`에 남아 `flow.quiet`를 부른다 | `talk/flow.ts`, `talk/flow.test.ts` | "방 흐름 종료" 시험 15건, 트레이스의 `settled` 자리, e2e `notify.spec` | **높음** |
| 3-3 | 브라우저 차례 떼기 | `leadBrowser`, `workBrowser`를 가진 작은 객체와 `browseBatch`. D7의 기다리기를 한 함수로 | `talk/tab.ts` | "브라우저 왕복" 시험 8건, 0-2의 G7, e2e `browser.spec`(가짜 AI) | 중간 |
| 3-4 | 실행 카드 떼기 | `runCard`, `openPlan`, `closePlans`를 그대로 옮긴다. `addCard`와 `allowedCard`는 남긴다(흐름과 횟수를 만진다) | `talk/cards.ts` | "확인 카드", "실행 카드의 계속 허용" 시험, 0-2의 G7, G8, G10. 지우기와 명령 실행 경로라 Fable 검토 후보 | 중간 |
| 4-1 | `ask`: 답 받기와 복구 | 501~525줄을 같은 클로저 안의 `answer(…)`로. 파일은 옮기지 않는다 | 없음 | 모델 거절 시험, 0-2의 G12, 트레이스 | **높음** |
| 4-2 | `ask`: 브라우저 왕복 | 526~578줄을 `browseRounds(…)`로. `finally`의 탭 놓기를 함께 옮긴다 | 없음 | "브라우저 왕복" 시험, 트레이스 | **높음** |
| 4-3 | `ask`: 남기기와 뒷일 | 579~603줄을 `record(…)`, 604~619줄을 `aftermath(…)`로. 저장 순서 그대로 | 없음 | 트레이스의 저장 순서, 끊긴 답과 멈춘 답 시험 | **높음** |
| 4-4 | `ask`를 파일로 (선택, 권하지 않음) | 의존 열두 개를 넘겨야 한다. 4-3까지 하고 읽기 편하면 하지 않는다 | `talk/ask.ts` | 위와 같음 | **높음** |
| 5-1 | 문서 | 기술명세 2장 "화면 코드의 자리"에 `talk/`를 적고, 398줄의 `fresh`를 바로잡고, 4.20의 이름이 맞는지 본다. CLAUDE.md의 시험 수. ROADMAP "최근 작업" | 없음 | 없음 | 낮음 |
| 5-2 | 마지막 확인 | `npm run e2e:build`, 가짜 AI 시험 묶음, 실제 AI 전체(`npm run e2e`) 한 번 | 없음 | 4.3 | |

되돌리기: 단계끼리 기대는 것은 2-1(타입)뿐이다. 3-1~3-4는 서로 기대지 않으므로 어느 하나만 `git revert` 할 수 있다. 4단계는 3단계 뒤에 하고, 4-1~4-3은 뒤에서부터 되돌린다. 0단계는 되돌리지 않는다.

끊어 갈 수 있는 자리: 0단계 끝, 2단계 끝, 3단계 끝. 어디서 멈춰도 배포할 수 있는 상태다. 단계 중간에는 배포하지 않는다.

### 3.4 하지 않는 편이 나은 것

| 무엇 | 까닭 |
| --- | --- |
| `chain`, `pump`, `leadNext`, `sendNext`, `say`, `decide`, `stop`을 파일로 나누기 | 서로를 부르는 고리다. 나누면 큰 맥락 객체가 생기고, 동기 구간과 `finally` 순서(2.2, 2.3)가 파일 사이에 흩어진다 |
| 방마다 지도 스무 개를 방별 객체 하나로 묶기 | 모든 줄을 건드린다. "없음"과 "0", "지움"의 뜻이 지도마다 다르다(`tails`, `jobs`, `fresh`) |
| 사라진 대화의 재시도 세 갈래(D10)와 `set` 세 갈래(D9) 합치기 | 조금씩 다르다(`runId` 바꾸는 법, `problem: null` 유무). 합치면 동작이 바뀐다 |
| 클래스나 상태 기계 라이브러리로 바꾸기 | 동작을 바꾸지 않는다는 기준과 맞지 않는다 |
| `stopLane`의 되풀이, `quiet`의 다시 보기 고치기 | 옮기기만 한다 |
| `chain` 같은 문서에 적힌 이름 바꾸기 | 기술명세 여러 절이 그 이름으로 계약을 적었다 |

---

## 4. 시험 제안

### 4.1 리팩토링 전에 더할 특성 시험: 흐름 트레이스 (0-1)

지금 시험의 가장 큰 빈틈(G1)을 메운다. 가짜 백엔드의 모든 호출과 `onChange`를 한 줄씩 적어 스냅숏으로 고정한다.

만드는 법(도우미는 시험 파일 안에 둔다. 2.7):

```ts
// src/talk.trace.test.ts
function traced(cli: FakeCli, room: Room) {
  const backend = memoryBackend(cli);
  const trace: string[] = [];
  const proxy = new Proxy(backend, { get(t, k, r) {
    const f = Reflect.get(t, k, r);
    if (typeof f !== "function" || k === "createRoom") return f;
    return (...a: unknown[]) => { trace.push(`→ ${String(k)} ${norm(a)}`); return f.apply(t, a); };
  } });
  const talk = createTalk(proxy, (id, what) => trace.push(`◆ ${what} ${brief(talk, id)}`), undefined, undefined, 0);
  return { backend, talk, trace };
}
```

- `norm`: UUID는 처음 나온 순서로 `#1`, `#2`로, 시각(ISO)은 `<t>`로, `took`과 `sinceMs`는 `<n>`으로 바꾼다. 코덱스의 권한 프로필 이름(`office-<UUID>`)도 이것으로 고정된다.
- `runCli`: `cmd`, `args`, `cwd`, `streamStderr`, `prompt`를 모두 적는다. 프롬프트 안의 역할 지시문(`INSTRUCTIONS(role, browser)`, `SOLO_INSTRUCTION`)과 `TERMINAL_REMINDER`는 `<지시문:lead>` 같은 표시로 바꾼다(지시문 글을 고칠 때 스냅숏이 깨지지 않게). 나머지는 원문 그대로다.
- `brief`: 그때의 `state()`(`live`와 `work`의 역할, AI, 글, 도구, 대상, `retry`, `hook`, `problem`, `who`, `code`), `jobs()`의 수, `queue()`의 수, `next()`.
- 약속이 끝난 자리(`say`가 돌아온 때)는 적지 않는다. 서로 독립인 갈래의 마이크로태스크 순서에 기대는 줄을 만들지 않으려는 것이다.
- 팀장과 작업이 함께 도는 시나리오는 문(gate)으로 한 번에 한 갈래만 움직이게 한다.

시나리오(각각 `expect(trace).toMatchSnapshot()`):

| 번호 | 시나리오 | 고정하는 것 |
| --- | --- | --- |
| T1 | 1:1 방 한 턴(클로드, 글 조각 스트리밍) | 첫 턴의 글, 스트리밍 `live` 순서, 저장 순서 |
| T2 | 팀: 팀장, 만들기(코덱스), 검토 통과, 팀장 마무리 | 넘기기, 새 대화, 코덱스 인자와 기록 읽기, `fixText`, `settled` 한 번 |
| T3 | 검토가 고치라고 함, 고침, 다시 검토 | 이어가는 대화, 고정점 비교 |
| T4 | 합의안 카드, 승인, 설계, 만들기, 검토, 팀장 | 카드 상태 변화의 순서 |
| T5 | 이어가기, 대화가 사라져 새 대화로 다시 | `setSession(null)`, `runId` 바뀜 |
| T6 | 모델 거절, 다음 모델, 알림 한 줄 | `models`, 앱의 말 |
| T7 | 서버 오류로 끊김(나온 글 있음), 다시 | `cut`, `problem`, `who`, `code`, 다시 할 때 말을 또 남기지 않음 |
| T8 | 팀장이 답하는 중에 멈춤 | `cancel`, 남는 글, `settled` 없음 |
| T9 | 실행 카드 승인과 결과, 계속 허용 뒤 자동 실행 | `decideConfirm`, `runConfirm`, `sh -lc`, `finishConfirm`, 팀장에게 가는 글 |
| T10 | 팀장이 키를 보냄, 터미널 결과, 팀장 | 키 대기와 두 번째 `chain` |
| T11 | 쌓인 말과 먼저 보내기 | `live` 알림과 보내는 순서 |
| T12 | 대화가 70% 참, 인계 노트, 새 대화 | 인계 턴의 인자, `setHandover`, 앞선 대화 글 |
| T13 | 브라우저 왕복 두 번, 외부 사이트 카드 | `browserDo`, `browserLook`, 카드, 다음 턴의 글과 이미지 |
| T14 | 작업이 도는 동안 팀장과 말함, 멈추기 카드 승인 | `[뒤에서 도는 작업]`, `stopWork`, 바뀐 파일 글 |
| T15 | 제미나이 방 한 턴 | `streamStderr`, `hooksGet`을 부르지 않음 |

### 4.2 빈틈 시험 (0-2, 0-3)

`talk.test.ts`에 더한다. 모두 지금 코드에서 통과해야 한다.

- G2~G4: 가짜 CLI가 한도 줄, `codex_mcp_timeout`으로 던지기, `codex_mcp_exit`로 던지기, 로그인 실패와 한도가 함께 온 경우를 내고 `state().problem`을 본다.
- G5: `backend.hooksSet("claude", false)` 뒤 `mcpList`를 부르지 않는지, 제미나이 방에서 `hooksGet`을 부르지 않는지, `mcpList`가 던져도 `runCli`가 불리는지(`vi.spyOn`).
- G6: 팀장 턴 뒤 `backend.fixed`가 비어 있고, 만들기와 1:1 턴 뒤 한 건씩인지. 띄우기 전에 멈춘 쓰기 턴도 한 건인지.
- G7: 사이트 열기 카드 승인(`browserDo`의 셋째 인자가 카드 id), 시작 전에 거절돼 `finishConfirm`이 `not_running`을 던지면 카드가 나중에로 가는지, 팀장의 탭을 기다리다 멈추면 카드가 나중에로 가는지.
- G8: `addAllow`가 던지면 카드가 나중에로 돌아가고 `decide`가 던지는지.
- G9: 팀장이 키를 계속 보내도 결과를 세 번만 돌려주는지.
- G10: `openTerm`이 던지면 카드가 실패로 끝나고 팀장이 그 글을 받는지.
- G11: 실패한 작업과 기다리는 작업이 있을 때 "다시"의 도는 순서.
- G12, G13: 모델 거절 뒤 이어가는 대화로 다시 띄우는지, 자동 인계 중 멈춤.
- H1~H3(0-3): `/tmp/office-talk-probe/probe.test.ts`를 바탕으로 바라는 동작을 쓰고 `it.fails`로 건다. 고치기로 정해지면 그 커밋에서 `it`로 바꾼다.

단위 시험(2단계): `talk/outcome.test.ts`에 실패 분류 표(입력 `fail`, `limit`, `mcpProblem`, `code`와 기대 `Problem`), 실패 사건의 우선순위 표. `talk/flow.test.ts`에 `hold`, `release`, `follow`, `quiet`의 다시 들어옴과 `byUser`.

### 4.3 단계마다 돌릴 것

모든 커밋(실제 AI 없음, 10초 안):

```bash
cd app
npx tsc --noEmit
npm test                                   # 683건 + 더한 시험. 실패 0
git status --short src/__snapshots__       # 0-1 커밋 뒤로는 빈 출력이어야 한다
```

옮기는 커밋의 검토:

```bash
git show --stat HEAD
git show --color-moved=dimmed-zebra --color-moved-ws=ignore-all-space HEAD
git diff HEAD~1 -- src/i18n/hangul.test.ts   # 옮기기만 했는지(항목 수 같음)
```

3단계 끝과 4단계 끝(가짜 AI만. `npm run e2e:build`가 먼저다. 다른 앱 시험과 겹치지 않게 일꾼 하나만):

```bash
npm run e2e:build
e2e/run.sh queue.spec.mjs  env PATH=$PWD/e2e/fake-slow:$PATH OFFICE_NO_PATHFIX=1    # 쌓인 말, 먼저 보내기
e2e/run.sh notify.spec.mjs env PATH=$PWD/e2e/fake-slow:$PATH OFFICE_NO_PATHFIX=1    # settled 알림
e2e/run.sh others.spec.mjs env PATH=$PWD/e2e/fake-slow:$PATH OFFICE_NO_PATHFIX=1    # 여러 방
e2e/run.sh cut.spec.mjs    env PATH=$PWD/e2e/fake-cut:$PATH  OFFICE_NO_PATHFIX=1    # 끊긴 답
e2e/run.sh rules.spec.mjs  env FAKE_SLOW=1 PATH=$PWD/e2e/fake-slow:$PATH OFFICE_NO_PATHFIX=1
e2e/run.sh auth-fail.spec.mjs env PATH=$PWD/e2e/fake-claude:$PATH OFFICE_NO_PATHFIX=1
e2e/run.sh browser.spec.mjs                                                         # 브라우저 왕복과 사이트 카드(3-3, 3-4, 4-2 뒤에는 꼭)
e2e/run.sh perf.spec.mjs                                                            # 스트리밍 묶기
```

이 묶음은 따로 돌려 보지 않았다. 시험마다 방을 새로 만들지만 `e2e/.data`를 같이 쓰므로, 처음 돌릴 때 따로 도는지 확인하고 안 되면 `rm -rf e2e/.data` 뒤 `backend.spec.mjs`, `rooms.spec.mjs`부터 돌린다. `cut.spec`의 첫 시험은 가끔 시간 초과가 난다(ROADMAP에 적힌 흔들림).

마지막에 한 번(5-2, 실제 AI 스무 번 안팎, 8~9분): `npm run e2e`. 제미나이 주간 한도가 낮으면(지금 29%) `flow.spec`의 제미나이 방과 `attach.spec`의 제미나이 이미지가 한도로 실패하고 거기서 멈춘다. 그때는 나머지를 하나씩 이어 돌린다. `npm run measure`, `npm run probe:isolation`과 함께 돌리지 않는다. `probe:isolation`은 `ai/*.ts`를 건드리지 않으므로 필요 없다.

---

## 5. 할 가치가 있는가

절반은 분명히 할 만하고, 나머지 절반은 조건이 붙는다. 0단계(시험만 더하기)는 리팩토링과 상관없이 값이 있다. 지금 `talk.ts`는 `onChange`와 저장의 순서라는 가장 중요한 계약이 시험으로 고정돼 있지 않고, 읽기만 해도 잠복 동작 셋이 나올 만큼 사람이(그리고 AI가) 머리로 따라가기 어려운 자리에 와 있다. 트레이스 시험은 앞으로 이 파일을 고치는 모든 일의 안전망이 된다. 1~3단계(이름, 순수 함수, 잎 떼기)는 얻는 것이 뚜렷하다. 턴 실행과 실패 분류, 흐름 종료 추적, 실행 카드가 따로 읽히고 따로 시험되며, `createTalk`는 984줄에서 680줄쯤으로 줄고 남는 것은 "누가 다음에 도는가"뿐이다. 위험은 옮기기에 그치고, 한 단계씩 되돌릴 수 있다. 다만 3-2(흐름 종료 추적)는 다시 들어옴에 기대는 코드라 조심해서 옮긴다. 4단계(`ask` 나누기)는 위험에 비해 얻는 것이 작다. 줄 수는 줄지 않고 읽기만 편해지며, 저장 순서와 멈춤 처리가 걸려 있다. `ask`를 곧 고칠 일(예: 네이티브 앱 창 제어처럼 브라우저 왕복과 닮은 고리를 하나 더 넣는 일)이 잡혔을 때 그 앞에 하는 것이 맞고, 그런 일이 없으면 미룬다. 흐름의 몸통을 파일로 쪼개는 것과 방별 상태를 하나로 묶는 것은 하지 않는다. 드는 것은 커밋 12개 안팎(0단계 3, 1~3단계 8~9), 코덱스 Sol의 만들기와 클로드의 검토 각 몇 번, 마지막의 실제 AI 시험 한 번이다. 시기는 지금(0.1.27을 막 올린 뒤)이 좋다. 다음 배포까지 써 볼 시간이 있고, 단계의 중간에는 배포하지 않는다. 권하는 순서: 0단계를 먼저 하고, 잠복 동작 셋을 고칠지 대표님이 정하고, 1~3단계를 하고, 4단계는 미룬다.
