#!/bin/zsh
# 실제 앱을 띄우고 시험 파일 하나를 돌린 뒤 끈다. 사용: e2e/run.sh [시험파일] [앱 실행 앞에 붙일 env ...]
cd "${0:A:h}/.."
SPEC=${1:-app.spec.mjs}; shift 2>/dev/null
SOCK=/tmp/tauri-playwright.sock
pkill -f "target/debug/tauri-lab" 2>/dev/null; rm -f $SOCK
"$@" ./src-tauri/target/debug/tauri-lab > e2e/app.log 2>&1 &
until [ -S $SOCK ]; do sleep 0.3; done
LAB_SPEC=$SPEC npx playwright test -c e2e/playwright.config.mjs; CODE=$?
pkill -f "target/debug/tauri-lab" 2>/dev/null
exit $CODE
