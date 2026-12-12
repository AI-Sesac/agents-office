<p align="center"><img src="docs/배포저장소/assets/icon.png" width="112" alt="Agent Office"></p>

<h1 align="center">Agent Office</h1>

<p align="center"><a href="README.md">English</a> | <b>한국어</b></p>

<p align="center">
  <b>한 번 말하면, 한 AI가 만들고 다른 AI가 검토합니다.</b><br>
  구독 중인 클로드, ChatGPT(코덱스), 제미나이를 한 팀으로 묶는 PC용 앱입니다.
</p>

<p align="center">
  <a href="https://github.com/cheng80/agent-office-releases/releases/latest/download/Agent-Office-mac.dmg"><img src="docs/배포저장소/assets/ko/download-mac.svg" height="48" alt="맥용 받기"></a>
  &nbsp;
  <a href="https://github.com/cheng80/agent-office-releases/releases/latest/download/Agent-Office-windows-setup.exe"><img src="docs/배포저장소/assets/ko/download-windows.svg" height="48" alt="윈도우용 받기"></a>
</p>

<p align="center">설치 방법과 자주 묻는 질문은 <a href="https://github.com/cheng80/agent-office-releases/blob/main/README.ko.md">배포 저장소</a>에 있습니다.</p>

<p align="center"><img src="docs/배포저장소/assets/ko/main.png" alt="팀 방: 클로드가 만들고 코덱스가 검토하며, 오피스에 역할마다 일하는 모습이 보인다"></p>

## 이런 분께 맞습니다

- **AI 구독을 둘 이상 쓰는 분**: 한 AI의 답을 다른 AI 창에 붙여 넣어 확인하고 있다면, 그 일을 앱이 대신합니다.
- **혼자 일하는 분**: 결과를 봐 줄 동료가 없어도, 만든 AI가 아닌 다른 AI가 검토합니다.
- **터미널을 쓰지 않는 분**: 메신저를 쓸 줄 알면 충분합니다. 명령어, 설정 파일, API 키를 다루지 않습니다.
- **코드가 아닌 일도 맡기려는 분**: 글, 기획, 가게 홈페이지도 같은 방식으로 맡깁니다.

구독이 하나여도 처음부터 끝까지 쓸 수 있습니다. 다른 AI의 검토를 받으려면 AI가 둘 이상 있어야 합니다.

## 방 하나에서 일어나는 일

앱을 처음 켜면 나오는 예시 방의 대화입니다.

> **나**: 가게 소개 페이지를 만들어 주세요. 영업시간과 오시는 길도 넣어 주세요.
>
> **팀장 (클로드)**: 만들기는 클로드가, 검토는 코덱스가 맡습니다. 만든 AI와 다른 AI가 살펴봅니다.
>
> **만들기 (클로드)**: 소개, 영업시간, 오시는 길을 넣어 페이지를 만들었습니다.
>
> **검토 (코덱스)**: 두 곳을 고쳐야 합니다. 휴무일이 빠졌고, 휴대폰에서 지도가 화면 밖으로 넘칩니다.
>
> **팀장 (클로드)**: 만들기가 두 곳을 고쳤고, 코덱스가 다시 확인했습니다. 완성했습니다.

사람이 말한 것은 처음 한 번뿐입니다. 만든 AI가 놓친 휴무일과 휴대폰 화면 문제를 다른 AI가 검토에서 잡았습니다.

## 다른 AI에게 검토를 맡기는 이유

AI마다 잘 보는 것이 다릅니다. 만든 AI에게 다시 검토를 시키면 놓친 것을 또 놓치기 쉽습니다.

직접 재 봤습니다. AI에게 가계부 앱을 만들게 하고, 요구사항에 적히지 않은 결함을 추가 시험 8개로 확인했습니다(2026년 11월, 클로드 Opus 5.5와 코덱스 GPT-6.2-Sol). 측정 방법과 전체 결과는 [`docs/교차검토_측정.md`](docs/교차검토_측정.md)에 있습니다.

| 만든 AI | 검토한 AI | 추가 시험 통과 |
| --- | --- | --- |
| 클로드 | 클로드 | 다섯 번 모두 검토 전(3~7개)과 같았습니다 |
| 클로드 | 코덱스 | 다섯 번 모두 3개에서 7개로 올랐습니다 |

검토가 늘 결과를 낫게 하지는 않습니다. 요구사항에 적힌 것은 검토 없이도 지켜졌고, 처음부터 잘 만든 결과물에는 검토가 더할 것이 없었습니다. 그래도 어느 AI가 무엇을 잘 찾는지는 일에 따라 다를 수 있으므로, 여러 AI를 섞어 두면 혼자서는 안 잡히는 것이 잡힙니다.

## 지금 쓰는 방식과 다른 점

| 지금의 불편 | Agent Office |
| --- | --- |
| AI마다 창을 띄우고 같은 설명을 반복합니다 | 방에 한 번 말하면 팀장이 일을 나눠 맡깁니다 |
| 다른 AI에게 보이려면 손으로 복사해 옮깁니다 | 다른 AI가 이어서 검토하고, 찾은 것은 만든 AI가 바로 고칩니다 |
| AI를 엮는 도구는 터미널을 알아야 씁니다 | AI 설치와 로그인도 앱 안에서 버튼으로 합니다 |
| AI를 다른 도구에 연결하면 쓴 만큼 과금이 됩니다 | 이미 내는 구독을 그대로 쓰므로 추가 요금이 없습니다 |
| AI가 알아서 지우고 올릴까 걱정됩니다 | 되돌리기 어려운 일은 승인한 뒤에만 진행합니다 |

## 기능

<table>
  <tr>
    <td width="50%"><img src="docs/배포저장소/assets/ko/roles.png" alt="역할 편집"><br><b>역할</b>: 역할마다 AI, 추론 수준, 모델을 고릅니다.</td>
    <td width="50%"><img src="docs/배포저장소/assets/ko/card.png" alt="확인 카드"><br><b>확인 카드</b>: 되돌리기 어려운 일은 승인을 기다립니다.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/배포저장소/assets/ko/office.png" alt="오피스"><br><b>오피스</b>: 어느 역할이 일하는지, 기다리는지, 쉬는지 보입니다.</td>
    <td width="50%"><img src="docs/배포저장소/assets/ko/ai.png" alt="내 AI"><br><b>내 AI</b>: AI 연결을 앱 안에서 하고, 한도를 얼마나 썼는지 봅니다.</td>
  </tr>
</table>

- **팀**: 팀 방에는 팀장, 설계, 만들기, 검토 역할이 있습니다. 역할마다 맡을 AI는 앱이 추천하고, 언제든 바꿀 수 있습니다.
- **다른 AI의 검토**: AI가 둘 이상이면 만드는 쪽과 검토하는 쪽을 서로 다른 AI로 나눕니다.
- **1:1**: 팀 없이 AI 하나와 대화하다가, 일이 커지면 그 방을 팀으로 키웁니다.
- **확인 카드**: 삭제, 설치, 올리기, 결제처럼 되돌리기 어려운 일은 카드로 먼저 묻고, 승인해야 진행합니다.
- **내 컴퓨터의 폴더**: 방마다 폴더가 하나씩 있고, AI는 그 폴더 안에서 일합니다.
- **파일, 링크, 브라우저**: 파일과 이미지를 끌어다 붙이고, 웹 주소를 넣으면 본문을 읽어 옵니다. AI가 전용 브라우저 창으로 사이트를 열어 확인합니다.
- **그 밖에**: 사용량 보기, 작업 알림, 한국어와 영어 화면, 라이트와 다크 테마, 앱 안의 업데이트.

## 기술 스택

| 무엇 | 쓰는 것 |
| --- | --- |
| 화면 | React 19, TypeScript, Vite |
| 앱과 백엔드 | Tauri 2 (Rust) |
| 저장 | SQLite |
| 오피스 | Three.js |
| AI 연결 | 각 회사의 공식 CLI(Claude Code, Codex CLI, Antigravity CLI)를 앱이 직접 실행합니다. API 키 없이 사용자의 구독으로 돕니다 |
| 시험 | Vitest, Playwright(실제 앱 창), cargo test |

화면과 백엔드는 한 앱 안에서 직접 통신하며, 서버와 포트를 쓰지 않습니다.

## 저장소 구성

```
agents-office/
├─ app/                  앱
│  ├─ src/               화면과 대화 흐름 (React, TypeScript)
│  ├─ src-tauri/         백엔드 (Rust): AI 실행과 멈추기, 저장, 확인 카드
│  ├─ e2e/               실제 앱 창을 띄워 돌리는 시험
│  ├─ measure/           교차 검토 효과 측정
│  └─ scripts/           빌드, 서명, 배포
├─ docs/                 기획, 명세, 로드맵, 배포 문서
├─ design/               화면 시안 (OpenPencil 파일과 PNG)
├─ tools/                시안용 도구
└─ spike/tauri-lab/      기술 스택을 검증한 실험 앱
```

## 개발 환경과 시험

Rust와 Node 22 이상이 필요합니다.

```bash
cd app
npm install
npm run tauri dev              # 개발 모드로 띄우기
npm test                       # 단위 시험
(cd src-tauri && cargo test)   # 백엔드 시험
npm run e2e:build              # 시험용 빌드
npm run e2e                    # 실제 앱 창을 띄워 돌리는 시험
```

실제 앱 시험은 맥에서 돌고, 클로드, 코덱스, 제미나이(`agy`)가 깔려 있고 로그인돼 있어야 합니다. 실제 AI를 부르므로 구독 사용량이 나갑니다. 배포판 빌드와 서명은 [`docs/배포.md`](docs/배포.md)를 봅니다.

## 문서

| 무엇 | 어디 |
| --- | --- |
| 기획 | [`docs/기획서.md`](docs/기획서.md) |
| 구조와 구현 계약 | [`docs/기술명세.md`](docs/기술명세.md) |
| 진행 상황과 다음 할 일 | [`docs/ROADMAP.md`](docs/ROADMAP.md) |
| AI CLI 실측 | [`docs/CLI_FLAGS.md`](docs/CLI_FLAGS.md) |
| 빌드와 배포 | [`docs/배포.md`](docs/배포.md) |
| 판마다 바뀐 것 | [`docs/릴리스/`](docs/릴리스/) |
| 개인정보와 보안 | [`docs/개인정보_및_보안안내.md`](docs/개인정보_및_보안안내.md) |
| AI 세션용 작업 안내 | [`CLAUDE.md`](CLAUDE.md) |

## 고지

- Agent Office는 각 회사의 공식 도구(Claude Code, Codex CLI, Antigravity CLI)를 수정하지 않고 그대로 실행합니다. AI의 로그인과 사용에는 각 서비스의 이용약관이 적용됩니다.
- Agent Office는 Anthropic, OpenAI, Google과 제휴 관계가 없습니다.
