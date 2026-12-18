#!/bin/zsh
# 실제 앱을 띄우고 시험 파일 하나를 돌린 뒤 끈다. 사용: e2e/run.sh [시험파일] [앱 실행 앞에 붙일 env ...]
# 앱의 자료는 e2e/.data에 둔다. 실제 자료와 문서 폴더를 건드리지 않는다.
cd "${0:A:h}/.."
SPEC=${1:-rooms.spec.mjs}; shift 2>/dev/null
SOCK=/tmp/tauri-playwright.sock
BIN=$PWD/src-tauri/target/debug/agents-office
[ -x $BIN ] || { echo "시험용 빌드가 없다: npm run e2e:build"; exit 2; }
DATA_DIR=${OFFICE_E2E_DATA_DIR:-$PWD/e2e/.data}
LOG=e2e/app.log
if [[ $SPEC == occlusion.spec.mjs ]]; then
  OCCLUSION_TMP=$(mktemp -d /private/tmp/office-occlusion-e2e.XXXXXX) || exit 2
  trap 'rm -rf -- "$OCCLUSION_TMP"' EXIT
  DATA_DIR=$OCCLUSION_TMP/data
  set -- env PATH="$PWD/e2e/fake-readme:/usr/bin:/bin:/usr/sbin:/sbin" OFFICE_NO_PATHFIX=1
fi
if [[ $SPEC == en-states*.spec.mjs ]]; then
  STATES_TMP=$(mktemp -d /private/tmp/office-en-states.XXXXXX) || exit 2
  trap 'rm -rf -- "$STATES_TMP"' EXIT
  DATA_DIR=$STATES_TMP/data
  export OFFICE_E2E_DATA_DIR=$DATA_DIR
  mkdir -p "$DATA_DIR"
  if [[ $SPEC == en-states-accounts.spec.mjs ]]; then
    mkdir -p "$STATES_TMP/home"
    ln -s "$PWD/e2e/fake-claude/codex" "$STATES_TMP/codex"
    : > "$DATA_DIR/fake-agy-ineligible"
    set -- env -i HOME="$STATES_TMP/home" USER="$USER" PATH="$STATES_TMP:$PWD/e2e/fake:/usr/bin:/bin" \
      FAKE_CODEX_NO_LOGIN=1 OFFICE_NO_PATHFIX=1
  elif [[ $SPEC == en-states-update.spec.mjs ]]; then
    set -- env PATH="$PWD/e2e/fake-readme:/usr/bin:/bin:/usr/sbin:/sbin" OFFICE_NO_PATHFIX=1 \
      OFFICE_UPDATE_URL=http://127.0.0.1:8765/latest.json
  fi
fi
if [[ $SPEC == settings.spec.mjs || $SPEC == en-states.spec.mjs ]]; then
  mkdir -p "$DATA_DIR"
  SETTINGS_TMP=$(mktemp -d "$DATA_DIR/mcp.XXXXXX") || exit 2
  if [[ $SPEC == settings.spec.mjs ]]; then
    trap 'rm -rf -- "$SETTINGS_TMP"' EXIT
  fi
  mkdir -p "$SETTINGS_TMP/claude" "$SETTINGS_TMP/codex"
  printf '%s\n' '{"mcpServers":{"office-test-claude":{"command":"true"}}}' > "$SETTINGS_TMP/claude/.claude.json"
  printf '%s\n' '[mcp_servers.office-test-codex]' 'command = "true"' > "$SETTINGS_TMP/codex/config.toml"
  printf '%s\n' '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"true"}]}]}}' > "$SETTINGS_TMP/codex/hooks.json"
  printf '\n[hooks.state."%s"]\ntrusted_hash = "sha256:0"\n' "$SETTINGS_TMP/codex/hooks.json:stop:0:0" >> "$SETTINGS_TMP/codex/config.toml"
  MANIFEST=$SETTINGS_TMP/codex/plugins/cache/office-market/office-plugin/1/.codex-plugin
  mkdir -p "$MANIFEST"
  printf '%s\n' '{"mcpServers":{"office-test-plugin":{"command":"true"}}}' > "$MANIFEST/plugin.json"
  if [[ $SPEC == en-states.spec.mjs ]]; then
    printf '%s\n' auth > "$SETTINGS_TMP/codex/office-e2e-mcp"
    printf '%s\n' '[{"name":"office-test-claude","source":"user","status":"failed"},{"name":"claude.ai Office Test","source":"claudeai","status":"needs-auth"}]' \
      > "$SETTINGS_TMP/claude/office-e2e-mcp-status"
  fi
  export OFFICE_E2E_CODEX_HOME=$SETTINGS_TMP/codex
  export OFFICE_E2E_CLAUDE_HOME=$SETTINGS_TMP/claude
  set -- "$@" env CLAUDE_CONFIG_DIR="$SETTINGS_TMP/claude" CODEX_HOME="$SETTINGS_TMP/codex" PATH="$PWD/e2e/fake-mcp:$PWD/e2e/fake-cut:$PWD/e2e/fake:$PATH" OFFICE_NO_PATHFIX=1
fi
if [[ $SPEC == perf.spec.mjs ]]; then
  PERF_TMP=$(mktemp -d /private/tmp/office-perf-e2e.XXXXXX) || exit 2
  trap 'rm -rf -- "$PERF_TMP"' EXIT
  DATA_DIR=$PERF_TMP/data
  set -- "$@" env PATH="$PWD/e2e/fake-stream:$PWD/e2e/fake:$PATH" OFFICE_NO_PATHFIX=1
fi
if [[ $SPEC == browser.spec.mjs || $SPEC == codex-browser.spec.mjs ]]; then
  BROWSER_TMP=$(mktemp -d /private/tmp/office-browser-e2e.XXXXXX) || exit 2
  trap 'rm -rf -- "$BROWSER_TMP"' EXIT
  DATA_DIR=$BROWSER_TMP/data
  if [[ $SPEC == browser.spec.mjs ]]; then
    export OFFICE_BROWSER_E2E_DATA=$DATA_DIR
    set -- env PATH="$PWD/e2e/fake-browser:$PWD/e2e/fake-claude:$PWD/e2e/fake:$PATH" OFFICE_NO_PATHFIX=1
  else
    export OFFICE_E2E_DATA_DIR=$DATA_DIR
  fi
fi
if [[ $SPEC == logout.spec.mjs || $SPEC == cli-update.spec.mjs ]]; then
  if [[ -e $SOCK ]] && lsof -t "$SOCK" >/dev/null 2>&1 || pgrep -f "^$BIN$" >/dev/null; then
    echo "다른 앱 시험이 실행 중이다."
    exit 2
  fi
  ISOLATED=${SPEC%.spec.mjs}
  ISOLATED_TMP=$(mktemp -d "/private/tmp/office-$ISOLATED-e2e.XXXXXX") || exit 2
  trap 'if [[ -n $APP ]]; then kill "$APP" 2>/dev/null; wait "$APP" 2>/dev/null; fi; rm -rf -- "$ISOLATED_TMP"' EXIT
  DATA_DIR=$ISOLATED_TMP/data
  LOG=$ISOLATED_TMP/app.log
  mkdir -p "$DATA_DIR" "$ISOLATED_TMP/home" || exit 2
  for cli in claude codex agy; do
    [[ -x $PWD/e2e/fake-$ISOLATED/$cli ]] || exit 2
  done
  export OFFICE_E2E_DATA_DIR=$DATA_DIR
  ROOT_VAR=OFFICE_LOGOUT_E2E_ROOT
  [[ $ISOLATED == cli-update ]] && ROOT_VAR=OFFICE_CLI_UPDATE_E2E_ROOT
  export "$ROOT_VAR=$ISOLATED_TMP"
  set -- env -i HOME="$ISOLATED_TMP/home" USER="$USER" PATH="$PWD/e2e/fake-$ISOLATED:/usr/bin:/bin" \
    "$ROOT_VAR=$ISOLATED_TMP" OFFICE_NO_PATHFIX=1
elif [[ $SPEC == readme-shot.spec.mjs ]]; then
  if [[ -e $SOCK ]] && lsof -t "$SOCK" >/dev/null 2>&1 || pgrep -f "^$BIN$" >/dev/null; then
    echo "다른 앱 시험이 실행 중이다."
    exit 2
  fi
  README_TMP=$(mktemp -d /private/tmp/office-readme-shot.XXXXXX) || exit 2
  trap 'if [[ -n $APP ]]; then kill "$APP" 2>/dev/null; wait "$APP" 2>/dev/null; fi; rm -rf -- "$README_TMP"' EXIT
  DATA_DIR=$README_TMP/data
  LOG=$README_TMP/app.log
  export OFFICE_E2E_DATA_DIR=$DATA_DIR
  for cli in claude codex agy; do
    [[ -x $PWD/e2e/fake-readme/$cli ]] || exit 2
  done
  set -- env -u OFFICE_E2E_CLAUDE_HOME -u OFFICE_E2E_CODEX_HOME \
    PATH="$PWD/e2e/fake-readme:/usr/bin:/bin:/usr/sbin:/sbin" OFFICE_NO_PATHFIX=1
else
  pkill -f "^$BIN$" 2>/dev/null
fi
rm -f $SOCK
# 자료 폴더는 맨 뒤에서 넣는다. 앞의 env -i 가 지우지 못하게.
"$@" env OFFICE_DATA_DIR=$DATA_DIR $BIN > "$LOG" 2>&1 &
APP=$!
for i in {1..100}; do [ -S $SOCK ] && break; sleep 0.3; done
[ -S $SOCK ] || { echo "앱이 뜨지 않았다"; cat "$LOG"; kill $APP 2>/dev/null; exit 2; }
OFFICE_SPEC=$SPEC npx playwright test -c e2e/playwright.config.mjs; CODE=$?
kill $APP 2>/dev/null; wait $APP 2>/dev/null
APP=
exit $CODE
