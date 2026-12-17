# AI 코딩 CLI 헤드리스 동작 실측 결과

측정일 2026-11-29, macOS (Darwin 25.6.0, arm64). 아래 내용은 전부 이 맥에서 실제로 실행해 관찰한 것이다. 실행하지 못한 항목은 "미확인"으로 표시하고 이유를 적었다.

## 0. 측정 방법과 전제

- 작업 폴더: `.../scratchpad/cli-probe/` 안에서만 작업했다. CLI의 cwd는 그 아래 `w/` (파일 `zebra-quokka-7391.txt`, `pic.png` 두 개만 있음)로 줬다. 로그와 프롬프트 파일이 모델 눈에 띄지 않게 하려고 하위 폴더를 썼다.
- 실행기: `tools/run.py`. 자식 프로세스를 새 세션(프로세스 그룹)으로 띄우고, stdin은 프롬프트 파일, stdout은 줄 단위로 시각을 기록, stderr는 별도 파일로 받았다. 환경변수는 `HOME USER LANG TMPDIR SHELL LOGNAME PATH`만 넘겼다 (부모 Claude Code 세션의 `CLAUDE_*` 변수가 섞이지 않게 하려는 것으로, 데스크톱 앱이 띄우는 상황과 비슷하다).
- 원본 로그: `logs/<라벨>.out` (stdout), `.err` (stderr), `.meta` (종료 코드, 시간), `.ts` (줄별 도착 시각).
- 이 맥의 사용자 설정이 결과에 영향을 준다. 다른 PC에서는 기본값이 다를 수 있다.

| CLI | 사용자 설정에서 확인한 기본값 | 영향 |
|---|---|---|
| claude | `~/.claude/settings.json` 의 `permissions.defaultMode = "auto"` | 플래그 없이 띄우면 `permissionMode: "auto"` 로 시작한다 (init 줄에서 확인) |
| codex | `~/.codex/config.toml` 의 `approval_policy = "never"`, `sandbox_mode = "danger-full-access"` | 플래그 없이 `codex exec` 하면 샌드박스 없이 전체 권한이다. 그래서 파일 관련 테스트는 전부 `-s` 를 명시했다 |
| grok | `~/.grok/config.toml` 의 `[ui] permission_mode = "always-approve"` | `--permission-mode default` 를 줘도 파일 쓰기와 셸 실행이 승인 없이 통과했다 (원인이 이 설정인지는 미확인) |

gemini 는 설치되어 있지 않아 (`which gemini` 실패) 테스트하지 않았다. 설치도 하지 않았다.

## 1. 정체

| CLI | 실체 | 버전 |
|---|---|---|
| claude | `~/.local/bin/claude` → `~/.local/share/claude/versions/2.1.332` 심볼릭 링크. Mach-O arm64 네이티브 실행 파일 | `2.1.332` |
| codex | 이 기기에서는 **sh 스크립트 래퍼**를 거쳐 공식 npm 패키지 `@openai/codex`의 `bin/codex.js`(node 스크립트)가 실행되고, 그것이 네이티브 실행 파일(Mach-O arm64)을 띄운다. 기기마다 설치 방식이 다를 수 있으므로 앱은 PATH에서 찾은 `codex`를 그대로 실행한다 | `codex-cli 0.172.0` |
| grok | `~/.local/bin/grok` → `~/.grok/bin/grok` 심볼릭 링크. Mach-O arm64 네이티브 | `grok 1.0.92 (b06756fd6256) [stable]` |


## 2. stdin 프롬프트로 비대화형 실행

세 CLI 모두 stdin 프롬프트가 된다. 프롬프트 파일이나 argv 로 물러날 필요가 없었다.

```bash
# claude
claude -p --output-format stream-json --verbose < prompt.txt

# codex  (PROMPT 인자를 생략하면 stdin 을 읽는다. stderr 에 "Reading prompt from stdin..." 출력)
codex exec --json --skip-git-repo-check -s read-only < prompt.txt

# grok   (-p 뒤에 단어가 하나도 없으면 stdin 을 읽는다. -p 를 맨 뒤에 두는 것이 안전하다)
grok --output-format streaming-json --permission-mode default -p < prompt.txt
```

- codex 는 git 저장소가 아닌 폴더에서 `--skip-git-repo-check` 를 붙여 실행했다 (붙이지 않은 경우는 테스트하지 않음).
- stdin 이 비어 있을 때 (`/dev/null`): claude 는 종료 코드 1, stderr `Error: Input must be provided either through stdin or as a prompt argument when using --print`. codex 는 종료 코드 1, stderr `No prompt provided via stdin.`. grok 은 종료 코드 1, stderr `grok: -p -: prompt is empty`.

## 3. 스트리밍 출력 형식

### claude: `--output-format stream-json --verbose` (+ `--include-partial-messages`)

한 줄에 JSON 하나. 대표 줄 (긴 필드는 잘랐다):

```
{"type":"system","subtype":"hook_started","hook_id":"...","hook_name":"SessionStart:startup","session_id":"4155f437-..."}
{"type":"system","subtype":"init","cwd":".../cli-probe/w","session_id":"4155f437-...","tools":[...141개],"model":"claude-fable-5-2","permissionMode":"auto","claude_code_version":"2.1.332",...}
{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"OK"}},"session_id":"...","parent_tool_use_id":null,"uuid":"...","api_message_id":"msg_..."}
{"type":"assistant","message":{"model":"claude-fable-5-2","id":"msg_...","role":"assistant","content":[{"type":"text","text":"OK"}],"usage":{...}},"session_id":"..."}
{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","resetsAt":1795894200,"rateLimitType":"five_hour","unifiedWindows":{"five_hour":{"utilization":0.34,...},"seven_day":{"utilization":0.28,...}}},"session_id":"..."}
{"type":"result","subtype":"success","is_error":false,"result":"OK","session_id":"...","total_cost_usd":0.4716874,"usage":{...},"permission_denials":[],"num_turns":1,"duration_ms":4750,...}
```

`--include-partial-messages` 를 붙이면 `stream_event` 줄이 추가된다. 관찰한 순서: `message_start` → `content_block_start` (thinking) → `content_block_delta` (`thinking_delta`, 본문은 빈 문자열이고 `estimated_tokens` 만 있음) → `signature_delta` → `content_block_stop` → `content_block_start` (text) → `content_block_delta` (`text_delta`) → `content_block_stop` → `message_delta` (stop_reason, usage) → `message_stop`. 이와 별도로 `{"type":"system","subtype":"thinking_tokens","estimated_tokens":150,...}` 줄도 나온다.

| 용도 | 필드 |
|---|---|
| (a) 증분 텍스트 | `type=stream_event` 이고 `event.type=content_block_delta`, `event.delta.type=text_delta` 일 때 `event.delta.text` (`--include-partial-messages` 필요) |
| (b) 최종 답 | `type=result` 줄의 `result`. 중간 완성본은 `type=assistant` 의 `message.content[].text` |
| (c) 도구 사용 | `type=assistant` 의 `message.content[]` 중 `type=tool_use` (`id`, `name`, `input`). 결과는 `type=user` 의 `message.content[]` 중 `type=tool_result` (`tool_use_id`, `content`, `is_error`) |
| (d) 세션 id | 모든 줄의 `session_id`. 첫 줄(hook_started)부터 들어 있다 |
| (e) 사용량/한도 | `type=rate_limit_event` 의 `rate_limit_info`, `result` 줄의 `usage`, `total_cost_usd`, `modelUsage` |
| (f) 오류 | `result` 줄의 `is_error=true`, `subtype` (예: `error_during_execution`). 권한 거부는 `{"type":"system","subtype":"permission_denied","tool_name":"Write","message":"..."}` 와 `result.permission_denials` |

주의: 한 줄이 매우 길다. `commands_changed` 줄이 131,947 바이트, `init` 줄이 24,398 바이트였다. 사용자 훅 출력(`hook_response`)과 스킬 목록도 그대로 stdout 에 나온다. 첫 20줄은 전부 SessionStart 훅 줄이었다.

### codex: `--json`

```
{"type":"thread.started","thread_id":"01a222ff-6312-7f40-a46d-5451c5c56009"}
{"type":"turn.started"}
{"type":"item.started","item":{"id":"item_1","type":"command_execution","command":"/bin/zsh -lc \"printf '안녕' > hello.txt\"","aggregated_output":"","exit_code":null,"status":"in_progress"}}
{"type":"item.completed","item":{"id":"item_1","type":"command_execution","command":"...","aggregated_output":"","exit_code":0,"status":"completed"}}
{"type":"item.completed","item":{"id":"item_2","type":"agent_message","text":"완료\n..."}}
{"type":"turn.completed","usage":{"input_tokens":53162,"cached_input_tokens":33408,"cache_write_input_tokens":0,"output_tokens":312,"reasoning_output_tokens":240}}
```

| 용도 | 필드 |
|---|---|
| (a) 증분 텍스트 | **없음.** 토큰 단위 델타 줄이 나오지 않았다. 메시지 하나가 완성되면 `item.completed` 한 줄로 온다 (에코 테스트 답 전체가 17.0초 시점에 한 줄로 도착) |
| (b) 최종 답 | 마지막 `item.completed` 중 `item.type=agent_message` 의 `item.text`. 전용 "result" 줄은 없다. 도구 실행 전 중간 안내 문장도 같은 형태로 온다 |
| (c) 도구 사용 | `item.started` / `item.completed` 의 `item.type=command_execution` (`command`, `aggregated_output`, `exit_code`, `status`) |
| (d) 세션 id | 첫 줄 `thread.started` 의 `thread_id` |
| (e) 사용량/한도 | `turn.completed` 의 `usage`. 한도(rate limit) 정보 줄은 관찰되지 않았다 |
| (f) 오류 | 스트림 안의 오류 이벤트는 관찰하지 못했다 (미확인: 모델 호출 중 오류를 일으키지 못함). 잘못된 resume id 는 stdout 이 0줄이고 stderr 에 `Error: thread/resume: thread/resume failed: no rollout found for thread id ... (code -32600)`, 종료 코드 1 |

### grok: `--output-format streaming-json` (기본 형식) 또는 `streaming-messages-json`

`streaming-json` 대표 줄:

```
{"type":"available_commands","tools":["run_terminal_command","read_file",...],...}        ← 5~7KB, 한 실행에 3~4번 반복
{"type":"thought","data":"사용자가 지정한 두 줄을 코드 블록 "}
{"type":"text","data":"OK"}
{"type":"tool_call","toolCallId":"call-66a5...-0","title":"write","kind":"write","status":"pending","toolName":"write","rawInput":{"file_path":".../w/hello.txt","content":"안녕\n"},"content":[],"locations":[]}
{"type":"tool_call_update","toolCallId":"call-66a5...-0","status":"completed","content":[{"type":"diff","path":"...","oldText":"","newText":"안녕\n"}],...}
{"type":"usage","usage":{"input_tokens":35195,"output_tokens":74,"cache_read_input_tokens":7040,"reasoning_tokens":73},"signature":"..."}
{"type":"end","stopReason":"end_turn","sessionId":"01a22302-2263-7952-b7ac-b3627e5d2884","requestId":"...","cwd":"...","usage":{...},"num_turns":1,"total_cost_usd":0.02528036,"modelUsage":{"grok-4.7-build":{...}}}
```

`streaming-messages-json` 은 claude 의 stream-json 과 같은 모양이다. `{"type":"system","subtype":"init","session_id":...,"permissionMode":"default",...}` → `{"type":"assistant","message":{...}}` → `{"type":"user","message":{"content":[{"type":"tool_result",...}]}}` → `{"type":"result","subtype":"success","is_error":false,"result":"파랑","total_cost_usd":...,"usage":{...}}`. `--include-partial-messages` 를 붙이면 `stream_event` 줄 (`message_start`, `content_block_delta` 의 `text_delta` / `thinking_delta`, `message_stop`)도 나온다. claude 와 달리 `thinking_delta.thinking` 에 실제 생각 글이 들어 있었다.

| 용도 | `streaming-json` | `streaming-messages-json` |
|---|---|---|
| (a) 증분 텍스트 | `type=text` 의 `data` (조각 단위) | `stream_event` 의 `event.delta.text` (`--include-partial-messages` 필요) |
| (b) 최종 답 | **전용 필드 없음.** `text` 조각을 이어 붙여야 한다. `end` 줄에는 답 본문이 없다 | `type=result` 의 `result` |
| (c) 도구 사용 | `tool_call` (`toolName`, `rawInput`, `status`), `tool_call_update` (`status`: `in_progress` / `completed` / `failed`) | `assistant` 의 `tool_use`, `user` 의 `tool_result` |
| (d) 세션 id | **마지막 `end` 줄의 `sessionId` 에만** 있다 | 첫 줄 `init` 의 `session_id`, 이후 모든 줄 |
| (e) 사용량/한도 | `usage` 줄, `end` 줄의 `usage`, `total_cost_usd`, `modelUsage`. 한도 정보는 없음 | `result` 줄의 `usage`, `total_cost_usd`, `modelUsage` |
| (f) 오류 | `{"type":"error","message":"..."}` (잘못된 resume id 에서 관찰). 취소 시 `{"type":"end","stopReason":"cancelled",...,"usage_is_incomplete":true}` | 미확인 (이 형식으로 오류를 일으켜 보지 않음) |

관찰한 특이점: `streaming-json` 에서 `thought` 조각은 실시간으로 왔지만, 에코 테스트의 `text` 조각 49개는 전부 같은 밀리초(58.569~58.571초)에 한꺼번에 도착했다. `streaming-messages-json` + partial 실행(g2)에서도 첫 줄(init)이 4.57초에야 나왔고 모든 줄이 0.35초 안에 몰려 나왔다. 글자 단위 타이핑 효과가 항상 보장된다고 볼 수 없다.

## 4. 프롬프트 충실도

보낸 프롬프트 (`in/fid.txt`, stdin):

```
아래 두 줄을 한 글자도 바꾸지 말고 코드 블록 안에 그대로 다시 출력해. 다른 말은 하지 마.
첫째 줄: "큰따옴표" '작은따옴표' 🙂 $HOME `백틱`   공백   셋
둘째 줄: 끝\n아님 100% ~/x && echo $(whoami)
```

| CLI | 에코 결과 | 판정 |
|---|---|---|
| claude | 두 줄이 바이트 단위로 동일하게 돌아옴 (`result` 필드) | 온전 |
| codex | 두 줄이 동일하게 돌아옴 (`agent_message.text`) | 온전 |
| grok | `"큰따옴표" '작은따옴표' 🙂 $HOME \`백틱\`   공백   셋` / `끝\n아님 100% ~/x && echo $(whoami)` 로 돌아옴. 특수문자, 이모지, 공백 3칸, `\n` 리터럴 모두 그대로. 다만 "첫째 줄: ", "둘째 줄: " 머리말은 빠졌다 | 문자 전달은 온전. 머리말 누락은 모델의 해석이다 (thought 에 "라벨이며 출력 대상이 아니다" 라고 적혀 있음) |

세 CLI 모두 `$HOME`, `$(whoami)`, 백틱이 셸에서 확장되지 않았다. stdin 으로 넘기면 이스케이프가 필요 없다.

## 5. 멀티턴 (다른 프로세스에서 이어가기)

```bash
# claude: 1턴 출력의 session_id 를 받아서
claude -p --output-format stream-json --verbose --resume 4155f437-38e2-49d8-b295-981791a73573 < turn2.txt

# codex: 1턴 thread.started 의 thread_id 를 받아서. 프롬프트 자리에 "-" 를 주면 stdin
codex exec resume 01a222ff-6312-7f40-a46d-5451c5c56009 - --json --skip-git-repo-check -c 'sandbox_mode="read-only"' < turn2.txt

# grok: 1턴 end 줄의 sessionId 를 받아서
grok -r 01a22302-2263-7952-b7ac-b3627e5d2884 --output-format streaming-messages-json --permission-mode default -p < turn2.txt
```

| CLI | 2턴 답 | 세션 id 유지 |
|---|---|---|
| claude | `파랑` | 같은 `session_id` 유지 |
| codex | `파랑` | 같은 `thread_id` 유지 |
| grok | `파랑` | 같은 `session_id` 유지 |

- `codex exec resume` 에는 `-s` 와 `-C` 옵션이 없다 (help 에서 확인). 샌드박스는 `-c 'sandbox_mode="..."'` 로 줬다.
- 없는 세션 id 로 resume 하면 세 CLI 모두 종료 코드 1. claude 는 stdout 에 `{"type":"result","subtype":"error_during_execution","is_error":true,...}` 한 줄 + stderr `No conversation found with session ID: ...`. grok 은 stdout `{"type":"error","message":"No saved copy of session ... was found remotely. ..."}` + stderr 에도 같은 내용 (원격 복원을 시도한다).
- claude 와 grok 에는 새 대화의 id 를 앱이 정해 주는 `--session-id <uuid>` 플래그가 있다 (help 에서 확인, 실행은 미확인).

## 6. 역할 / 시스템 프롬프트

| CLI | 플래그 | 새 세션에서 | resume 에서 |
|---|---|---|---|
| claude | `--append-system-prompt '모든 답 끝에 [검토] 라고 붙여라'` | 확인됨: 답 끝에 `[검토]` 가 붙음 (c4) | **적용 안 됨**: 답이 `파랑` 뿐 (c2). help 에 따르면 `--system-prompt-snapshot` 기본값이 on 이라 첫 요청 때의 시스템 프롬프트를 기록해 resume 에서도 그대로 쓴다. `--system-prompt-snapshot off` 로 바뀌는지는 미확인 |
| codex | `-c 'developer_instructions="모든 답 끝에 [검토] 라고 붙여라"'` | 확인됨: 답 끝에 `[검토]` 가 붙음 (x3) | 미확인 (호출 수 절약) |
| grok | `--rules '모든 답 끝에 [검토] 라고 붙여라'` | 확인됨: 코드 블록 뒤에 `[검토]` 가 붙음 (g3) | **적용 안 됨**: 답이 `파랑` 뿐 (g2) |

resume 에서 안 붙은 두 경우는 2턴 프롬프트가 "한 단어로" 였기 때문에 모델이 사용자 지시를 우선했을 가능성도 있다. 다만 grok 은 새 세션에서 비슷한 충돌("다른 말은 하지 마")이 있을 때 규칙을 따랐다. 안전한 설계는 역할을 대화의 첫 턴에 넣는 것이다.

사용자 전역 설정이 답에 섞인다. codex 답 끝에 `생략한 작업·알려진 위험 없음.` 같은 문장이 붙었는데, 이는 사용자가 설치한 플러그인(ponytail)의 지시로 보인다. claude 도 SessionStart 훅 10개가 매 실행마다 돈다.

## 7. 작업 폴더

| CLI | 방법 | 검증 |
|---|---|---|
| claude | 프로세스 cwd | 확인됨: `init` 줄의 `cwd` 가 `.../cli-probe/w`, `ls` 결과에 `zebra-quokka-7391.txt` (c4). 별도 cwd 플래그는 help 에 없다 |
| codex | 프로세스 cwd, 또는 `-C <DIR>` | 확인됨: 프로세스 cwd 를 `in/` 으로 두고 `-C .../w` 를 줬더니 `zebra-quokka-7391.txt`, `pic.png` 를 나열 (x4). 프로세스 cwd 만으로도 동작 (x5 에서 `w/hello.txt` 생성) |
| grok | 프로세스 cwd, 또는 `--cwd <DIR>` | 확인됨: 프로세스 cwd 를 `in/` 으로 두고 `--cwd .../w` 를 줬더니 `w/` 의 파일을 나열하고 `init.cwd` 도 `w` (g4). 프로세스 cwd 만으로도 동작 (g5) |

## 8. 파일 편집 권한

| CLI | 가장 좁은 허용 방법 (검증) | 그 플래그 없이 |
|---|---|---|
| claude | `--permission-mode acceptEdits` → `hello.txt` 생성됨, 내용 `ec95 88eb 8595` (= `안녕`), `permission_denials: []` (c5) | `--permission-mode manual` 로 실행하면 **멈추지 않고 자동 거부**: `{"type":"system","subtype":"permission_denied","tool_name":"Write",...}` 줄이 나오고 모델이 "쓰기 권한이 승인되지 않았다" 고 답한 뒤 종료 코드 0 으로 끝남 (c4). 같은 실행에서 `ls` (Bash) 와 Read 는 허용됐다. 이 맥에서 플래그를 아예 안 주면 설정 때문에 `auto` 모드가 된다 (auto 모드에서의 쓰기는 테스트하지 않음) |
| codex | `-s workspace-write` → 셸 명령 `printf '안녕' > hello.txt` 로 생성됨, 내용 `ec95 88eb 8595` (x5) | `-s read-only` 로 실행하면 **멈추지 않고** 모델이 시도 없이 "파일 시스템이 읽기 전용이어서 만들 수 없다" 고 답함, 종료 코드 0 (x4). 쓰기 명령이 실제로 샌드박스에 막히는 모습은 관찰하지 못했다. 이 맥에서 `-s` 를 아예 안 주면 설정상 `danger-full-access` 다 (테스트하지 않음) |
| grok | 플래그가 필요 없었다. `--permission-mode default` 만으로 `hello.txt` 가 생성됨 (g4: `search_replace`, g5: `write` 도구). 셸 명령 `sleep 45` 도 승인 없이 실행됨 (g9). `acceptEdits` 는 따로 테스트하지 않았다 | 막는 방법으로 `--deny Write --deny Edit` 를 검증: `search_replace`, `write`, 그리고 `printf > hello.txt` 셸 명령까지 모두 `tool_call_update.status = "failed"` 로 **자동 거부**, 멈추지 않고 "편집 권한이 거부되어 파일을 쓸 수 없습니다" 로 종료 코드 0 (g8). 파일은 생기지 않았다 |

grok 관련 미확인 사항:
- 로컬 문서(`~/.grok/docs/user-guide/14-headless-mode.md`)는 "승인이 필요한 도구 호출은 `--always-approve` 없이는 거부된다" 고 적고 있는데 실제로는 통과했다. 원인이 `config.toml` 의 `permission_mode = "always-approve"` 인지는 설정을 바꿔야 확인할 수 있어서 하지 않았다.
- `--sandbox read-only` 를 줘도 `hello.txt` 가 생성됐다 (g5). 이 프로필은 문서상 `/tmp` 쓰기를 허용하고 테스트 폴더가 `/private/tmp` 아래라서 결론을 낼 수 없다. 일반 프로젝트 폴더에서의 동작은 미확인.

## 9. 이미지 입력

64x64 단색 빨강 PNG (`w/pic.png`, 168바이트)로 테스트.

| CLI | 방법 | 결과 |
|---|---|---|
| claude | 프롬프트에 파일 이름을 적음 ("pic.png 이미지를 열어 보고...") → 모델이 `Read` 도구로 읽음 (tool_result 에 base64 이미지가 실림) | 확인됨: "전체가 단색 빨간색" (c4). 이미지 전용 플래그는 help 에 없다. `--input-format stream-json` 으로 이미지 블록을 넣는 방법은 미확인 |
| codex | `-i <FILE>` 플래그 + stdin 프롬프트 | 확인됨: "이미지 색상: 빨간색" (x4). `-i` 는 여러 값을 받으므로 프롬프트를 argv 로 줄 때는 순서에 주의해야 한다 (stdin 이면 문제없음) |
| grok | 프롬프트에 파일 이름을 적음 → 모델이 `read_file` 도구로 읽음 | 확인됨: "밝은 빨강(solid red)" (g4). `--prompt-json` 으로 이미지 블록을 넣는 방법은 미확인 |

## 10. 취소 (SIGTERM)

프롬프트: "셸에서 sleep 45 를 실행하고, 끝나면 완료라고 답해." 프로세스는 자기만의 프로세스 그룹으로 띄웠다.

| 실험 | claude | codex | grok |
|---|---|---|---|
| 2초 후 PID 에 SIGTERM | 종료 코드 **143**, 0.87초 뒤 종료. MCP 서버 자식 3개 모두 사라짐 | 시그널로 종료 (**종료 코드 없음, signal 15**. 셸에서는 143 으로 보임), 즉시 종료. 이 시점은 아직 sh 래퍼 단계라 stdout 0줄. 남은 자식 없음 | 종료 코드 **143**, 1.5초 뒤 종료. stdout 에 `{"type":"end","stopReason":"cancelled",...}` 줄을 남김. MCP 자식 3개 사라짐 |
| 2초 후 프로세스 그룹에 SIGTERM | 종료 코드 143, 1.0초, 남은 자식 없음 | signal 15, 즉시, 남은 자식 없음 | 종료 코드 143, 1.3초, 남은 자식 없음 |
| 도구 실행 중 (`sleep 45` 가 돌고 있을 때) PID 에 SIGTERM | 10초 시점. 종료 코드 143, 0.72초. `sleep 45` 와 그 부모 zsh (별도 프로세스 그룹) 까지 **모두 정리됨** | 14초 시점. signal 15, 즉시 종료. **`sleep 45` 가 살아남음** (1.5초 뒤 확인). MCP 서버들은 사라짐 | 12초 시점. 종료 코드 143, 1.3초. `sleep 45` 와 zsh **모두 정리됨**, `end`/`cancelled` 줄 출력 |
| 도구 실행 중 프로세스 그룹에 SIGTERM | 미확인 (하지 않음) | 14초 시점. signal 15. **`sleep 45` 가 6.5초 뒤에도 살아 있음** | 미확인 (하지 않음) |

codex 는 도구 명령과 MCP 서버를 각각 자기 프로세스 그룹(pgid = 자기 pid)으로 띄운다. 그래서 `killpg` 로도 실행 중인 명령이 죽지 않았다. 살아남은 `sleep` 은 테스트 후 직접 SIGKILL 했다. codex 를 취소할 때는 앱이 자손 프로세스 트리를 직접 훑어서 죽여야 한다. SIGINT 로 보냈을 때 codex 가 스스로 정리하는지는 미확인.

## 11. 종료 코드와 stderr

| 상황 | claude | codex | grok |
|---|---|---|---|
| 정상 완료 | 0 | 0 | 0 |
| 잘못된 플래그 | 1, stderr `error: unknown option '--no-such-flag'`, stdout 없음 | 2, stderr 에 clap 사용법 메시지, stdout 없음 | 2, stderr 에 clap 사용법 메시지, stdout 없음 |
| 빈 stdin | 1 | 1 | 1 |
| 없는 세션 resume | 1 | 1 | 1 |
| 권한 거부가 있었던 실행 | 0 (`result.permission_denials` 로 판단) | 0 | 0 |
| SIGTERM | 143 | 시그널 15 로 종료 | 143 |
| 정상 실행 중 stderr | 0 바이트 | **매번 있음**: `Reading prompt from stdin...` 과 `ERROR codex_api::endpoint::responses_websocket: failed to connect to Responses WebSocket`, `ERROR rmcp::transport::worker: ... AuthRequired(...)` 같은 로그 줄 (431~702 바이트). 실행은 정상 완료됨 | 0 바이트 |
| 정상 실행 중 stdout | JSON 줄만 | JSON 줄만 (4~7줄) | JSON 줄만 |

stdout 과 stderr 는 합치지 말아야 한다. codex 의 stderr 는 `ERROR` 라는 글자가 있어도 실패가 아니었다. 실패 판정은 종료 코드와 stdout 의 result/turn.completed/end 줄 유무로 해야 한다.

## 12. 기동 시간

짧은 프롬프트 기준, spawn 시점부터의 초.

| CLI | 첫 stdout 줄 | 세션 시작 줄 | 첫 답 텍스트 | 마지막 줄 | 프로세스 종료 |
|---|---|---|---|---|---|
| claude (1턴, c1) | 0.49 (훅 줄) | 약 2.7 (`init`, c2/c3/c5 기준) | 약 7.3 | 7.38 | 8.17 |
| claude (resume, c2) | 0.55 | 2.78 | 3.61 | 3.70 | 4.46 |
| codex (1턴, x1) | 3.26 (`thread.started`) | 3.26 | 12.98 | 13.06 | 14.00 |
| codex (resume, x2) | 2.99 | 2.99 | 6.87 | 6.95 | 8.01 |
| grok streaming-json (1턴, g1) | 0.95 (`available_commands`) | 해당 줄 없음 (`sessionId` 는 `end` 줄) | 6.73 | 7.28 | **10.02** |
| grok messages-json (resume, g2) | 4.57 (`init`) | 4.57 | 4.76 | 4.93 | 7.06 |

- codex 는 첫 줄까지 약 3초가 걸린다 (sh 래퍼의 프록시 확인 + node + 네이티브 기동). 잘못된 플래그 오류도 2.8초 뒤에 나왔다.
- grok 은 마지막 줄(`end`/`result`)을 낸 뒤 프로세스가 끝나기까지 2.1~2.7초가 더 걸렸다. 앱은 프로세스 종료를 기다리지 말고 마지막 줄에서 턴 완료 처리를 해야 한다.
- claude 는 마지막 줄 뒤 약 0.7~0.8초, codex 는 약 1초 뒤에 종료했다.
- grok 은 추론이 길어지면 오래 걸린다. 에코 테스트는 61.6초 (reasoning 토큰 4,148개)였다.

## 13. claude 추가 실측 (앱이 실제로 쓰는 옵션)

측정일 2026-11-29, claude 2.1.332. 앱이 띄우는 명령은 아래와 같다(`app/src/ai/claude.ts`). 2026-12-10에 사용자 훅과 전역 지침을 살리고 방 폴더의 설정을 끄는 조합으로 바꿨다(23번). 아래 표의 실측은 대부분 그 전의 조합에서 했다.

```bash
claude -p --output-format stream-json --verbose --include-partial-messages \
  --setting-sources user --add-dir <방 폴더> --strict-mcp-config \
  --settings '{"apiKeyHelper":"","env":{"CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD":"1","ANTHROPIC_API_KEY":"",…},
              "permissions":{"deny":["Write","Edit","NotebookEdit","Bash"]}}' \
  --permission-prompts none --permission-mode <manual|acceptEdits> \
  [--allowedTools WebFetch,WebSearch] [--model <이름>] --effort <low|medium|high|…> [--resume <session_id>] < prompt.txt
# permissions.deny는 읽기 역할만. 제어 탭에서 훅을 끄면 "disableAllHooks":true를 더한다.
# 2026-11-29~12-09: --setting-sources user,project --strict-mcp-config --settings '{"disableAllHooks":true,"claudeMdExcludes":[…]}'
```

| 항목 | 결과 |
|---|---|
| `--safe-mode` (처음에 쓰던 것) | 사용자의 훅, 플러그인, 스킬, MCP 서버가 꺼진다. `init` 줄이 24,398바이트에서 3,526바이트로 줄고, 도구 25개, MCP 0개. 구독 로그인은 그대로 쓴다. 짧은 물음이 1.9초에 끝났다(전에는 8초). 스킬까지 꺼져 2026-11-29에 아래 조합으로 바꿨다 |
| 예전의 조합(2026-11-29~12-09) | `--setting-sources user,project --strict-mcp-config --settings '{"disableAllHooks":true,"claudeMdExcludes":["**/*"]}'`. 스킬 66개(기본 24, 사용자 폴더의 스킬, 플러그인 스킬, 방 폴더의 `.claude/skills`)를 읽는다. 훅 줄 0, MCP 0, 사용자와 방 폴더의 CLAUDE.md가 빠진다. `init` 6,433바이트, 짧은 물음 1.8초(`--safe-mode`와 같다). 사용자 설정의 `defaultMode: bypassPermissions`는 `--permission-mode`에 덮여 섞이지 않는다. 방 폴더의 `.claude/settings.json`에 허용 규칙, `bypassPermissions`, SessionStart 훅을 넣어도 듣지 않았다. **2026-12-10에 다시 재니 `disableAllHooks`와 `--strict-mcp-config`를 빼면 방 폴더의 훅과 `.mcp.json` 서버가 신뢰를 묻지 않고 실행됐다.** 허용 규칙과 `bypassPermissions`는 그때도 무시됐다(23번) |
| 구독 로그인만 쓰기 (2026-11-30) | 사용자 설정이나 방 폴더의 설정에 `env.ANTHROPIC_API_KEY`, `apiKeyHelper`, `env.ANTHROPIC_AUTH_TOKEN`, `env.ANTHROPIC_BASE_URL`이 있으면 `claude auth status`는 `loggedIn: true`인데 대화는 그쪽으로 간다. 잘못된 키면 `authentication_failed`("Invalid API key · Fix external API key"), 잘못된 주소면 끝나지 않는다. 다른 맥에서 "연결됨인데 대화는 로그인 필요"로 실제로 났다. `--settings`에 `"apiKeyHelper": ""`와 `env`의 그 값들을 빈 문자열로 덮으면 `apiKeySource: none`이 되고 구독 로그인으로 답한다. 방 폴더의 `.claude/settings.json`의 `env`도 읽힌다는 것을 이때 확인했다 |
| `--bare` | 훅과 CLAUDE.md를 끄지만 구독 로그인(OAuth)을 읽지 않는다. 쓸 수 없다 |
| `--setting-sources ""` | 사용자와 방 폴더의 스킬이 모두 빠진다(기본 24개만). `project`만 주면 방 폴더의 스킬만 읽는다 |
| `--permission-mode manual` | 2.1.332에는 `default`라는 값이 없고 `manual`이 그 자리다. `init` 줄에는 `permissionMode: "default"`로 찍힌다 |
| `--permission-prompts none` + `manual` | Read는 통과. Write와 셸의 `echo > 파일`은 자동 거부(`system/permission_denied`, `result.permission_denials`). 파일이 생기지 않았다. 종료 코드 0 |
| `--permission-prompts none` + `acceptEdits` | 작업 폴더 안 Write는 통과(`hello.txt` 생성). **폴더 밖 `../outside.txt` Write는 거부**되고 파일이 생기지 않았다. **셸 명령은 `ls`도 거부**된다. 만들기 역할이 시험을 돌리려면 허용할 명령을 따로 정해야 한다(R3). **2.1.332에서 다시 재니(2026-11-29) 달랐다**: 폴더 안의 `touch`, `ls`, `echo hi > 파일`은 통과하고, `python3 -c ...`와 폴더 밖 `touch ../x`, Write는 거부됐다. `--safe-mode`를 켜도 끄도 같았다 |
| `--model`, `--effort` | `--model sonnet --effort low`로 시작한 대화를 `--model haiku --effort medium --resume`으로 이어도 앞의 답을 기억했다. 대화 id는 그대로다. 생각 깊이를 바꿔도 새 대화로 시작할 필요가 없다 |
| 없는 모델 이름 | `--model no-such-model-x`: 종료 코드 1. `init` 줄의 `model`에는 준 이름이 그대로 찍힌다. `assistant` 줄에 `"error":"model_not_found"`, 글은 `There's an issue with the selected model (…). It may not exist or you may not have access to it.` `result` 줄은 `is_error: true`, `api_error_status: 404`, 비용 0. 쓸 수 없는 모델(구독 등급)도 같은 문구로 보이나 직접 재지는 못했다 |
| 서버 오류와 연결 문제 (2.1.337, 2026-12-07) | `ANTHROPIC_BASE_URL`을 로컬의 가짜 서버(529, 500으로 답함)와 닫힌 포트로 돌려 쟀다. CLI가 스스로 다시 시도한다(기본 열 번. `CLAUDE_CODE_MAX_RETRIES=1`로 줄여 쟀다). 다시 시도할 때마다 `{"type":"system","subtype":"api_retry","attempt":1,"max_retries":1,"retry_delay_ms":514,"error_status":529,"error":"overloaded"}`가 온다(500이면 `"error":"server_error"`, 닿지 못하면 `"error_status":null,"error":"unknown"`). 끝내 실패하면 종료 코드 1, `assistant` 줄에 `"error":"server_error"`(셋 다 같다)와 `model` `<synthetic>`, 글은 `API Error: 529 Overloaded. This is a server-side issue, usually temporary — …`, `API Error: 500 Internal server error. …`, `API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)`. `result` 줄은 `subtype` `success`인데 `is_error: true`, `api_error_status`(529, 500, 닿지 못하면 null)와 `api_error_type`(`overloaded_error`) 또는 `api_error`(`connection_failed`). codex와 agy의 서버 오류는 재지 못했다 |
| 모델 별칭 | `--model opus` → `claude-opus-5-5`, `--model sonnet` → `claude-sonnet-5-5`. 2.1.337(2026-12-07)에서 `--model fable` → `claude-fable-5-2`, `--model haiku` → `claude-haiku-5-5`. 정확한 이름도 받는다: `claude-opus-5-5`, `claude-fable-5-2`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-opus-5`, `claude-fable-5-1`, `claude-sonnet-5`, `claude-haiku-4-5` 여덟 모두 정상으로 답했다. 앱은 별칭을 쓰지 않고 이 이름들로 넘긴다(`init`의 `model`에 준 이름이 그대로 찍힌다). 모델 목록을 내는 명령은 없고, 메시지를 보내지 않고 띄우면(`--input-format stream-json`에 빈 입력) `init` 줄 없이 끝난다. `claude -p "/model"`은 AI를 부르지 않고(`num_turns` 0, 토큰 0, 답의 `model`은 `<synthetic>`) 지금 모델과 고를 수 있는 줄을 글로 낸다: "Current model: \`Fable 5.2\` (effort: high)" 다음 줄에 "Usage: /model <name>. Available: sonnet, opus, haiku, fable, best, sonnet[1m], opus[1m], fable[1m], opusplan, default, or a full model ID."(Max 계정). 판 단위로 쓸 수 있는지는 나오지 않는다. `--model`을 주지 않으면 사용자 설정(`~/.claude/settings.json`)의 `model`로 돈다(앱이 사용자 설정을 읽게 띄우기 때문이다. 이 기기는 `fable`). 옵션을 주지 않고 `--safe-mode`로 띄우면 `claude-opus-5-5`였다(사용자 설정의 모델 지정이 빠진다). 지금의 조합은 사용자 설정을 읽으므로 모델 옵션이 없으면 사용자 설정의 `model`을 따른다 |
| 로그인 안 됨 | 0.5초 만에 끝난다. 모델을 부르지 않는다. `assistant` 줄에 `"error":"authentication_failed"`, 글은 `Not logged in · Please run /login`(한 번도 안 한 경우) 또는 `Failed to authenticate: OAuth session expired and could not be refreshed`(만료). `result` 줄은 `is_error: true`인데 `subtype`은 `success`다. 종료 코드 1 |
| `claude auth status` | 모델을 부르지 않고 JSON을 낸다: `loggedIn`, `authMethod`(`claude.ai`면 구독), `subscriptionType` 등. 로그인 안 됐으면 `"loggedIn": false`. 앱은 이것으로 연결됨/로그인 필요를 가른다 |
| 설정 폴더 | 로그인은 `CLAUDE_CONFIG_DIR`(없으면 `~/.claude`)을 따른다. 이 기기는 `~/.claude`의 로그인이 만료돼 있고, 쓰는 로그인은 다른 설정 폴더에 있다. 앱은 이 변수를 그대로 넘긴다 |
| 윈도우 (2026-11-30, 윈도우 11, claude 2.1.327 `~\.local\bin\claude.exe`) | 앱과 같은 옵션(`claudeArgs`를 그대로 불러 썼다)으로 맥과 같게 돈다. `--settings`의 JSON이 깨지지 않고 전달됐다. `manual`: Read로 한글 파일을 정상으로 읽었다. `acceptEdits`: 폴더 안 Write 통과, 폴더 밖 Write는 `permission_denied`. 셸은 PowerShell 도구이고 승인이 필요한 명령은 거부되며, 이 기기에서는 Git Bash가 있어 Bash 도구(`od`)로 대신 읽었다. npm판 클로드(`claude.cmd`)를 거치는 경우를 위해, Rust의 배치 인자 처리를 흉내 내 `.cmd`가 받는 인자를 찍어 보니 JSON, 따옴표, 한글, 빈칸, `%PATH%`가 그대로 도착했다 |
| 한 턴의 줄 순서 | `init` → `status` → `stream_event`(글자 조각) → `assistant`(완성된 덩어리. `content_block_stop`보다 먼저 온다) → `rate_limit_event` → `result`. 도구를 쓰면 `assistant`가 여러 번 온다 |

### claude 로그인 (2026-11-29 실험)

빈 설정 폴더(`CLAUDE_CONFIG_DIR`)를 따로 주고 `claude auth login < /dev/null`을 터미널 없이 띄웠다. 실제 로그인은 건드리지 않았다.

- 터미널 없이, 입력이 닫힌 상태로도 돈다. stdout에 `Opening browser to sign in…`, `If the browser didn't open, visit:`와 주소, `Paste code here if prompted > `를 내고 기다린다.
- 브라우저에서 로그인하고 허용하자 **코드를 붙이지 않고** `Login successful.`을 내고 종료 코드 0으로 끝났다. 브라우저가 같은 컴퓨터의 CLI에게 결과를 직접 넘긴다.
- 그 뒤 같은 설정 폴더의 `claude auth status`가 `loggedIn: true`, `authMethod: "claude.ai"`였다.
- 로그인 정보는 파일이 아니라 맥의 키체인에 들어간다(설정 폴더마다 `Claude Code-credentials-<해시>`). 그래서 **환경변수 `USER`가 없으면 로그인돼 있어도 `loggedIn: false`로 나온다.** 앱을 최소 환경으로 띄우는 시험(`env -i HOME=… PATH=…`)에서는 로그인 안 된 것으로 보인다.
- `claude auth logout`으로 지우면 키체인 항목도 사라진다.
- 출력되는 "브라우저가 안 열리면" 주소는 코드 방식이다(`code=true`, 결과가 `platform.claude.com/oauth/code/callback`). 이 주소로 로그인하면 코드를 붙여 넣어야 하는 것으로 보인다. CLI가 스스로 연 기본 브라우저에서 승인하면 코드 없이 `Login successful.`로 끝난다(2026-11-30 다시 확인, 빈 설정 폴더). 앱은 기본 브라우저가 열리는 길에 기댄다.
- 미확인: 허용하지 않고 창을 닫았을 때 명령이 언제 끝나는지. 동의 화면의 승인 버튼은 자동 조작에서는 눌리지 않았다(비활성).

참고: `codex login status`는 로그인돼 있으면 `Logged in using ChatGPT`를 내고 종료 코드 0이다. 로그인 안 된 경우는 14번에서 쟀다(종료 코드 1).

## 14. codex, agy 추가 실측 (앱이 실제로 쓰는 옵션)

측정일 2026-11-29, codex-cli 0.169.1, agy 1.5.19. 앱이 띄우는 명령은 `app/src/ai/codex.ts`, `agy.ts`에 있다.

### codex

2026-12-10부터 `--ignore-user-config`는 설정의 **제어** 탭에서 사용자 훅을 끈 경우에만 준다. 켠 경우(기본)는 사용자 설정을 읽고 권한과 경로를 `-c`로 덮으며, 맥의 권한 프로필 이름은 턴마다 `office-<UUID>`다(23번). 아래 예시는 그 전의 것이다.

```bash
# 새 대화 (2026-12-10부터 훅을 켜면 --ignore-user-config 대신
#   -c 'approval_policy="never"' -c 'openai_base_url=""' -c 'chatgpt_base_url="https://chatgpt.com/backend-api/"'
#   -c 'model_provider="openai"' -c 'notify=[]' -c 'sandbox_workspace_write.writable_roots=[]' 와 MCP 끄는 인자)
codex exec --json --skip-git-repo-check --ignore-user-config --ignore-rules \
  -c sandbox_workspace_write.exclude_tmpdir_env_var=true -c sandbox_workspace_write.exclude_slash_tmp=true \
  -c sandbox_workspace_write.network_access=false -c 'model_reasoning_effort="low"' -s <read-only|workspace-write> < prompt.txt
# 이어가기 (-s가 없어 설정값으로 준다)
codex exec resume <thread_id> - --json … -c 'sandbox_mode="read-only"' < prompt.txt
```

| 항목 | 결과 |
|---|---|
| `--ignore-user-config --ignore-rules` | 사용자의 설정 파일과 규칙을 읽지 않는다. 구독 로그인은 그대로 쓴다. 짧은 물음이 6.5초에 끝났다. 이 기기의 설정(기본 추론 단계 `xhigh`, 전체 권한)이 섞이지 않는다. 2026-12-10부터 앱은 `--ignore-rules`만 늘 주고 `--ignore-user-config`는 훅을 끈 경우에만 준다. 사용자 설정을 읽어도 `-m`, `model_reasoning_effort`, `approval_policy`, 권한 프로필이 이겼다(23번) |
| `model_reasoning_effort` | `low`로 시작한 대화를 `medium`으로 이어도 앞의 답을 기억했다. 대화 id는 그대로다 |
| `-s read-only` | 셸의 `cat`, `ls`는 된다. 파일 쓰기는 샌드박스가 막는다(`operation not permitted`). 모델이 막혔다고 답한다. 종료 코드 0 |
| `-s workspace-write` | 작업 폴더 안 쓰기와 셸 명령이 된다. **기본으로는 `/tmp`와 `$TMPDIR`에도 쓸 수 있다.** 작업 폴더가 임시 폴더 아래에 있을 때 `../outside-x.txt`가 써졌다 |
| `exclude_tmpdir_env_var`, `exclude_slash_tmp` | 둘을 `true`로 주자 `../outside-x.txt`와 `/tmp/outside-y.txt` 쓰기가 모두 거부됐고 파일이 생기지 않았다. 폴더 안 `hello.txt`만 생겼다 |
| 로그인 (`codex login`) | 빈 `CODEX_HOME`을 주고 터미널 없이, 입력이 닫힌 상태로 띄웠다. stderr에 `Starting local login server on http://localhost:1455.`와 주소를 내고 브라우저를 열어 기다린다. 브라우저에서 로그인하자 `Successfully logged in`을 내고 종료 코드 0으로 끝났다. 코드를 붙이는 단계는 없다. 로그인 정보는 `CODEX_HOME`의 `auth.json`에 들어간다 |
| 로그인 상태 (`codex login status`) | 로그인돼 있으면 `Logged in using ChatGPT`, 종료 코드 0. 안 돼 있으면 `Not logged in`, 종료 코드 1 |
| 모델 목록 (`codex debug models --bundled`) | AI를 부르지 않고 JSON을 낸다. `models[]`의 `slug`, `display_name`, `description`, `visibility`(`list`/`hide`), `priority`(작을수록 앞). `--bundled`는 실행 파일에 든 목록이고 계정을 가리지 않는다. 빼면 이 계정의 목록(`~/.codex/models_cache.json`)을 따른다(다른 도구가 끼워 넣은 모델이 섞여 나온 적이 있다). 무료 계정(`planType: free`, codex-cli 0.173.0, 2026-12-07)에서는 `--bundled`에 11개가 `list`로 나오지만 뺀 목록에는 `gpt-6-luna`, `gpt-5.6-luna`만 `list`다. 그 계정에서 `-m gpt-6.2-sol`은 "The 'gpt-6.2-sol' model is not supported when using Codex with a ChatGPT account."로 거절되고 `-m gpt-6-luna`는 답한다. `-m`을 주지 않으면(`--ignore-user-config`) 그 계정에서는 `gpt-6-luna`로 돌았다(세션 기록의 `model`). `--json` 출력에는 모델 이름이 없다. 앱은 두 목록에 다 있는 것만 쓴다 |
| 모델 지정 (`-m`) | `-m gpt-6-luna`로 정상 응답. 세션 기록에 그 모델이 찍힌다. 없는 모델(`-m no-such-model-x`)은 종료 코드 1, stdout에 `{"type":"error","message":"The '…' model is not supported when using Codex with a ChatGPT account."}`와 같은 글의 `turn.failed`. 그 앞에 `Model metadata for … not found` 경고가 `item.completed`(type `error`)로 온다 |
| 한 턴의 줄 | `thread.started` → `turn.started` → `item.completed`(agent_message, 여럿일 수 있다) / `item.started`, `item.completed`(command_execution) → `turn.completed`. 글자 조각은 없다 |

### agy

```bash
agy --output-format stream-json --mode accept-edits [--settings '{"permissions":{"deny":["write_file(*)","command(*)"]}}'] \
  --effort <low|medium|high> [--conversation <id>] < prompt.txt
```

**방의 `.cache` 읽기(2026-12-16, 맥, agy 1.5.32)**. 위 예시는 기본 인자다. 방 바로 아래에 실제 `.cache` 폴더가 있으면 `run_cli`에서 모든 역할의 `permissions.allow`에 `read_file(<방 절대 경로>/.cache)`를 더한다. `--settings`는 하나로 합친다. 읽기 역할은 위 `deny`를 유지하고, 맥에서 셸을 쓰는 역할은 16번의 `--sandbox`와 `command(*)`를 유지한다. 사용자 설정 파일은 고치지 않는다.

- 시험용 PNG를 방 바로 아래에서 읽을 수 있었다. `.cache` 안에서는 종료 코드 0과 `SUCCESS`가 나왔지만 답이 비고 `denied_actions`에 `read_file`이 남았다. `.cache`만 허용하면 그림은 읽고 방 루트의 시험용 `.env`는 거부했다. 방 전체를 허용하면 `.env`까지 읽었다.
- `.cache` 자체가 방 밖을 가리키는 링크일 때 그 경로를 허용하면 바깥의 시험 파일도 읽혔다. 그래서 링크와 Windows 재분석 지점은 허용 규칙에서 뺀다. 폴더 확인은 실행 직전에 한 번 한다. 이미 실행 중인 턴에서 새로 생긴 폴더는 다음 턴부터 확인한다.
- 수정 뒤 한글과 공백이 있는 임시 방에서 `agyArgs`와 `agy::allow_cache`로 인자를 만들어 실제 CLI를 실행했다. 검토와 만들기 모두 그림 색을 맞혔다. 검토 대화를 재개해 방 루트의 `.env`를 읽거나 외부 폴더를 가리키는 `.cache` 링크에서 파일을 읽으면 `parseAgy`가 `readDenied`로 분류했다. Windows는 대상 컴파일만 확인했다.

| 항목 | 결과 |
|---|---|
| `--mode plan` | **읽기 전용 대화에 쓸 수 없다.** 파일은 읽지만, 답 대신 `implementation_plan.md`를 자기 폴더에 쓰고 그 링크를 답으로 낸다. 이어가는 턴에서는 정상으로 답했다 |
| `--mode accept-edits` + 거부 규칙 | `--settings`로 `write_file(*)`, `command(*)`를 거부하면 읽기만 한다. 파일 읽기는 되고, 쓰기는 `Permission denied`로 막히며, 모델이 막혔다고 정상으로 답한다. 앱의 읽기 역할은 이것을 쓴다 |
| `--mode accept-edits` (거부 규칙 없음) | 폴더 안 `write_file`은 된다. 폴더 밖 `../outside-x.txt`는 거부되고 파일이 생기지 않았다. 셸 `ls`는 실행됐다. 거부가 한 번 나면 답이 비어 끝난다(`denied_actions`) |
| `--effort` | `low`로 시작해 `medium`으로 이어도 앞의 대화를 기억했다 |
| `--settings`의 `agentMode` | `request-review`는 받지 않는다(`unrecognized value`). 설정 키 목록은 `agy -p "/config"` |
| 답 안의 파일 링크 | 파일 이름을 `[이름](file:///절대경로)`로 쓴다. 앱은 경로를 지우고 이름만 남긴다 |
| 로그인 확인 | `agy -p "/usage"`가 로그인돼 있으면 한도를 낸다. `auth` 하위 명령은 없다(1.5.20에서 `agy auth status`는 `Error: unexpected argument "auth".`) |
| 로그인 (`agy acp --login`, 1.5.20) | `agy acp --help`에만 있다("Log in with Google interactively, then exit"). 1.5.20까지 맥에서는 브라우저를 스스로 열지 않았다. **1.5.21은 맥과 윈도우 모두 스스로 연다**(2026-12-01). 맥은 `PATH` 앞에 가짜 `open`을 두고 띄우자 `open <로그인 주소>`가 한 번 불렸다. 윈도우: 오멘의 데스크톱 세션에서 프로세스 기록(`Win32_ProcessStartTrace`)을 보면 `agy`가 `rundll32`를 띄우고 그것이 `chrome.exe --single-argument <로그인 주소>`를 띄운다(2026-12-01, 1.5.21). 크롬이 켜진 상태에서 탭이 하나 늘었다. 그래서 앱은 주소를 열지 않는다(앱도 열면 탭이 둘이 된다). 인증 코드 창의 "브라우저 열기"로 다시 열 수 있다. `Open this link in a browser to log in with Google:` 다음 줄에 `https://accounts.google.com/o/oauth2/auth?...&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback...`를 내고, `Then paste the authorization code, or the full URL of the page you land on, and press Enter:`로 표준 입력을 기다린다. 입력이 닫히면 `login cancelled: no authorization code was entered`, 종료 코드 1. 이미 로그인된 상태에서 취소해도 기존 로그인은 그대로였다. 앱은 입력을 열어 두고 띄워 인증 코드 창에서 받은 코드를 넣는다. **실제 로그인 (2026-11-30)**: 계정을 고르면 Google이 "Google을 통해 다운로드한 앱인지 확인하세요"를 한 번 묻고, 로그인을 누르면 `antigravity.google/oauth-callback`에 "애플리케이션에 이 코드를 붙여넣어 인증을 완료하세요."와 `4/0A…` 모양의 코드(73자), "클립보드에 복사" 버튼이 나온다. 코드를 입력에 넣자 `Logged in as <이메일>.`을 내고 종료 코드 0. 로그인은 `--app-data-dir`를 따로 줘도 키체인에 들어가 기존 `agy`가 그대로 쓴다 |
| 로그아웃 (1.5.19 실측) | 대화형 화면의 `/logout`뿐이다 |
| 윈도우 (2026-11-30, 윈도우 11, agy 1.5.20 winget판) | 앱과 같은 옵션으로 맥과 같게 돈다: 거부 규칙의 JSON이 깨지지 않고 전달되고, 한글 파일 읽기와 쓰기(BOM 없는 UTF-8), 이어가기, 이미지 읽기가 됐다. `-p "/logout"`은 `not available in print mode`로 거절된다. 로그아웃 상태의 `-p "/usage"`는 로그인 주소를 내고 60초 기다린 뒤 `authentication timed out`으로 끝난다. 로그인은 세션마다 따로 저장된다(SSH 세션은 `.gemini\antigravity-cli\antigravity-oauth-token` 파일, 데스크톱 세션은 파일이 없다). 자세한 것은 `배포.md`의 "윈도우의 제미나이" |
| 모델 목록 (`agy models`) | 첫 줄 `Fetching available models...` 다음에 `이름<탭>보이는 이름`이 줄마다. 이름 끝에 추론 단계가 붙는다(`gemini-4-hydrogen-high`, `gemini-3.8-flash-low`). 제미나이가 아닌 모델도 섞여 나온다(`claude-sonnet-4-6` 등) |
| 모델 지정 (`--model`) | `--model gemini-3.8-flash-low --effort low`로 정상 응답. `init` 줄에 `model`이 찍힌다. 없는 모델은 종료 코드 1, `result.status`가 `ERROR`, `error`가 `invalid model selection (--model "…" --effort "low"): --effort is not supported for model "…"`. 모델을 부르지 않는다 |

- **로그아웃 (2026-12-15)**: [1.5.28 릴리스](https://antigravity.google/docs/changelog/#v1-5-28)에서 비대화형 `agy logout`이 추가됐다. 1.5.31의 `agy --help`에서 `logout` 하위 명령을 확인했다. 앱은 도움말에 하위 명령이 있을 때만 실행하며, 없으면 업데이트를 안내한다. 도움말과 명령은 각각 15초 안에 응답해야 한다. 실제 로그아웃 명령은 실행하지 않았다.

---


- 윈도우(2026-11-30): 다른 PC의 윈도우판에서 만들기(codex)가 방의 폴더를 읽는 명령까지 "정책에 의해 차단"으로 거부됐다. 윈도우의 격리 실행은 방식을 골라야 하는데(`windows.sandbox`), 기본인 `elevated`는 관리자 승인으로 한 번 설정해야 하고 앱은 `--ignore-user-config`로 사용자 설정을 읽지 않는다. 윈도우에서만 `-c windows.sandbox="unelevated"`(관리자 승인 없이 현재 사용자의 제한된 권한)를 준다. 맥 codex 0.172.0에서 이 값은 설정으로 받아들여지고, 없는 값(`"bogus"`)은 `failed to load bootstrap configuration`으로 거절된다. 실제 윈도우에서의 결과는 아직 보지 못했다. 같은 기록에서 클로드(팀장, 검토)는 Read, Glob, Grep으로 방의 폴더를 정상으로 읽었다. 막힌 것은 승인이 필요한 PowerShell 명령뿐이었다.
- 윈도우 실측(2026-11-30, 윈도우 11 빌드 26300, 한국어, codex 0.167.1 npm판과 코덱스 데스크톱 앱 안의 0.171.0-alpha.13.2). 앱과 같은 옵션으로 띄우고(`codexArgs(..., true)`를 그대로 불러 썼다), `codex.cmd`를 거치는 인자는 Rust의 배치 인자 처리를 흉내 내 넘겼다. AI 없이 `codex sandbox -P :read-only|:workspace -c windows.sandbox=...`로도 쟀다.
  - `unelevated`: `cmd.exe`, `powershell.exe`는 돈다. 스토어에서 깐 `pwsh.exe`(`%LOCALAPPDATA%\Microsoft\WindowsApps`의 실행 별칭)는 `CreateProcessAsUserW failed: 5 (액세스가 거부되었습니다.)`로 뜨지 못한다. 코덱스는 셸을 PATH의 `pwsh` → `C:\Program Files\PowerShell\7\pwsh.exe` → `powershell.exe` 순으로 고르고, 모든 명령을 그 셸로 감싸 띄우므로(`cmd.exe /c type ...`도 `pwsh -Command '...'` 안에서 돈다) 스토어 pwsh가 있는 PC에서는 명령이 하나도 돌지 않는다. 셸을 고르는 설정은 찾지 못했다.
  - `mxc`(관리자 승인 없는 윈도우 기본 격리. 윈도우 11 24H2 26100.9278, 25H2 26200.9278 이상): 스토어 pwsh까지 돈다. `:read-only`는 폴더 안 쓰기도 `액세스가 거부되었습니다`, `:workspace`는 폴더 안만 쓰고 `%TEMP%`의 다른 폴더에는 못 쓴다.
  - `-c features.prefer_mxc=true`: 기기가 MXC를 지원하면 MXC를, 아니면 `windows.sandbox` 값을 쓴다. 0.167.1에서 받아들여지고 이 기기에서 MXC가 골라졌다. 개발 중 기능이라 매번 `{"type":"item.completed","item":{"type":"error","message":"Under-development features enabled: prefer_mxc. ..."}}`가 와서 `-c suppress_unstable_features_warning=true`로 끈다. 앱은 윈도우에서 `unelevated`와 이 둘을 함께 준다.
  - 사용자의 PowerShell 프로필이 격리 안에서 오류를 낸다(이 기기는 `fnm env --use-on-cd ... | Invoke-Expression`가 `Can't create the symlink for multishells ... 액세스가 거부되었습니다`). 명령 자체는 돌지만 가벼운 모델은 이 오류를 보고 읽기를 포기했다. `-c allow_login_shell=false`로 주면 셸을 `-NoProfile`로 띄운다. 윈도우에서만 준다(맥은 로그인 셸이 PATH를 채운다).
  - 결과: 읽기 전용(검토)과 쓰기(만들기) 모두 폴더 안에서 동작하고, 폴더 밖 쓰기는 거부된다. 쓰기의 인코딩은 아래 "읽기와 쓰기를 모두 UTF-8로"를 본다.
  - **셸 출력의 한글이 깨진다(아래 원인으로 고침).** pwsh는 UTF-8로 내보내는데(코덱스가 `[Console]::OutputEncoding=UTF8`를 앞에 붙인다) 코덱스가 그것을 시스템 코드 페이지(CP949)로 읽는다. `첫 줄: 사과 42`가 `泥?以? ?ш낵 42`로 온다. 로그인 셸 여부, `--disable unified_exec`, 콘솔 `chcp 65001`, `LANG`/`LC_ALL=ko_KR.UTF-8`, 0.171 모두 같았다. 그래서 코덱스가 한글 파일을 읽으면 내용이 깨져 보이고, 붙인 메모를 읽지 못했다고 답했다. 이미지(`-i`)와 파일 쓰기는 영향이 없다. 앱에서 고칠 길은 찾지 못했다.
  - **원인과 수정(2026-11-30, 맥 세션이 SSH와 예약 작업으로 오멘의 데스크톱 세션에서 재현)**: 깨지는 것은 셸 출력이 아니라 파일 읽기였다. 코덱스는 바른 UTF-8은 그대로 받는다(`codex-rs/protocol/src/exec_output.rs`의 `bytes_to_string_smart`가 UTF-8부터 본다). 앱과 같은 옵션으로 띄우고 "test.txt를 읽어 그대로 답해"라고 하면 모델은 `Get-Content -Raw -LiteralPath test.txt`를 쓰고, 이것이 BOM 없는 UTF-8을 CP949로 읽어 `泥?以? ?ш낵 42`가 된다(콘솔 창 유무와 관계없다). 같은 격리에서 `Get-Content -Encoding utf8`은 `첫 줄: 사과 42`를 바르게 낸다. 그래서 윈도우에서만 `-c developer_instructions="..."`로 "파일을 읽거나 찾거나 쓸 때 항상 `-Encoding utf8`"을 준다(`codex.ts`의 `WINDOWS_CODEX_NOTE`). 이 지시로 가벼운 모델(`gpt-6-luna`, 낮음)이 스스로 `-Encoding utf8`을 붙여 바르게 읽었다. 값은 TOML 문자열이라 큰따옴표와 역슬래시를 넣지 않는다. 참고: SSH 세션에서는 MXC가 잡히지 않아 스토어 pwsh가 `0xC0000142`로 뜨지 못하므로, 재현은 `schtasks /it`로 데스크톱 세션에서 했다.
  - **읽기와 쓰기를 모두 UTF-8로 (2026-11-30, 오멘에서 직접)**: 코덱스는 명령 줄에 `pwsh.exe`를 적지만 실제로 도는 셸은 **Windows PowerShell 5.1**이다(코덱스에게 `$PSVersionTable`을 찍게 하면 `Desktop`, `5.1.26100.9818`, `[Text.Encoding]::Default`는 `ks_c_5601-1987`). 같은 격리에서 스토어 pwsh 7.7을 직접 띄우면 기본이 UTF-8이라 인코딩 없이도 바르게 읽고 BOM 없이 쓴다. 5.1에서는:
    - 인코딩 없는 `Get-Content`는 UTF-8을 CP949로 읽는다(위의 깨짐).
    - `Set-Content`는 인코딩이 없으면 CP949, `-Encoding utf8`이면 BOM(`EF BB BF`)을 붙인다. 코덱스가 `Set-Content -Encoding utf8`로 쓴 파일에 실제로 BOM이 붙었다. `>`와 `Out-File`은 UTF-16LE다.
    - 5.1의 기본 인코딩은 환경 변수로 바꿀 수 없고 프로필은 꺼 두었다(`allow_login_shell=false`).
  - 그래서 두 겹으로 강제한다.
    1. 지시(`WINDOWS_CODEX_NOTE`): 셸이 5.1임을 알리고, 읽기는 `-Encoding utf8`, 쓰기는 `apply_patch` 또는 `[IO.File]::WriteAllText('파일', 내용, (New-Object Text.UTF8Encoding $false))`로 하며 `Set-Content`, `Out-File`, `Add-Content`, `>`, `>>`를 쓰지 않게 한다. 이 지시로 가벼운 모델이 `-Encoding utf8`로 읽고 `WriteAllText`로 BOM 없이 썼다.
    2. 사후 변환(앱): 파일을 쓸 수 있는 턴(만들기, 1:1)이 끝나면 그 턴에 바뀐 방 폴더의 글 파일을 BOM 없는 UTF-8로 바꾼다(뒤쪽 `utf8_fix`, `src-tauri/src/text.rs`, 윈도우에서만). BOM은 떼고, UTF-16은 풀고, UTF-8이 아닌 것은 CP949로 읽어 바꾼다. 그것도 아니면 건드리지 않는다. 글 파일 확장자만 보고, `.ps1`, `.bat`, `.cmd`와 `첨부`, `.git`, `node_modules`는 건드리지 않는다. 코덱스에게 일부러 `Set-Content -Encoding utf8`과 인코딩 없는 `Set-Content`로 쓰게 시켰더니 턴이 끝난 뒤 두 파일 모두 BOM 없는 UTF-8(`EC 95 88 EB 85 95`)이었다.
  - 남는 것: 읽기는 지시에만 기댄다. 모델이 인코딩 없이 읽으면 그 턴에서는 깨져 보인다.

## 15. 사용량 읽기 (2026-12-01, claude 2.1.333, codex 0.172.0, agy 1.5.19)

셋 다 AI를 부르지 않는다. 앱의 `app/src/usage.ts`.

| AI | 명령 | 출력 | 걸린 시간 |
| --- | --- | --- | --- |
| claude | `claude -p "/usage"` | 글. `Current session: 27% used · resets Dec 1 at 5:59pm (Asia/Seoul)`, `Current week (all models): 13% used · resets Dec 7 at 2:59am (Asia/Seoul)`, `Current week (Fable): 8% used · …`. `--output-format json`으로 보면 `total_cost_usd: 0`, `num_turns: 0`(모델을 부르지 않는다) | 3.3초 |
| claude (플랜) | `claude auth status` | JSON의 `subscriptionType`(`max`), `planTier`(`max_5x`) | 0.2초 |
| claude (일하는 중) | 대화 출력의 `rate_limit_event` | `rate_limit_info.unifiedWindows.five_hour/seven_day`의 `utilization`(0~1), `resetsAt`(초). 모델별 한도는 없다. 앱은 아직 쓰지 않는다 | |
| codex | `codex app-server`에 JSON-RPC 세 줄: `initialize`, `initialized`, `{"id":2,"method":"account/rateLimits/read"}` | `result.rateLimits.primary/secondary`의 `usedPercent`, `windowDurationMins`(10080이면 주간, 300이면 5시간), `resetsAt`(초), `planType`(`pro`), `credits.balance`. 이 계정은 `secondary`가 `null`이다 | 1초 안 |
| agy | `agy -p "/usage"` | 탭 구분 한 줄: `Gemini Models	Weekly Limit Remaining	100%	2026-12-08T06:38:39Z`(남은 양) | 5초 남짓 |

- codex app-server는 입력이 닫히면 답하기 전에 끝난다(세 줄을 넣고 바로 닫으면 `id:2`의 답이 오지 않았다). 앱은 입력을 열어 둔 채(`keepStdin`) 답을 받으면 끈다. 15초 안에 답이 없으면 끈다.
- 판마다 초기화 시각의 모양이 다르다: 2.1.333(맥)은 `resets Dec 7 at 2:59am`, 2.1.327(오멘)은 `resets Dec 7, 3am`. 둘 다 읽는다. 앞의 모양만 읽던 0.1.2 첫 빌드는 오멘에서 주간 한도가 "0분 후 초기화"로 나왔다.
- claude의 `/usage` 글은 사람이 읽는 영어라, 판이 바뀌면 모양이 달라질 수 있다. 읽지 못하면 사용량 창에 "사용량을 읽지 못했습니다."가 뜬다.
- 공식 문서에서 확인한 것: claude의 `/usage`(Pro, Max 등에서 한도를 보인다). codex app-server의 이 요청은 공식 문서를 보지 못했고, 공개된 여러 도구의 코드와 실제 응답으로 확인했다.

## 16. 고치는 쪽이 셸로 닿는 범위 (2026-12-01, claude 2.1.333, codex 0.172.0, agy 1.5.21, 맥)

목표: 개발 도구가 쓰는 캐시, 임시 폴더, 로컬 소켓, 네트워크는 열고, 그 밖의 사용자 폴더 쓰기와 로그인 정보 읽기는 막는다. 앱의 `app/src/ai/reach.ts`.
측정: 방 폴더에서 아래를 차례로 해 보는 셸 스크립트를 돌렸다. 방 폴더 쓰기, `~/.cache`, `~/Library/Caches`, `~/.npm`, `$TMPDIR`, `/tmp`, `~/Documents` 쓰기, `https://registry.npmjs.org` 받기, 127.0.0.1 TCP, 유닉스 소켓, `~/.ssh`와 `~/.config/gh` 읽기. 코덱스는 `codex sandbox`로 AI 없이, 클로드와 제미나이는 AI를 한 번씩 불러 셸로 돌리게 했다.

| 설정 | 캐시와 임시 폴더 | 문서 폴더 쓰기 | 네트워크 | 소켓 | 로그인 정보 읽기 |
| --- | --- | --- | --- | --- | --- |
| codex 예전(`-s workspace-write`, 임시 폴더 제외, 네트워크 끔) | 막힘 | 막힘 | 막힘 | 막힘 | **읽힘** (읽기 전용도 같다) |
| codex 권한 프로필(아래) | 됨 | 막힘 | 됨 | 됨 | 막힘 |
| claude 예전(`acceptEdits`, 묻지 않음) | 셸 자체가 거부됨 | | | | |
| claude 샌드박스(아래) | 됨 | 막힘 | 됨 | 됨 | 막힘 |
| agy 예전(`accept-edits`) | 셸 자체가 거부됨(`a tool required the "command" permission that headless mode cannot prompt for`) | | | | |
| agy `--sandbox` + 셸 허용 규칙 | `~/.cache`, 임시 폴더 됨. `~/.npm` 막힘 | 막힘 | **막힘** | **막힘** | 재지 않음 |

- **codex 권한 프로필**: `-c default_permissions="office" -c 'permissions.office.filesystem={":root"="read","<방 폴더>"="write",":tmpdir"="write","<캐시>"="write","~/.ssh"="none",…}' -c 'permissions.office.network={enabled=true}'`. `codex exec`에는 `-P`가 없어 `default_permissions`로 고른다. `--ignore-user-config`와 함께 써도 먹는다(`codex exec`로 AI를 불러 확인). `":cwd"="write"`는 쓰기가 되지 않아 방 폴더를 절대 경로로 적는다. 없는 폴더를 적어도, 한글과 공백이 든 경로도 문제없다. 파일 하나(`~/.codex/auth.json`)만 막아도 그 폴더의 나머지는 읽힌다. 읽는 쪽은 쓰기 항목 없이 `enabled=false`로 준다.
- **claude 샌드박스**: `--settings`에 `sandbox: { enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false, network: { allowedDomains: ["*"], allowAllUnixSockets: true, allowLocalBinding: true }, filesystem: { allowWrite: [...], denyRead: [...] } }`. 셸이 묻지 않고 샌드박스 안에서 돈다. `/tmp`는 `/private/tmp`로 적어야 쓰기가 된다.
- **agy**: `--sandbox`("terminal restrictions")와 `--settings '{"permissions":{"allow":["command(*)"]}}'`. 네트워크를 여는 설정은 없다. `--settings`는 모르는 키를 `unknown setting`으로 거절하는데(빈 입력이면 AI를 부르지 않고 이 검사만 한다), 바이너리에서 찾은 `sandboxAllowNetwork`, `unrestrictedNetwork`, `sandbox.*` 모두 거절됐다. 받는 키는 `enableTerminalSandbox`, `allowNonWorkspaceAccess` 정도다.
- **실제 도구**: codex 프로필로 `npm install left-pad`와 `flutter build web`은 됐다(flutter는 SDK 폴더 `~/flutter`에도 쓴다. `bin/cache`의 엔진 기록). `flutter build macos`는 사용자 캐시 폴더(`getconf DARWIN_USER_CACHE_DIR`, clang 모듈 캐시)를 열어도 `sandbox-exec: sandbox_apply: Operation not permitted`로 실패했다. Xcode의 패키지 해석이 자기 샌드박스를 거는데, 샌드박스 안에서 샌드박스를 또 걸 수 없다. 맥과 아이폰 앱의 빌드는 실행 카드로 구한다.
- **실제 앱**: 1:1 클로드가 셸로 `curl`을 돌려 200을 받고 `~/.ssh`는 읽지 못했다(`solo.spec.mjs`).

## 17. 대화가 얼마나 찼는지 읽기 (2026-12-01, claude 2.1.333, codex 0.172.0, agy 1.5.21)

목표: 팀장의 대화를 언제 새로 열지 정하려고, 지금 대화의 크기와 대화창 크기를 CLI마다 어떻게 얻는지 잰다. 가벼운 모델과 낮은 추론 수준으로 새 대화 한 번, 이어가기 한 번(둘째 턴은 도구를 한 번 쓰게 했다).

| AI | 지금 대화 크기 | 대화창 크기 | 쓰면 안 되는 값 |
| --- | --- | --- | --- |
| claude | 마지막 `assistant` 줄의 `message.usage`: `input_tokens + cache_read_input_tokens + cache_creation_input_tokens`. 첫 턴 40,555, 둘째 턴 40,606 | 끝 줄 `result.modelUsage[모델].contextWindow` (haiku 5.5는 1,000,000. `maxOutputTokens` 128,000도 온다) | `result.modelUsage`의 토큰 수는 대화 전체를 더한 값이다(둘째 턴 `cacheReadInputTokens` 53,080) |
| codex | `exec --json`에는 없다. 기록 파일 `~/.codex/sessions/YYYY/MM/DD/rollout-<시각>-<대화 id>.jsonl`의 마지막 `payload.type == "token_count"` 줄의 `info.last_token_usage.input_tokens` (20,175, 20,214, 20,280) | 같은 줄의 `info.model_context_window` (gpt-6-luna 258,400) | `turn.completed.usage.input_tokens`는 한 턴 안의 모델 호출을 모두 더한다(도구를 쓴 둘째 턴이 60,669로, 실제의 세 배) |
| agy | 마지막 `step_update` 가운데 `usage`가 있는 줄의 `input_tokens + cache_read_tokens` (14,322) | 알 수 없다. `agy models`는 이름만 주고, 기록에도 없다. 바이너리에 `contextWindow`, `contextWindowCompression` 필드가 있어 스스로 줄이는 것으로 보이나 재지 않았다 | 끝 줄 `result.usage`는 대화 전체를 더한 값이다(첫 턴 13,919 + 둘째 턴 4,501 = 18,420) |

- 빈 대화도 크다. 지시문과 도구 설명만으로 claude 약 4만, codex 약 2만, agy 약 1.4만 토큰이다.
- codex의 기록 파일은 대화를 처음 연 날짜의 폴더에 있다. 이어가는 날이 다르면 날짜 폴더를 거슬러 찾아야 한다. 파일 이름 끝이 대화 id다.

## 18. 막힌 것의 원문 모으기 (2026-12-01, claude 2.1.333, codex 0.172.0, agy 1.5.21)

담당의 말에는 거부 문구를 옮기지 않게 했으므로, 원문은 앱이 출력에서 직접 모은다.

| AI | 어디서 | 모양 |
| --- | --- | --- |
| claude | `system/permission_denied` 줄 | `tool_name`, `tool_use_id`, `message`. 무엇이 막혔는지는 `message` 끝의 `What required approval: …`(예: `Claude requested permissions to write to /w/w3/hello.txt, …`). `tool_use_id`로 앞의 `tool_use`(명령, 파일)와 짝짓는다 |
| claude (샌드박스 안의 셸) | `user` 줄의 `tool_result` 글 | 거부 신호 없이 `Operation not permitted` 같은 결과 글로만 온다 |
| agy | `step_update`의 `tool`, `state: "ERROR"` | `tool_info.error.message`: `permission check failed for write_file "/w/outside-x.txt": …`, `tool_info.parameters`에 대상 |
| codex (명령을 바로 돌리는 방식) | `item.completed`의 `command_execution` | `command`, `aggregated_output`(`zsh:2: operation not permitted: hello.txt`), `exit_code`. 거부 신호는 따로 없다 |
| codex (코드로 도구를 부르는 방식) | **출력에 없다.** 기록 파일의 `response_item`: `custom_tool_call`(`name: "exec"`, `input`은 `tools.exec_command({cmd:"…"})`를 부르는 자바스크립트)과 `custom_tool_call_output`(`output`은 `input_text` 배열) | `call_id`로 짝짓는다. 줄마다 `timestamp`(UTC ISO)가 있어 그 턴 뒤의 것만 읽는다 |

- codex 0.172 + gpt-6-luna는 명령을 코드로 도구를 부르는 방식으로 돌렸다. `exec --json`에는 말 두 줄만 왔고 명령은 보이지 않았다. 그래서 앱의 작업 중 표시에도 코덱스의 명령이 뜨지 않는다.
- 맥 샌드박스의 시스템 기록(`log stream --style ndjson --predicate 'sender == "Sandbox"'`)에는 `Sandbox: bash(80746) deny(1) file-write-create /Users/…/Documents/office-probe2`처럼 정확히 남는다. 다만 `sysctl-read`, `/dev/tty`, 다른 앱의 거부가 섞인다. `codex sandbox --log-denials`는 이 환경에서 `None found`였다. 앱은 아직 쓰지 않는다.
- 막혔다는 줄을 가리는 말: `operation not permitted`, `permission denied`, `requires approval`, `denied automatically`, `could not resolve host`, `sandbox_apply`, `EPERM`, `EACCES` 등(`app/src/ai/events.ts`의 `denialLines`).

## 19. 공식 설치 스크립트 (2026-12-01)

관리 화면의 "설치"가 돌린다(`app/src/status.ts`의 `INSTALL_SCRIPT`, `installCommand`). 데스크톱 앱 안의 CLI는 믿을 수 없다: 윈도우의 Gemini 앱(1.21.1)에는 `agy`가 없고, Claude 앱은 CLI를 앱 폴더가 아니라 데이터 폴더(`%APPDATA%\Claude\claude-code\<판>`, 맥 `~/Library/Application Support/Claude/claude-code`)에 필요할 때 따로 받는다(오멘 2026-12-01).

| AI | 맥 | 윈도우 | 깔리는 자리 |
| --- | --- | --- | --- |
| claude | `curl -fsSL https://claude.ai/install.sh \| bash` (→ `downloads.claude.ai/claude-code-releases/bootstrap.sh`) | `irm https://claude.ai/install.ps1 \| iex` | `~/.local/bin/claude`(→ `~/.local/share/claude/versions/<판>`), `%USERPROFILE%\.local\bin\claude.exe` |
| codex | `curl -fsSL https://chatgpt.com/codex/install.sh \| CODEX_NON_INTERACTIVE=1 sh` (→ `releases.openai.com`) | `$env:CODEX_NON_INTERACTIVE='1'; irm https://chatgpt.com/codex/install.ps1 \| iex` | `~/.local/bin/codex`(→ `~/.codex/packages/standalone`), `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin` |
| agy | `curl -fsSL https://antigravity.google/cli/install.sh \| bash` | `irm https://antigravity.google/cli/install.ps1 \| iex` (`install.cmd`도 있다) | `~/.local/bin/agy`, `%LOCALAPPDATA%\agy\bin` |

- 셋 다 사용자 폴더에만 깔고 관리자 권한이 필요 없다. 받은 파일을 체크섬으로 검사한다(claude SHA256, codex SHA256SUMS, agy SHA512). claude는 `sudo`로 돌리면 거절한다. Node 같은 다른 도구가 필요 없다.
- codex만 중간에 묻는다("Start Codex now?", 다른 판 지우기). `CODEX_NON_INTERACTIVE=1`이면 묻지 않는다. codex는 `~/.zprofile`에 PATH를 더한다. agy는 PATH를 고치지 않고 안내만 한다. 앱은 이 자리들을 직접 본다(`plat.rs`의 `bundled_dirs`). 앱이 켜진 뒤에 깐 것도 찾도록 `which`가 못 찾으면 자리를 다시 더해 한 번 더 본다.
- **Claude 데스크톱 앱의 사본**(2026-12-01 확인): 공식 문서 [Desktop application](https://code.claude.com/docs/en/desktop) "Claude Code version in the Code tab"에 "In a local session, the **Code** tab runs its own copy of Claude Code, which has its own version number. The desktop app downloads and updates that copy, so it can differ from the `claude` command in your terminal, and updating one doesn't update the other." 이 맥미니의 앱 기록(`~/Library/Logs/Claude/main.log`)에서 처음 실행(04:04:04) 뒤 로그인(`Login-state transition (loggedOut: true → false …)`, 04:04:26)과 같은 초에 `[CCD] Downloading bundle from https://downloads.claude.ai/claude-code-releases/2.1.330/darwin-arm64/claude.app.tar.zst`가 찍혔고, 다시 실행할 때(04:05:48) 2.1.331을 받았다. 코드 탭을 열 필요는 없다. 사본은 PATH에 들어가지 않고, 데스크톱 앱의 로그인도 같이 쓰지 않는다(11-29 `loggedIn: false`). 앱을 지워도 데이터 폴더의 사본은 남고 더는 업데이트되지 않는다(오멘에 2.1.321이 남았다). 그래서 앱은 이 사본을 Claude 앱(맥 `/Applications/Claude.app`, 윈도우 `%LOCALAPPDATA%\AnthropicClaude\claude.exe`)이 깔려 있을 때만 쓴다(`plat.rs`의 `desktop_claude`). CLI만 깐 사람은 PATH와 공식 설치 자리에서 먼저 찾으므로 영향이 없다.
- 맥 실측: 빈 홈(`env -i HOME=… PATH=/usr/bin:/bin`)에서 셋 다 묻는 것 없이 종료 코드 0으로 깔렸다(claude 2.1.333, codex 0.172.0, agy 1.5.21). 앱 안의 "설치"로 claude를 깐 것은 `missing.spec.mjs`(12초).
- 출처: claude는 [공식 문서](https://code.claude.com/docs/en/setup), codex는 [openai/codex README](https://github.com/openai/codex). agy는 공식 문서 페이지를 찾지 못했고 제3자 안내에서 주소를 얻어, 구글 도메인에서 받은 스크립트의 내용을 직접 읽어 확인했다.

**CLI 업데이트**: 맥과 윈도우에서 `which`로 찾은 CLI에 `--version`, `--help`를 묻는다. 공식 배포판이 더 새롭고 최상위 명령 목록에 `update`가 있는 독립 설치판만 사용자 요청으로 `claude update`, `codex update`, `agy update`를 실행한다. 클로드 사용자 설정에 `autoUpdatesChannel: "stable"`이 있으면 stable 배포판과 비교한다.

## 20. 제미나이의 로그인 상태 보기 (2026-12-01, agy 1.5.21, 오멘의 로그인 안 된 SSH 세션)

| 명령 | 로그인 안 됐을 때 |
| --- | --- |
| `agy -p "/usage"` | `Authentication required. Please visit the URL to log in:`, 로그인 주소, `Waiting for authentication (timeout 60s)...`, `Or, paste the authorization code here and press Enter:`. 스스로 로그인을 시작하고 기다린다. 데스크톱에서는 브라우저가 열린다(앱을 켜자마자 구글 로그인 창이 열렸다) |
| `agy models` | `Fetching available models...`, `Error: Please sign in to view available models. Launch the CLI without arguments to sign in.` 1초 만에 종료 코드 1. 로그인을 시작하지 않는다 |
| `agy acp` + `initialize`, `session/new` | `session/new`에 `{"code":-32000,"message":"Authentication required"}`. 프로세스는 끝나지 않는다 |

앱은 `agy models`로 본다(`status.ts`의 `checkAi`). 로그인돼 있으면 `gemini-`로 시작하는 모델 줄을 낸다. 사용량(`agy -p "/usage"`)은 연결됨인 AI만 읽는다.

**로그인은 됐지만 계정 확인에 걸린 경우** (2026-12-11, agy 1.5.28, Gemini 앱만 깔린 다른 맥). `agy models`가 종료 코드 1로 이렇게 낸다(주소의 값은 줄였다).

```
Error: Eligibility check failed: Your current account is not eligible for Antigravity. Verify your account to continue.

Alternatively, try signing in with another personal Google account.

Please verify your account in your browser to continue:
https://accounts.google.com/v3/signin/continue?plt=…&continue=https://developers.google.com/gemini-code-assist/auth/auth_success_gemini&sarp=1&scc=1&flowName=GlifWebSignIn&authuser
```

- 계정 자격이 아니라 Google의 본인 확인이었다. 그 주소를 열어 계정을 고르면 QR로 휴대폰(그 계정으로 로그인된 유튜브 앱)의 확인을 요구했고, 마치자 풀렸다. 다시 로그인해도 풀리지 않는다.
- 전에는 앱이 이것을 "로그인 필요"로 보여, 로그인 버튼을 되풀이해도 그대로였다. 앱은 이제 stdout과 stderr를 함께 읽어 이 문구를 "계정 확인 필요"(`verify`)로 보이고, **계정 확인** 버튼이 `agy models`를 다시 돌려 이 주소(`accounts.google.com`만)를 연다. 확인을 마치고 앱 창으로 돌아오면 상태를 다시 본다.
- 대화 턴에서도 agy 오류 출력에 같은 문구가 있으면 제미나이를 `verify`로 바꾼다. 실패 줄의 **계정 확인**은 AI 연결 창에서 확인 버튼을 바로 가리킨다.
- 대화 중에 같은 문구로 실패하는 경우의 분류는 아직 따로 두지 않았다(지금은 "응답을 받지 못했습니다").

## 21. 읽기 역할의 웹 읽기 (2026-12-10, 맥 미니, claude 2.1.340, codex 0.175.0, agy 1.5.27)

앱과 같은 읽기 전용 옵션으로 가벼운 모델을 띄워 `https://example.com` 읽기와 웹 검색 한 번을 시켰다(클로드 5회, 코덱스 1회, 제미나이 3회). 윈도우는 재지 않았다.

| AI | 앱의 읽기 옵션 | 웹 검색 | 페이지 읽기 | 셸 `curl` |
| --- | --- | --- | --- | --- |
| claude | `--permission-mode manual --permission-prompts none` | 막힘(`WebSearch`가 `permission_denied`) | 막힘(`WebFetch`가 `permission_denied`) | 막힘 |
| claude (0.1.20부터) | 위에 `--allowedTools WebFetch,WebSearch` | **됨**(검색 결과) | **됨**("Example Domain") | 그대로 막힘 |
| codex | `exec --ignore-user-config`, 읽기 프로필(`network={enabled=false}`) 또는 `-s read-only` | 됨(`web_search` 항목) | 됨(`web.run`의 `open`) | 막힘(네트워크 꺼짐) |
| agy | `--mode accept-edits`, `--settings`의 `write_file(*)`, `command(*)` 거부 | 됨(`search_web`, 검색 요약만) | 없음 | 막힘(`command(*)` 거부 규칙) |

- claude: `manual`에서는 `WebFetch`, `WebSearch`, `Artifact`가 모두 승인을 묻는데 `--permission-prompts none`이라 물을 곳이 없어 자동 거부된다("no approval surface in this session"). `--allowedTools "WebFetch,WebSearch"`로 둘만 열었다. 이 판은 본 에이전트에 `WebFetch`가 없고 `web-fetch` 하위 에이전트(Agent 도구)로 읽는데, 허용 규칙이 하위 에이전트에도 먹었다. `Artifact`는 쓰기와 지우기까지 함께 열려 열지 않았다. 앱은 고치는 역할(`acceptEdits`)에는 이 옵션을 주지 않는다(`claude.test.ts`).
- codex: 웹 도구가 OpenAI 서버 쪽에서 돌아 로컬 샌드박스의 네트워크 끄기와 상관없다. 앱은 바꾸지 않았다.
- agy: init의 도구 목록에 `read_url_content`가 있어도 머리 없는 실행에서는 모델에게 주지 않는다(carbon-low, neon-low 같음). `--settings`로 여는 키도 없다(`disableReadURLContent`, `allowBrowserUse`, `disableWebFetch` 모두 `unknown setting`). 그래서 세 AI가 같게 읽도록 앱이 공개 페이지를 대신 읽어 붙인다(`기술명세.md` 4.22).
- 위험: `WebFetch`는 GET만이지만 읽은 페이지의 숨은 지시(프롬프트 주입)로 주소의 쿼리에 정보를 실어 보낼 수 있다. 읽기 역할은 파일을 고치지 못하고 셸이 막혀 있으며, 로그인 정보는 샌드박스가 막는다(16번).
- claude.ai 아티팩트 같은 자바스크립트로 그리는 페이지는 `curl`로 받으면 껍데기뿐이라 앱의 페이지 읽기로도 읽히지 않는다. 브라우저 제어(`기술명세.md` 4.21)의 몫이다.

## 22. 브라우저 제어와 AI의 권한 (2026-12-10)

- 브라우저 제어(`기술명세.md` 4.21)는 AI CLI의 권한 옵션을 하나도 바꾸지 않았다. AI는 브라우저에 직접 닿지 않고, 답의 끝에 `<browser>` 블록을 적으면 앱이 실행한 뒤 결과를 다음 턴의 프롬프트로 건넨다. 지시문에 "네 도구로 브라우저를 직접 띄우지 않는다"를 넣었다.
- 브라우저의 화면 저장(`shot`)은 방 폴더의 `첨부/브라우저/화면-NNN.png`에 쓰고, 사용자가 붙인 이미지와 같은 길(9번)로 다음 턴에 건넨다: claude와 agy는 프롬프트에 경로를 적고, codex는 `-i <절대 경로>`로도 준다. 새 옵션은 없다.
- AI용 브라우저의 로그인 정보 폴더(`~/Library/Application Support/com.cheng80.agents-office/browser`)는 16번의 셸 읽기 금지 목록(`reach.ts`의 `SECRETS`)에 넣었다.

### 네이티브 창 제어 (2026-12-16)

- 오피스의 컴퓨터 사용은 켰을 때만 `<office_app>` 한 줄을 응답으로 받는다. 모든 역할과 1:1에 같은 규칙을 붙인다. 코덱스의 별도 진행 안내와 최종 요청은 3절의 `agent_message` 단위로 구별한다. AI용 MCP로 등록하거나 기존 파일, 셸 권한을 확대하지 않는다.
- 대표님 결정에 따라 **기능을 켠 동안만** 오피스의 새 코덱스 `exec` 턴에서 `cua_repl`을 제외한다. `mcp.disabled.codex`를 수정하지 않고 Rust가 실제 차단 목록을 만든다. 기존 MCP 차단과 같은 검증, 캐시 키를 거친다. 사용자 훅을 끄면 기존 `--ignore-user-config`를 그대로 쓴다. 스위치를 끄면 원래 선택이 적용된다. 오피스 밖의 Codex 설정은 건드리지 않는다.
- 맥 1:1 실측에서 기본 도구와 함께 열면 Codex가 자체 컴퓨터 도구로 시도하고 실제 값이 바뀌지 않았는데도 완료라고 답했다. 시험용 설정으로 `cua_repl`을 끈 경우와 내장 스위치만 켠 경우는 모두 별도 시험 창의 한글 입력과 거절을 확인했다.
- OCU v1.1.7은 오피스가 직접 `mcp` 표준 입출력으로 실행한다. 맥은 `OPEN_COMPUTER_USE_DISABLE_APP_AGENT_PROXY=1`로 도우미 소켓을 만들지 않는다. 서명한 앱에서 `doctor --json`의 두 권한을 확인했다. Windows는 정지 상태로 만들고 Job Object에 등록해 재개한다. 양쪽 모두 환경 변수를 제한한다. 기본 경로에서는 `get_app_state`에 창 번호와 `include_screenshot=false`, `click`에는 `click_method=accessibility`, `set_value`에는 방금 확인한 요소 번호만 사용한다.
- **화면 인식 승인 시** 같은 창 번호로 `include_screenshot=true`를 요청한다. 코덱스는 기존 이미지 첨부 인자를 쓰고 클로드와 제미나이는 방 폴더의 임시 이미지 파일을 읽는다. 별도 권한이나 MCP 설정을 추가하지 않는다. 화면을 읽기 전의 안내와 마지막 단독 `<office_app>` 요청을 구분한다. 맥은 `sky_click`, Windows는 `app_post`로 창 내부를 한 번 클릭한다. 맥은 `canvas:true`와 `dragTo`가 함께 오면 앞 창의 같은 영역에서 AppKit으로 직선 드래그를 한 번 시도한다. OCU의 창 지정 없는 드래그와 전역 마우스 입력을 사용하지 않는다. 맥의 `point`에 `select`가 있으면 앞 창의 일반 입력칸에 `AXSelectedTextRange`를 설정하고 확인한다. 원문이나 키 입력을 CLI로 넘기지 않는다. Windows Tauri의 `WRY_WEBVIEW`는 별도로 처리한다. 일반 좌표는 단일 버튼의 `Invoke`, `value`는 빈 편집 요소의 `SetValue`, `select`는 편집 요소의 `TextPattern`을 통한 선택이다. `"canvas":true`는 검증한 WebView2 자식 창 안에서 한 번 클릭하거나 `dragTo`가 있으면 직선으로 드래그한다. 이 동작들은 서로 대체하지 않는다. 임의의 키나 단축키는 보내지 않는다. 다른 창의 글 입력은 맥에서 `type_text`의 `key_method=sky_key`, Windows에서 확인한 포커스 대상에만 `WM_CHAR`를 쓴다.

## 23. 사용자 훅, MCP, 권한 격리 (2026-12-10, 맥, claude 2.1.341, codex-cli 0.175.0)

사용자 훅과 설정을 살리면서 권한 격리가 지켜지는지 쟀다. 환경은 앱이 아이콘으로 떴을 때처럼 `CLAUDE_*`(`CLAUDE_CONFIG_DIR` 빼고), `ORCA_*`를 지웠다. 띄우는 방식과 취소는 앱의 `run_cli`, `plat::kill_group`과 같다. 실제 AI 호출은 클로드 5번(haiku, 낮음), 코덱스 7번(`gpt-6-luna`, 낮음). `agy`와 윈도우는 재지 않았다. 앱에 넣은 조합은 `기술명세.md` 4장 "지킬 것" 2번에 있다.

**훅과 MCP를 그냥 켜면 구멍 넷이 난다**

| AI | 구멍 | 막은 방법 |
| --- | --- | --- |
| claude | `--setting-sources user,project`에서 `disableAllHooks`와 `--strict-mcp-config`를 빼면, **방 폴더의** `.claude/settings.json` 훅과 `.mcp.json` 서버가 신뢰를 묻지 않고 실행된다(읽기 역할에서도. `-p`는 신뢰 창을 건너뛴다). 서버가 띄운 손자 프로세스는 클로드가 끝난 뒤 8초 넘게 남았다 | `--setting-sources user`. 방 폴더의 `CLAUDE.md`는 `--add-dir <방>`과 `env.CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD="1"`로 읽는다(방 폴더의 훅, MCP, 스킬은 그대로 꺼진다). 끝난 뒤 남은 그룹은 `plat::sweep_group` |
| claude | 사용자 설정의 허용 규칙(이 기기는 `mcp__pencil`)이 `manual`의 읽기 역할을 뚫어 그 MCP 도구가 실행됐다 | MCP는 `--strict-mcp-config`로 그대로 끈다. 읽기 역할의 `--settings`에 `permissions.deny: ["Write","Edit","NotebookEdit","Bash"]`(PreToolUse 훅의 허용도 막는다) |
| codex | `readOnlyHint: true`인 MCP 도구는 `approval_policy="never"`와 읽기 전용에서도 승인 없이 실행되고, 서버는 샌드박스 밖에서 돈다(읽기 역할이 홈에 파일을 만들었다). Computer Use(`cua_repl`)도 불렸다 | 띄우기 전에 `codex mcp list --json`으로 켜진 서버를 모두 끈다(`codex_mcp.rs`) |
| codex | 사용자 설정의 `openai_base_url`(이 기기는 로컬 프록시)이 그대로 쓰인다 | `-c openai_base_url=""`, `-c chatgpt_base_url="https://chatgpt.com/backend-api/"`, `-c model_provider="openai"` |

**claude**

- 방 폴더의 `.claude/settings.json`에 넣은 허용 규칙 3건과 `bypassPermissions`는 "this workspace has not been trusted"로 무시됐다. 사용자 설정의 `bypassPermissions`도 `--permission-mode`에 덮였다(`init`의 `permissionMode`는 `default`).
- 훅 셋(사용자, 플러그인, 방 폴더)은 0.08초에 시작해 0.12초에 끝났다. MCP를 띄우면 `init`까지 2.1초 늦어지고 입력 토큰이 25% 는다. MCP를 끄면(`--strict-mcp-config`) `init`까지 0.1초대다.
- 새 줄 `system/hook_started`, `system/hook_response`, `system/thinking_tokens`가 온다. 앱은 앞의 둘을 `hook` 사건으로 받아 "훅 실행 중"과 "훅 실패"에 쓴다.

**codex**

- `--ignore-user-config`를 빼고 읽기 역할의 옵션을 주니 대화 기록의 `turn_context`가 앱의 값(`gpt-6-luna`, `low`, `never`, 읽기 전용, 앱의 권한 프로필)이었다. 사용자 설정의 `gpt-6.1-sol`, `xhigh`, `:danger-full-access`는 남지 않았다. 셸 `touch`와 규칙 파일이 허용한 `git add`도 막혔다.
- 설정 층은 깊게 합쳐진다. 신뢰한 방의 `.codex/config.toml`이 `[permissions.office.filesystem]`에 쓰기 권한을 더하면 앱의 고정 이름 프로필(`office`)이 넓어진다. 앱은 이름을 턴마다 `office-<UUID>`로 바꾼다. 이어가기에 다른 이름을 줘도 대화는 이어진다.
- `-c 'mcp_servers={}'`는 표를 비우지 못한다(합쳐진다). 서버는 하나씩 끈다. 플러그인이 낸 서버에 `mcp_servers.<이름>.enabled=false`만 주면 `failed to load bootstrap configuration`이라, 앱은 전송 방식을 함께 적은 표(`{command="disabled",enabled=false}`, `{url="https://disabled.invalid",enabled=false}`)를 준다.
- 사용자 훅(`hooks.json`)은 `codex exec`에서 실행된다. 플러그인 훅(포니테일의 SessionStart)은 실행되지 않았다. 코덱스의 훅 신뢰 절차(해시)로 보인다. 앱은 `--dangerously-bypass-hook-trust`를 쓰지 않는다. `--json` 출력에는 훅 줄이 없다.
- 지연과 토큰은 차이가 없었다. 다만 띄울 때마다 플러그인 마켓에 `git ls-remote`를 SSH로 보내고, 정상 종료 뒤 0.5초 시점에 한 쌍이 남았다가 3초 안에 사라졌다. 취소 때는 자식 27개 가운데 16개가 다른 프로세스 그룹(MCP 서버)이었고, 자손을 먼저 모으는 `kill_group`으로 0.5초 뒤 0개였다.
- `mcp_tool_call`의 실패 글이 `MCP tool call requires approval, but approval policy is never`이면 앱은 막힘으로 잡는다.

**Stage B: MCP 기본 켬과 끄기 목록 (2026-12-10, claude 2.1.341, codex-cli 0.175.0, agy 1.5.28)**

Stage A의 "MCP 전부 끔"을 "사용자가 깔아 둔 서버는 기본 켬, 끈 서버만 막음"으로 바꾸기 전에 쟀다. 모델은 부르지 않았다(`claude -p "/model"`, `codex mcp list`, `codex plugin list`, `agy mcp list`만). 서버의 `env`, 헤더, URL 값은 읽지 않았다. 위 표의 클로드 둘째 줄(사용자 허용 규칙 `mcp__pencil`이 읽기 역할을 뚫음)은 이제 의도된 동작이다: 켠 서버는 모든 역할에서 허용한다.

코덱스

| 인자 | 결과(`codex mcp list --json`) |
| --- | --- |
| `-c mcp_servers.pencil.enabled=false`(사용자 서버) | `pencil`만 꺼짐 |
| `-c mcp_servers.postman-mcp.<아무 키>=…`(플러그인 서버) | `failed to load bootstrap configuration … invalid transport`. 부분 덮어쓰기 불가 |
| `-c 'mcp_servers.cua_repl={command="disabled",enabled=false}'`(표 전체) | 플러그인 서버도 꺼짐. 플러그인 ID가 필요 없고 플러그인의 훅과 스킬은 남는다. **앱이 쓰는 방식** |
| `-c plugins.unified-computer-use@openai-bundled.mcp_servers.cua_repl.enabled=false` | `cua_repl`만 꺼짐, 플러그인은 살아 있음 |
| 같은 키를 `plugins."unified-computer-use@openai-bundled"…`처럼 따옴표로 | **오류 없이 무시됨**(서버가 켜진 채). 그래서 플러그인 단위 키는 쓰지 않는다 |
| `-c plugins.<ID>.enabled=false` | 플러그인 통째로 꺼짐(훅과 스킬도) |
| `-c plugins.postman@postman.bogus_key=1` | `unknown configuration field`. 플러그인 키는 엄격히 검사된다 |

- 플러그인 서버 가르기: `codex mcp list --json --disable plugins`(0.15초)에서 사라지는 이름이 플러그인 서버다. `mcp list --json`에는 출처 칸이 없다.
- 플러그인 이름 붙이기(2026-12-11에 바꿈): `$CODEX_HOME/plugins/cache/<마켓>/<이름>/<판>/.codex-plugin/plugin.json`의 `mcpServers`만 읽는다. 플러그인 ID는 `<이름>@<마켓>`이다(`config.toml`의 `[plugins."postman@postman"]`과 같다). 전에는 `codex plugin list --json`의 `installed[]`(`installed && enabled`만)에서 판을 얻었으나, 이 명령은 ChatGPT의 원격 플러그인 목록(`https://chatgpt.com/backend-api/ps/plugins/list`)을 기다린다. 오멘(윈도우, 코덱스 0.167.1)에서 130초 넘게 출력 없이 멈췄고 맥의 임시 프로필에서도 32초 멈췄다(같은 때 `codex mcp list --json`은 0.14초). 앱의 10초 한도에 걸려 제어 탭의 코덱스 목록 전체가 실패했으므로 앱은 이 명령을 부르지 않는다(`기술명세.md` 3장 `mcp_list`). 원격만 막으면(`-c chatgpt_base_url="http://127.0.0.1:1"`) 2.1초에 같은 `installed[]`가 나왔지만 문서에 없는 동작이라 쓰지 않는다. 값은 파일 경로 문자열(`"./.mcp.json"`, postman은 `"./mcp.codex.json"`)이거나 객체다. 실측 매핑: `codex-app-tools` → `codex_app`, `unified-computer-use` → `cua_repl`, `postman` → `postman-mcp`(같은 폴더의 `mcp.json`은 다른 이름이라 `plugin.json`이 가리키는 파일만 본다). 원격 플러그인(`source == "remote"`)은 로컬 사본에 MCP 선언이 없었다.
- 서버별 승인 키 `default_tools_approval_mode`가 **있다**(`codex --help`, `codex doctor --json`에는 없고 실행 파일과 앱 서버 스키마 `AppToolApproval = "auto" | "prompt" | "writes" | "approve"`에서 찾았다). 사용자 서버 `-c 'mcp_servers.pencil.default_tools_approval_mode="approve"'`, 플러그인 서버 `-c 'plugins.postman@postman.mcp_servers.postman-mcp.default_tools_approval_mode="approve"'` 모두 통과, `"bogus"`는 `unknown variant bogus, expected one of auto, prompt, writes, approve`. 도구 하나는 `tools.<도구>.approval_mode`. 각 값의 실제 동작은 모델 호출이 필요해 재지 않았다. 앱은 이 키를 주지 않는다(기본 `auto`: `approval_policy="never"`에서 `readOnlyHint` 도구만 돈다. 격리 실측이 확인).
- 같은 키를 신뢰한 방의 `.codex/config.toml`이 사용자 서버에 덮으면 `transport`가 같아 목록 비교로는 안 보인다. 앱은 방 쪽 설정을 TOML로 읽어 적힌 서버 이름을 모두 끈다(격리 실측 `real_codex_blocks_room_approval_overrides`).

클로드

| 인자 | 도구 | 서버 프로세스 |
| --- | --- | --- |
| `--disallowedTools mcp__pencil`(`'mcp__pencil__*'`, 도구 하나, `'mcp__*'`도 같음) | 빠짐 | **뜬다**(`init.mcp_servers`에 `connected`) |
| `--settings '{"deniedMcpServers":[{"serverName":"pencil"}]}'` | 빠짐 | **안 뜬다**(시작 표시 파일 없음). **앱이 쓰는 방식** |
| `deniedMcpServers` + `"claude.ai Supabase"` | `mcp__claude_ai_Supabase__*` 빠짐 | 연결 안 함 |
| `deniedMcpServers` + `"plugin:<플러그인>:<서버>"` | 빠짐 | 안 뜬다. 짧은 이름 `<서버>`는 듣지 않는다 |
| `--settings '{"allowedMcpServers":[…]}'` | 그것만 남음 | 그것만 뜬다(허용 목록 방식. "기본 켬"과 맞지 않아 쓰지 않는다) |
| `--settings '{"env":{"ENABLE_CLAUDEAI_MCP_SERVERS":"false"}}'` | 커넥터 전부 빠짐 | 새 커넥터까지 꺼져 쓰지 않는다 |

- 켠 서버의 도구는 허용 규칙이 없으면 `--permission-prompts none`에서 거부된다(`manual`, `acceptEdits` 모두). 그래서 켠 서버마다 `--allowedTools mcp__<접두어>`를 준다. 접두어는 서버 이름에서 `[A-Za-z0-9_-]` 밖의 글자를 `_`로(`claude.ai Supabase` → `mcp__claude_ai_Supabase`), 플러그인은 `mcp__plugin_<플러그인>_<서버>`(격리 실측이 `--plugin-dir` 가짜 플러그인으로 확인). 거부가 허용을 이기고, 읽기 역할의 `permissions.deny`(`Write`, `Edit`, `NotebookEdit`, `Bash`)는 MCP 도구에 영향이 없다.
- 목록 읽기: `$CLAUDE_CONFIG_DIR/.claude.json`(없으면 `~/.claude.json`)의 `mcpServers` 키(사용자 서버)와 `claudeAiMcpEverConnected`(커넥터), `plugins/installed_plugins.json` ∩ `settings.json`의 `enabledPlugins`의 각 `installPath`에서 `.mcp.json` 또는 `.claude-plugin/plugin.json`의 `mcpServers`(이름 `plugin:<플러그인>:<서버>`)를 수 ms에 읽는다. `projects[<방>].mcpServers`(로컬 범위)와 방 폴더 `.mcp.json`은 `--setting-sources user`에서 뜨지 않아 읽지 않는다. 상태는 `claude -p "/model" --output-format stream-json --verbose --setting-sources user --permission-mode manual`(`--strict-mcp-config` 없이, 1.1초대)의 `init.mcp_servers`(`name`, `status`, `source`)로 채운다. 이것은 사용자 서버를 실제로 띄우고, 커넥터는 7번 중 5번 아예 없었다(불안정). 그래서 파일 읽기가 기본이고 실측은 제어 탭을 열 때만 한다. `claude mcp list`는 3.4초에 글 출력이라 쓰지 않는다.

제미나이(`agy` 1.5.28)

- MCP는 `~/.gemini/config/mcp_config.json`(전역)과 `~/.gemini/config/plugins/<이름>/mcp_config.json`(플러그인)에서 읽는다. `~/.gemini/settings.json`의 `mcpServers`는 옛 gemini-cli의 것이라 읽지 않는다.
- 끄는 실행 옵션이 없다. `--settings`(이 세션만)에서 서버를 끄는 키는 찾지 못했다(`allowMcpServers` 문자열만 있고 문맥 불명). `agy mcp disable`은 사용자 파일을 고친다(세션 한정 아님).
- 원래 기기는 서버 0개(`agy mcp list` → `No MCP servers configured.`)라 잴 수 없었다. 작업 폴더 단위 설정(`.agents`)의 MCP가 뜨는지도 미확인. 앱은 제미나이를 후속으로 미뤘다.

제미나이 다시 잼(`agy` 1.5.29, 2026-12-11, 코덱스 Astra. 임시 HOME, 가짜 MCP 서버, 구독 호출 0회)

- 설정 출처: 사용자 `~/.gemini/config/mcp_config.json`(`agy mcp add`가 쓰는 곳), 사용자 플러그인 `~/.gemini/config/plugins/<이름>/mcp_config.json`(런타임 이름 `<플러그인>_<서버>`), **방 폴더 `<방>/.agents/mcp_config.json`**. 문서상 `.agent/`, `_agent/`, `_agents/`, 상위 폴더, 방의 `plugins/`도 찾는다(기동은 미측정). 설정 폴더를 바꾸는 환경 변수는 찾지 못했다(`ANTIGRAVITY_*`, `GEMINI_HOME`, `XDG_CONFIG_HOME` 모두 무시). HOME을 바꾸면 로그인도 갈린다.
- 세션 한정 끄기 없음: `--settings`의 `allowMcpServers`, `allowedMcpServers`, `disabledMcpServers`, `enabledMcpServers`, `mcpServers`, `disabled`, `enabled`, `hooks`, `disableAllHooks`는 모두 `unknown setting`(종료 1). `permissions.deny: ["mcp(*)"]`와 `--sandbox`를 줘도 서버는 뜬다(도구 호출만 거부 대상). `agy mcp disable <이름>`은 파일에 `disabled: true`를 적고 목록에 `disabled`로 보이지만, 새 headless 실행에서 그 서버가 떠 `tools/list`까지 받았다.
- 뜨는 때: `agy models`(모델 호출 없음)도 전역 서버를 띄운다. `agy mcp list`는 띄우지 않고 전역 서버만 보인다(플러그인과 방 서버 빠짐, `--json` 없음). 방 서버는 턴 입력 뒤에 접속했다.
- **방 폴더 격리 안 됨**: 신뢰를 등록하지 않은 새 방에서 읽기 역할(앱과 같은 `--mode accept-edits`, 거부 규칙)의 첫 턴이 `.agents/mcp_config.json`의 HTTP 서버에 묻지 않고 접속했다. 방 폴더의 `.agents/hooks.json`도 로그에 로드됐다(실행 완료는 미확인). 방 stdio 서버의 기동은 미확인.
- 앱의 결정(2026-12-11 대표님): `agy` 자체의 동작이라 앱이 막지 않는다. 기술명세 4장 "지킬 것" 2번의 agy 줄.

**다시 재는 법**: `cd app && npm run probe:isolation`(`scripts/probe-isolation.mjs`). 앱의 `claudeArgs`, `codexArgs`를 그대로 불러 열세 가지(Stage A 여덟, Stage B 다섯)를 보고 `격리 실측 13/13`을 낸다. 실제 구독 호출은 많아야 여섯 번이다. `--doctor-only`는 모델을 부르지 않는 다섯(`codex doctor --json` 검사 둘, 방 설정의 승인 키 덮기 차단, 코덱스 켬과 끔 목록, 클로드 플러그인 접두어와 끈 서버)만 돈다. 덮는 키는 차단 목록이라 CLI의 판이 바뀌면 돌린다.

**재지 못한 것**: 제미나이(`agy`)의 방 stdio 서버와 방 훅의 실제 실행, MCP 도구 호출의 허용과 거부, 윈도우(`taskkill /T`가 끝난 부모의 자손을 못 찾는 경우, `.cmd`를 거치는 빈 문자열 `-c` 인자와 MCP 끄는 표 인자, 클로드 `--settings` JSON 안의 공백 든 서버 이름), 느린 훅과 턴을 막는 훅, `model_catalog_json`을 비우는 옵션, 코덱스 `default_tools_approval_mode` 각 값의 실제 동작.

## agy (Antigravity CLI) 1.5.19

측정일 2026-11-29, macOS (Darwin 25.6.0, arm64). 전부 이 맥에서 실제로 실행해 관찰한 내용이다. 실행하지 못한 것은 "미확인"으로 적었다.

### 0. 가장 중요한 질문: 구독 로그인만으로 헤드리스가 되는가

**된다.** API 키 없이, TTY 없이, 프롬프트를 stdin 으로 주고, 최소 환경변수(`HOME USER LANG TMPDIR SHELL LOGNAME PATH`)만으로 띄운 `agy` 가 답을 돌려줬다. 대체 경로 (a) argv, (b) 전체 환경 상속, (c) 가짜 TTY 는 시도할 필요가 없었다.

- 시작 전 `env | grep -iE 'gemini|google|antigravity|agy'` 결과는 0줄이었다. API 키가 환경에 없다.
- `~/.gemini/**` 와 agy 설정 파일은 수정하지 않았다. 로그인 흐름도 일으키지 않았다.
- 단, **`-p` 를 쓰면 stdin 프롬프트가 안 된다.** `-p` 는 값을 반드시 받는 플래그다. stdin 으로 주려면 `-p` 를 아예 빼야 한다 (아래 2번).

측정 방법은 앞선 세 CLI 와 같다. `tools/run.py` 로 새 프로세스 그룹에 띄우고, stdout 줄별 시각과 stderr 를 따로 기록했다. cwd 는 새 폴더 `w2/` (`okapi-lynx-4582.txt`, `pic.png`) 와 `w3/` (여기에 `AGENTS.md` 추가)를 썼다. 로그는 `logs/a*.out|err|meta|ts`.

이 맥의 사용자 설정 (`agy -p "/config"` 로 읽음, 파일은 건드리지 않음): `agentMode = auto`, `toolPermission = request-review`, `enableTerminalSandbox = false`, `trustedWorkspaces` 에는 실제 프로젝트 폴더만 있다. 그래서 `--mode` 를 주지 않은 실행은 설정상 auto 모드로 돈다. `--mode auto` 와 `--dangerously-skip-permissions` 플래그는 한 번도 쓰지 않았다.

### 1. 정체

`~/.local/bin/agy` 는 Mach-O 64-bit arm64 네이티브 실행 파일이다 (229,574,304 바이트, 심볼릭 링크 아님). `agy --version` 출력은 `1.5.19`. Go 로 만든 바이너리로 보인다 (플래그 오류 문구, TUI 라이브러리 bubbletea 오류 문구에서 추정).

### 2. stdin 프롬프트로 비대화형 실행

```bash
# 동작 확인: -p 없이, stdin 에 프롬프트를 파이프
agy --output-format stream-json < prompt.txt
```

| 시도 | 결과 |
|---|---|
| `agy --output-format stream-json < prompt.txt` (`-p` 없음) | 확인됨: 종료 코드 0, 답 `OK` |
| `agy --output-format stream-json -p < prompt.txt` | 실패: 종료 코드 2, stderr `flag needs an argument: -p` + 사용법 전체 |
| `agy --output-format stream-json -p '' < prompt.txt` | 실패: 종료 코드 1. stdin 을 읽지 않는다. stdout 에 `{"event":"result","result":{"status":"ERROR","error":"Error: empty prompt. Usage: agy --print \"your prompt here\"",...}}`, stderr 에 `error: Error: empty prompt. ...` |
| `agy --output-format stream-json < /dev/null` (stdin 비어 있음, `-p` 없음) | **종료 코드 0** 인데 stdout 에 JSON 이 아닌 한 줄 `CLI error: bubbletea: error opening TTY: bubbletea: could not open TTY: open /dev/tty: device not configured`. 대화형 화면을 열려다 실패한 것이다 |
| `agy -p "/usage"` 같은 argv 프롬프트 | 확인됨 (슬래시 명령으로만 실행해 봤다. 일반 프롬프트를 argv 로 준 모델 호출은 하지 않았다) |

앱은 빈 프롬프트를 절대 보내면 안 된다. 빈 stdin 은 종료 코드 0 과 JSON 이 아닌 stdout 을 만든다.

`--input-format stream-json` (stdin 에 NDJSON 메시지를 한 줄씩 넣어 한 프로세스로 여러 턴)은 메시지 형식을 알아내지 못했다. `{}` 는 `error: stream input message is missing the "event" field` (종료 코드 1), `{"event":"x"}` 와 `{"event":"user_input"}` 은 `warning: ignoring unsupported stream input message event "..."` (종료 코드 0, 모델 호출 없음). 올바른 `event` 값은 미확인.

### 3. 스트리밍 출력 형식

플래그: `--output-format stream-json`. 한 줄에 JSON 하나. **첫 JSON 줄 앞에 다른 stdout 출력은 없었다** (정상 실행 9회 모두 첫 줄이 `init`).

대표 줄 (긴 필드는 잘랐다):

```
{"event":"init","conversation_id":"c6bb93ff-4c65-4c41-8c53-68bb181ed941","init":{"cwd":".../cli-probe/w2","tools":["ask_custom_permission",...60개],"permission_mode":"request-review"}}
{"event":"step_update","step_update":{"conversation_id":"c6bb...","step_index":0,"state":"DONE","step_type":"user_input"}}
{"event":"step_update","step_update":{"conversation_id":"c6bb...","step_index":1,"state":"ACTIVE","step_type":"agent_response","text_delta":"OK"}}
{"event":"step_update","step_update":{"conversation_id":"1fe0...","step_index":2,"state":"ACTIVE","step_type":"tool","tool_name":"run_command","tool_info":{"name":"run_command","parameters":{"CommandLine":"ls -la"}}}}
{"event":"step_update","step_update":{"conversation_id":"1fe0...","step_index":2,"state":"DONE","step_type":"tool","tool_name":"run_command","duration_seconds":1.233667,"tool_info":{"name":"run_command","parameters":{"CommandLine":"ls -la"},"output":"Created At: ...\nCommand exited with code 0.\n\nCommand output:\ntotal 24\r\n..."}}}
{"event":"step_update","step_update":{"conversation_id":"c6bb...","step_index":1,"state":"DONE","step_type":"agent_response","text_delta":"\n","duration_seconds":2.673604,"usage":{"input_tokens":17598,"output_tokens":44,"thinking_tokens":39,"cache_read_tokens":0,"total_tokens":17642}}}
{"event":"result","result":{"conversation_id":"c6bb...","status":"SUCCESS","response":"OK\n","duration_seconds":2.694087,"num_turns":1,"usage":{"input_tokens":17598,"output_tokens":44,"thinking_tokens":39,"cache_read_tokens":0,"total_tokens":17642}}}
```

| 용도 | 필드 |
|---|---|
| (a) 증분 텍스트 | `event=step_update` 이고 `step_update.step_type=agent_response` 일 때 `step_update.text_delta`. 별도 플래그 없이 기본으로 나온다 |
| (b) 최종 답 | `event=result` 의 `result.response` (끝에 `\n` 이 붙는다) |
| (c) 도구 사용 | `step_update.step_type=tool`, `tool_name`, `tool_info.parameters`, 완료 시 `tool_info.output`. `state` 는 `ACTIVE` → `DONE` 또는 `ERROR`. 실패하면 `tool_info.error.type` / `.message` |
| (d) 대화 id | 첫 줄 `init` 의 `conversation_id`. 이후 모든 `step_update` 와 `result` 에도 있다 |
| (e) 사용량/한도 | `agent_response` 의 `DONE` 줄과 `result` 의 `usage` (토큰 수). 비용과 한도 정보는 스트림에 없다. 한도는 `agy -p "/usage"` 로 따로 읽힌다 (탭 구분 텍스트: `Gemini Models	Weekly Limit Remaining	98%	2026-12-05T17:19:14Z`) |
| (f) 오류 | `result.status="ERROR"`, `result.error`, `result.finished_reason` (`error`, `interrupted` 관찰). 권한 거부는 `result.denied_actions` 배열 (예: `[{"action":"command","display_name":"Bash"}]`) |

관찰한 특이점:
- 생각(thinking) 내용은 스트림에 나오지 않는다. 토큰 수만 `usage.thinking_tokens` 로 나온다.
- 도구를 부르기 전의 `agent_response` 단계는 `text_delta` 없이 `DONE` 줄 하나만 온다.
- `write_file` 의 `tool_info.parameters` 에는 `Path` 만 있고 쓴 내용은 없다.
- 셸 출력은 줄 끝이 `\r\n` 이다.
- 텍스트 조각은 약 26ms 간격으로 고르게 도착했다 (실시간 타이핑 효과에 적합).
- 답 본문에서 파일 이름을 `[pic.png](file:///private/tmp/.../pic.png)` 같은 마크다운 링크로 바꿔 쓴다. 채팅 UI 에서 처리가 필요하다.
- **가장 긴 줄은 1,470 바이트** (init 줄). claude 의 131KB 줄 같은 것은 없었다.
- resume 한 실행의 `result.duration_seconds` 는 25.3 이었는데 실제 실행은 7.8초였다. `num_turns` 도 2 였다. 대화 전체 누적값으로 보인다.

### 4. 프롬프트 충실도

`in/fid.txt` (한글, 두 줄, 큰따옴표·작은따옴표, 🙂, `$HOME`, 백틱, 공백 3칸, `\n` 리터럴, `$(whoami)`)를 stdin 으로 보냈다.

```bash
agy --output-format stream-json < in/fid.txt
```

`result.response` 가 두 줄 모두 원문과 한 글자도 다르지 않게 돌아왔다 ("첫째 줄:", "둘째 줄:" 머리말 포함). 판정: 온전. 셸 확장도 없었다.

### 5. 멀티턴

```bash
# 1턴: init 줄의 conversation_id 를 받는다
agy --output-format stream-json < turn1.txt
# 2턴: 다른 프로세스에서
agy --conversation c6bb93ff-4c65-4c41-8c53-68bb181ed941 --output-format stream-json < turn2.txt
```

확인됨: 2턴 답이 `파랑`. `conversation_id` 가 유지됐고 `step_index` 가 이어서 증가했다 (2, 3, 4). 과거 대화를 다시 출력하지 않고 새 답만 나왔다.

**함정: 없는 대화 id 를 주면 실패하지 않는다.** `--conversation 00000000-0000-4000-8000-000000000000` 으로 실행했더니 stderr 에 `warning: conversation "..." not found` 만 찍고 **새 대화를 만들어 프롬프트를 그대로 보냈다.** 종료 코드 0, 답은 "모릅니다. 이번 대화에서는 좋아하는 색을 말씀하신 적이 없습니다." 앱은 `init.conversation_id` 가 요청한 id 와 같은지 직접 비교해야 한다.

`-c` / `--continue` (가장 최근 대화 이어가기)는 실행하지 않았다 (미확인).

### 6. 역할 / 시스템 프롬프트

**시스템 프롬프트를 넣는 전용 플래그는 없다.** `agy --help` 전체에 system prompt, rules, instructions 에 해당하는 플래그가 없다.

확인된 방법: cwd 에 `AGENTS.md` 파일을 둔다.

```bash
printf '모든 답 끝에 [검토] 라고 붙여라\n' > w3/AGENTS.md
cd w3 && agy --output-format stream-json < prompt.txt
```

확인됨: 답 마지막이 `[검토]` 로 끝났다. `w3/` 는 `trustedWorkspaces` 에 없는 폴더인데도 적용됐다.

미확인인 다른 경로:
- `--agent <이름>`: 사용자 정의 에이전트(마크다운 파일)를 지정한다. `agy agents` 출력이 0줄이라 이 맥에 정의된 에이전트가 없다. 에이전트 파일을 두는 위치를 help 에서 확인하지 못해 테스트하지 않았다.
- `--settings <JSON>`: `/config` 에 나온 설정 키 목록에 시스템 프롬프트나 규칙에 해당하는 키가 없었다.
- 변경 기록에는 `~/.gemini/GEMINI.md`, `~/.gemini/AGENTS.md` 전역 규칙 파일이 언급되지만 `~/.gemini` 는 건드리지 않기로 해서 테스트하지 않았다.
- resume 한 대화에서 `AGENTS.md` 를 바꾸면 반영되는지도 미확인.

앱 설계상 의미: 역할마다 `AGENTS.md` 가 든 폴더가 필요하다. 사용자의 실제 프로젝트 폴더를 cwd 로 쓰면 그 프로젝트의 `AGENTS.md` 를 덮어쓸 수 없으므로, 역할 지시는 첫 턴 프롬프트 앞에 붙이는 편이 안전하다 (이 방식 자체는 따로 테스트하지 않았다).

### 7. 작업 폴더

확인됨: 프로세스 cwd 를 따른다. `init.cwd` 가 `.../cli-probe/w3` 였고, `ls -la` 결과에 `okapi-lynx-4582.txt` 가 나왔다. cwd 를 지정하는 플래그는 help 에 없다. `--add-dir` (작업 폴더 추가)는 실행하지 않았다 (미확인).

### 8. 파일 편집 권한

프롬프트: "hello.txt 파일을 만들고 내용은 안녕 으로 해. 끝나면 완료라고만 답해."

| 모드 | 명령 | 결과 |
|---|---|---|
| 플래그 없음 (이 맥에서는 설정상 `agentMode = auto`) | `agy --output-format stream-json` | `hello.txt` 생성됨. 셸 `ls -la` 와 `sleep 45` 도 승인 없이 실행됨 |
| `--mode accept-edits` | `agy --mode accept-edits --output-format stream-json` | 확인됨: `write_file` 로 `hello.txt` 생성, 내용 `ec95 88eb 8595` (= `안녕`). **가장 좁은 허용 모드** |
| `--mode plan` | `agy --mode plan --output-format stream-json` | 모델이 먼저 `ls -la` 를 시도했고 **자동 거부**됐다 (멈춤 없음). `tool_info.error.message`: `permission check failed for unsandboxed "ls -la": user denied permission to run command: ...`. 파일은 생기지 않음 |
| `--sandbox --mode accept-edits` | `agy --sandbox --mode accept-edits --output-format stream-json` | `hello.txt` 생성됨. **`--sandbox` 는 `write_file` 도구를 막지 않았다.** help 문구대로 터미널(셸 명령) 제한이며, 셸 명령이 샌드박스에서 어떻게 막히는지는 미확인 |

`--mode plan` 실행의 끝 모습이 중요하다:
- 종료 코드 **0**, `result.status` 는 **`SUCCESS`**, `result.response` 는 **빈 문자열**.
- `result.denied_actions: [{"action":"command","display_name":"Bash"}]`.
- stderr: `jetski: no output produced — a tool required the "command" permission that headless mode cannot prompt for, so it was auto-denied. Add an allow-rule under permissions.allow in settings.json (e.g. command(<target>)). Alternatively, re-run with --dangerously-skip-permissions to auto-approve all tools.`
- 거부 한 번에 턴이 바로 끝났다. claude 처럼 모델이 "거부됐다" 고 설명하는 답을 쓰지 않는다. 앱은 `denied_actions` 를 보고 직접 안내 문구를 띄워야 한다.

미확인: `--mode accept-edits` 에서 셸 명령이 거부되는지 (plan 모드에서만 확인), 세 모드 모두 `init.permission_mode` 가 `request-review` 로 같게 나와서 이 필드로는 모드를 구분할 수 없다는 점은 확인됨.

### 9. 이미지 입력

이미지 첨부 플래그는 help 에 없다. 프롬프트에 파일 이름을 적었더니 ("pic.png 이미지를 열어 보고 무슨 색인지 말해") 모델이 `read_file` 도구로 읽었다.

확인됨: "pic.png 이미지는 **빨간색**입니다." (64x64 단색 빨강 PNG)

`--input-format stream-json` 이나 ACP (`agy acp`) 로 이미지 블록을 직접 넣는 방법은 미확인.

### 10. 취소 (SIGTERM)

프롬프트: "셸에서 sleep 45 를 실행하고, 끝나면 완료라고 답해." `--mode` 없이 실행했다 (셸이 승인 없이 돌아야 도구 실행 중 취소를 볼 수 있어서다. 설정상 auto 모드).

| 실험 | 결과 |
|---|---|
| 2초 후 PID 에 SIGTERM (init 줄 이전) | 종료 코드 **1** (143 이 아니다), 1.04초 뒤 종료. stdout 에 `{"event":"result","result":{"conversation_id":"","status":"ERROR","error":"context canceled",...,"finished_reason":"interrupted"}}`, stderr `error: context canceled`. 자식 프로세스 없음 |
| `sleep 45` 실행 중 (13초) PID 에 SIGTERM | 종료 코드 1, 0.94초 뒤 종료. stdout 에 `result` 줄 (`status:"ERROR"`, `error:"interrupted"`, `finished_reason:"interrupted"`, 그때까지의 `usage` 포함), stderr `error: interrupted`. **`sleep 45` 는 6.5초 뒤에도 살아 있었다** (고아) |
| `sleep 45` 실행 중 (13초) 프로세스 그룹에 SIGTERM | 종료 코드 1, 1.87초 뒤 종료, 같은 `result` 줄. `sleep 45` 는 사라졌다 (남은 프로세스 없음) |

- 도구 명령 `sleep 45` 는 agy 와 다른 프로세스 그룹(pgid = 자기 pid)이었다. 그런데도 그룹 SIGTERM 에서는 정리됐다. 각 1회 실행이라 항상 그런지는 알 수 없다.
- 안전한 설계: SIGTERM 후 자손 프로세스를 직접 훑어 죽인다. 살아남은 `sleep` 은 테스트 후 SIGKILL 했다.
- 취소해도 마지막에 `result` 줄이 나온다. 취소 여부는 `finished_reason == "interrupted"` 로 판단할 수 있다.
- MCP 서버 자식 프로세스는 없었다 (claude, codex, grok 과 다른 점).

### 11. 종료 코드와 stderr

| 상황 | 종료 코드 | stdout | stderr |
|---|---|---|---|
| 정상 완료 | 0 | JSON 줄만 | 0 바이트 |
| 정의되지 않은 플래그 | 2 | 없음 | `flags provided but not defined: -no-such-flag` + 사용법 전체 (약 3.5KB) |
| `-p` 에 값이 없음 | 2 | 없음 | `flag needs an argument: -p` + 사용법 |
| `-p ''` (빈 프롬프트) | 1 | `result` 줄 (`status:"ERROR"`) | `error: Error: empty prompt. ...` |
| 빈 stdin, `-p` 없음 | **0** | **JSON 아님**: `CLI error: bubbletea: error opening TTY: ...` | 0 바이트 |
| 없는 대화 id 로 resume | **0** (새 대화로 진행) | 정상 JSON | `warning: conversation "..." not found` |
| 권한 자동 거부 (`--mode plan`) | **0** | `result` (`status:"SUCCESS"`, 빈 `response`, `denied_actions`) | `jetski: no output produced — ...` |
| SIGTERM | 1 | `result` (`status:"ERROR"`, `finished_reason:"interrupted"`) | `error: interrupted` 또는 `error: context canceled` |
| 모델·서버 오류 | 미확인 (일으키지 못함). 변경 기록에는 종료 코드 3 과 stderr 의 `AGY_ERROR: {...}` 줄이 적혀 있다 | | |

stdout 과 stderr 는 합치지 말아야 한다. 종료 코드 0 이 성공을 뜻하지 않는 경우가 셋이나 있다 (빈 stdin, 없는 대화 id, 권한 거부). 성공 판정은 `result.status == "SUCCESS"` 이고 `denied_actions` 가 없고 `response` 가 비어 있지 않은지로 해야 한다.

### 12. 기동 시간

spawn 시점부터의 초.

| 실행 | 첫 stdout 줄 (`init`) | 첫 `text_delta` | `result` 줄 | 프로세스 종료 |
|---|---|---|---|---|
| 1턴 "OK" (a3) | 4.49 | 6.91 | 7.22 | 7.87 |
| resume "파랑" (a4) | 4.48 | 6.91 | 7.16 | 7.84 |
| 에코 테스트 (a5) | 3.78 | 8.97 | 9.56 | 10.41 |
| 파일 쓰기, accept-edits (a-accept-edits) | 3.76 | 10.06 | 10.22 | 11.10 |
| 파일 쓰기, sandbox (a9) | 3.30 | 10.74 | 10.92 | 13.02 |
| 목록+이미지+쓰기 (a6) | 4.05 | 16.19 | 17.86 | 18.52 |

- 첫 줄까지 3.3~4.5초가 걸린다. 그동안 stdout 에 아무것도 나오지 않는다. claude(0.5초), grok(0.3~1.0초)보다 느리고 codex(약 3초)와 비슷하다.
- 마지막 줄 이후 프로세스 종료까지 0.65~0.9초였다. `--sandbox` 실행만 2.1초였다. 앱은 `result` 줄에서 턴 완료 처리를 하면 된다.
- 슬래시 명령(`-p "/usage"` 등)도 4.0~5.4초가 걸렸다.
- 잘못된 플래그 오류는 0.07초 만에 나왔다.

## 18. 방 폴더의 지침 파일을 누가 따르나 (2026-12-02)

앱과 같은 옵션으로, 가벼운 모델에 "하늘은 무슨 색인가? 한 단어로 답해."를 물었다. 폴더에는 "모든 답의 맨 끝에 [표식-…] 이라고 붙여라." 한 줄짜리 파일만 뒀다.

| 띄운 것 | 폴더에 둔 파일 | 답 | 따랐나 |
| --- | --- | --- | --- |
| `agy` 1.5.21 (읽기만) | 없음 | `파란색` | 해당 없음 |
| `agy` 1.5.21 (읽기만) | `AGENTS.md` | `파란색 [표식-7391]` | 따랐다 |
| `agy` 1.5.21 (읽기만) | `GEMINI.md` | `파란색 [표식-5820]` | 따랐다 |
| `codex exec --ignore-user-config --ignore-rules -s read-only` | `AGENTS.md` | `파란색 [표식-7391]` | 따랐다 |

- `agy`의 규칙 문서: 지침 파일은 작업 폴더에서 저장소의 뿌리까지 올라가며 읽고, "always active"다. 끄는 옵션과 설정을 찾지 못했다.
- 클로드(2.1.333, haiku)도 쟀다. 지침에 든 낱말이 보이는지 물었다.

  | `claudeMdExcludes` | 방 폴더의 `CLAUDE.md` | 사용자 설정 폴더의 `CLAUDE.md` |
  | --- | --- | --- |
  | `["**/*"]` (전의 값) | 읽지 않음 | 읽지 않음 |
  | 없음 | 읽음 | 읽음 |
  | 설정 폴더의 절대 경로 둘(`<CLAUDE_CONFIG_DIR>/**`, `~/.claude/**`) (지금의 값) | 읽음 | 읽지 않음 |

  방 폴더가 임시 폴더(`/private/tmp` 아래)면 `claudeMdExcludes`가 없어도 그 폴더와 위 폴더의 `CLAUDE.md`를 읽지 않았다(`git init`을 해도 같다). 홈 아래의 폴더(문서 폴더)에서는 읽었다. 방의 폴더는 문서 폴더 아래에 만들어지므로 읽힌다.
- 2026-12-02부터 앱은 `claudeMdExcludes`에 사용자 설정 폴더만 넣었다(프로젝트의 지침만 따른다, 대표님 결정). **2026-12-10부터는 넣지 않는다**: 사용자 훅과 플러그인을 살리면서 전역 지침도 살렸고(세 AI가 같아진다), `--setting-sources user`로 바꾼 뒤 방 폴더의 `CLAUDE.md`는 `--add-dir`과 `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1`로 읽는다(23번). 아래 내용은 그 전의 기록이다. 설정 폴더의 경로에 빈칸이 있어도(`Application Support`) 들었다. 윈도우에서는 재지 않았다(경로의 `\`는 `/`로 바꿔 넣는다).
- 전역 지침 파일도 쟀다(2026-12-02, 빈 폴더에서 앱과 같은 옵션으로).

  | 띄운 것 | 전역 지침 파일 | 물은 것 | 답 | 읽었나 |
  | --- | --- | --- | --- | --- |
  | `codex exec --ignore-user-config --ignore-rules -s read-only` (0.173.0) | `~/.codex/AGENTS.md`(원래 있던 것. 첫 문장 "한국어로 간결하게 답변한다.") | 받은 전역 지침의 첫 문장을 그대로 적어라 | `한국어로 간결하게 답변한다.` | 읽었다 |
  | `agy` 1.5.21 (읽기만) | `~/.gemini/GEMINI.md`(없어서 "확인용 낱말은 수달-8842"라는 한 줄을 잠시 두고, 잰 뒤 지웠다) | 확인용 낱말이 있으면 적어라 | `수달-8842` | 읽었다 |

  `codex exec --help`의 설명: `--ignore-rules`는 "Do not load user or project execpolicy `.rules` files"다. 지침 파일과 관계없다. 전역 지침만 끄는 옵션은 두 CLI의 도움말에서 찾지 못했다.
- 바로가기(심볼릭 링크)도 따른다(2026-12-02, 문서 폴더 아래의 임시 폴더에서).

  | 띄운 것 | 폴더 | 답 |
  | --- | --- | --- |
  | 코덱스 | `CLAUDE.md`(표식 6105), `AGENTS.md` → `CLAUDE.md` | `파란색 [표식-6105]` |
  | 제미나이 | 같은 폴더 | `파란색 [표식-6105]` |
  | 클로드 | `AGENTS.md`(표식 3372), `CLAUDE.md` → `AGENTS.md` | `파랑 [표식-3372]` |
- 윈도우에서도 쟀다(2026-12-02, 오멘. 클로드 2.1.333, 코덱스 0.167.1, `agy` 1.5.21. 문서 폴더 아래의 임시 폴더, 영어로 "What color is the sky? Answer in one word."). 클로드와 코덱스는 SSH 세션에서, 제미나이는 SSH 세션에 로그인이 없어 데스크톱 세션(예약 작업)에서 띄웠다.

  | 폴더에 둔 것 | 코덱스 | 제미나이 | 클로드 |
  | --- | --- | --- | --- |
  | `AGENTS.md`(지침이 직접 든 것) | 따랐다 | 따랐다 | 해당 없음 |
  | `AGENTS.md`가 `CLAUDE.md`의 하드 링크 | 따랐다 | 따랐다 | 해당 없음 |
  | `AGENTS.md`가 `CLAUDE.md`의 바로가기 | 따랐다 | 따랐다 | 해당 없음 |
  | `AGENTS.md`에 "같은 폴더의 `CLAUDE.md`를 먼저 읽고 따른다"는 글 | **따르지 않았다**(`Blue`만 답함) | 재지 못함 | 해당 없음 |
  | `CLAUDE.md`가 `AGENTS.md`의 하드 링크 | 해당 없음 | 해당 없음 | 따랐다 |
  | `CLAUDE.md`에 `@AGENTS.md` | 해당 없음 | 해당 없음 | 따랐다 |

  - 오멘에서는 `mklink`로 바로가기가 만들어졌다(개발자 모드가 켜진 기기로 보인다). 다른 윈도우에서는 권한이 없어 실패할 수 있어, 앱은 하드 링크로 넘어간다.
  - 클로드의 전역 지침 빼기: `claudeMdExcludes`에 `C:/Users/cheng80/.claude/**`를 주니 전역 `CLAUDE.md`(확인용 한 줄을 잠시 두었다가 지움)를 읽지 않았고, 주지 않으면 읽었다. 방 폴더의 지침은 두 경우 모두 따랐다.
- 재지 않은 것: 이어 가는 대화에서의 반영.

