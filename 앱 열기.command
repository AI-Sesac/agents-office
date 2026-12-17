#!/bin/zsh
# 에이전트 오피스을 연다. 빌드한 앱이 없으면 먼저 만든다(1~2분).
cd "$(dirname "$0")/app" || exit 1
APP="src-tauri/target/release/bundle/macos/Agent Office.app"
if [ ! -d "$APP" ]; then
  [ -d node_modules ] || npm install || exit 1
  npm run tauri build -- --bundles app || exit 1
fi
open "$APP"
