#!/bin/zsh
# 실제 앱 시험 전체. 빈 자료에서 시작해 뒤쪽 창구, 방, 대화, 재시작 후 유지, 로그인 안 된 상태를 차례로 본다.
# chat, flow, persist는 실제 AI를 부른다(모두 생각 깊이 "빠르게", 열댓 번). 구독 사용량이 조금 나간다.
cd "${0:A:h}/.."
rm -rf e2e/.data
for spec in backend.spec.mjs rooms.spec.mjs chat.spec.mjs flow.spec.mjs roles.spec.mjs attach.spec.mjs confirm.spec.mjs persist.spec.mjs; do
  e2e/run.sh $spec || exit 1
done
# 로그인한 적 없는 빈 설정 폴더로 띄운다. AI를 부르지 못하므로 사용량이 나가지 않는다.
mkdir -p e2e/.data/nologin
e2e/run.sh login.spec.mjs env CLAUDE_CONFIG_DIR=$PWD/e2e/.data/nologin || exit 1
# 아이콘으로 띄운 것과 같은 최소 환경에서 AI를 찾는지 본다.
e2e/run.sh path.spec.mjs env -i HOME=$HOME PATH=/usr/bin:/bin || exit 1
