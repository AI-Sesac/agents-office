#!/bin/zsh
# 실제 앱을 띄우고 시험 파일 하나를 돌린 뒤 끈다. 사용: e2e/run.sh [시험파일] [앱 실행 앞에 붙일 env ...]
# 앱의 자료는 e2e/.data에 둔다. 실제 자료와 문서 폴더를 건드리지 않는다.
cd "${0:A:h}/.."
SPEC=${1:-rooms.spec.mjs}; shift 2>/dev/null
SOCK=/tmp/tauri-playwright.sock
BIN=$PWD/src-tauri/target/debug/agents-office
[ -x $BIN ] || { echo "시험용 빌드가 없다: npm run e2e:build"; exit 2; }
pkill -f "^$BIN$" 2>/dev/null; rm -f $SOCK
# 자료 폴더는 맨 뒤에서 넣는다. 앞의 env -i 가 지우지 못하게.
"$@" env OFFICE_DATA_DIR=$PWD/e2e/.data $BIN > e2e/app.log 2>&1 &
APP=$!
for i in {1..100}; do [ -S $SOCK ] && break; sleep 0.3; done
[ -S $SOCK ] || { echo "앱이 뜨지 않았다"; cat e2e/app.log; kill $APP 2>/dev/null; exit 2; }
OFFICE_SPEC=$SPEC npx playwright test -c e2e/playwright.config.mjs; CODE=$?
kill $APP 2>/dev/null; wait $APP 2>/dev/null
exit $CODE
