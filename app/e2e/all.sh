#!/bin/zsh
# 실제 앱 시험 전체. 빈 자료에서 시작해 뒤쪽 창구, 방, 대화, 재시작 후 유지, 로그인 안 된 상태를 차례로 본다.
# chat, flow, persist, en-ai는 실제 AI를 부른다(모두 가벼운 모델과 낮은 추론 수준, 열댓 번). 구독 사용량이 조금 나간다.
cd "${0:A:h}/.."
rm -rf e2e/.data
for spec in backend.spec.mjs occlusion.spec.mjs tour-empty.spec.mjs rooms.spec.mjs tour.spec.mjs help.spec.mjs fail.spec.mjs theme.spec.mjs settings.spec.mjs panes.spec.mjs usage.spec.mjs skills.spec.mjs chat.spec.mjs solo.spec.mjs blocked.spec.mjs background.spec.mjs flow.spec.mjs plan.spec.mjs build.spec.mjs roles.spec.mjs newroom.spec.mjs attach.spec.mjs confirm.spec.mjs terminal.spec.mjs manage.spec.mjs reply.spec.mjs chatview.spec.mjs office.spec.mjs persist.spec.mjs en.spec.mjs en-restart.spec.mjs en-ai.spec.mjs; do
  e2e/run.sh $spec || exit 1
done
OFFICE_SCREEN_LANG=ko e2e/run.sh en.spec.mjs || exit 1
# 두 언어 화면의 드문 상태(오류, 계정, 업데이트). 자료를 따로 두고 가짜 AI만 쓴다. 환경은 run.sh가 맞춘다.
for spec in en-states.spec.mjs en-states-accounts.spec.mjs en-states-update.spec.mjs; do
  e2e/run.sh $spec || exit 1
  OFFICE_SCREEN_LANG=ko e2e/run.sh $spec || exit 1
done
# 가짜 클로드와 코덱스로 로그인 필요 상태, 브라우저 대체 주소와 실패 안내를 확인한다.
e2e/run.sh login.spec.mjs env FAKE_CLAUDE_NO_LOGIN=1 PATH=$PWD/e2e/fake-claude:$PATH OFFICE_NO_PATHFIX=1 || exit 1
# 제미나이 로그인: 로그인 주소를 내고 인증 코드를 받는 가짜 agy를 PATH 맨 앞에 둔다. 브라우저는 열지 않는다.
e2e/run.sh gemini-login.spec.mjs env PATH=$PWD/e2e/fake:$PATH OFFICE_NO_PATHFIX=1 || exit 1
# 세 AI 로그아웃과 재로그인. run.sh가 가짜 CLI와 별도 자료 폴더를 지정한다.
e2e/run.sh logout.spec.mjs || exit 1
# 세 AI CLI 버전 확인과 업데이트. run.sh가 가짜 CLI와 별도 자료 폴더를 지정한다.
e2e/run.sh cli-update.spec.mjs || exit 1
# 관리에는 연결됨인데 대화는 로그인 실패: 상태 확인만 통과하는 가짜 claude를 PATH 맨 앞에 둔다.
e2e/run.sh auth-fail.spec.mjs env PATH=$PWD/e2e/fake-claude:$PATH OFFICE_NO_PATHFIX=1 || exit 1
# 여러 방이 함께 도는 것: 몇 초 걸려 답하는 가짜 claude를 PATH 맨 앞에 둔다. AI를 부르지 않는다.
e2e/run.sh others.spec.mjs env PATH=$PWD/e2e/fake-slow:$PATH OFFICE_NO_PATHFIX=1 || exit 1
e2e/run.sh notify.spec.mjs env PATH=$PWD/e2e/fake-slow:$PATH OFFICE_NO_PATHFIX=1 || exit 1
e2e/run.sh queue.spec.mjs env PATH=$PWD/e2e/fake-slow:$PATH OFFICE_NO_PATHFIX=1 || exit 1
# 프로젝트의 지침 파일 맞추기: 같은 가짜 claude로, 답을 1초 만에 받는다. AI를 부르지 않는다.
e2e/run.sh rules.spec.mjs env FAKE_SLOW=1 PATH=$PWD/e2e/fake-slow:$PATH OFFICE_NO_PATHFIX=1 || exit 1
e2e/run.sh cut.spec.mjs env PATH=$PWD/e2e/fake-cut:$PATH OFFICE_NO_PATHFIX=1 || exit 1
e2e/run.sh update.spec.mjs env OFFICE_UPDATE_URL=http://127.0.0.1:8765/latest.json PATH=$PWD/e2e/fake-slow:$PWD/e2e/fake:$PATH OFFICE_NO_PATHFIX=1 || exit 1
e2e/run.sh browser.spec.mjs || exit 1
# 검토의 두 칸: 일부러 문제를 남기는 가짜 codex가 만들기를 맡는다. 팀장과 검토는 실제 클로드다(네 번 안팎).
e2e/run.sh review.spec.mjs env PATH=$PWD/e2e/fake-codex:$PATH OFFICE_NO_PATHFIX=1 || exit 1
e2e/run.sh change.spec.mjs env PATH=$PWD/e2e/fake-slow-codex:$PATH OFFICE_NO_PATHFIX=1 || exit 1
# 아이콘으로 띄운 것과 같은 최소 환경에서 AI를 찾는지 본다.
e2e/run.sh path.spec.mjs env -i HOME=$HOME PATH=/usr/bin:/bin || exit 1
# CLI를 따로 설치하지 않은 사람처럼: 로그인 셸에 묻지 않고 공식 앱 안의 CLI만으로.
e2e/run.sh bundled.spec.mjs env -i HOME=$HOME USER=$USER PATH=/usr/bin:/bin OFFICE_NO_PATHFIX=1 || exit 1
# 클로드가 어디에도 없는 사람처럼: 홈을 빈 폴더로 바꾼다.
mkdir -p e2e/.data/nohome
e2e/run.sh missing.spec.mjs env -i HOME=$PWD/e2e/.data/nohome USER=$USER PATH=/usr/bin:/bin OFFICE_NO_PATHFIX=1 || exit 1
