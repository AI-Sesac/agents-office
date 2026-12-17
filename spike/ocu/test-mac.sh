#!/bin/zsh
# app에서 npm run e2e:build 뒤 실행한다. direct, visual, selection, drag 외에는 실제 AI를 쓴다.
set -eu
cd "${0:A:h}"
app="${PWD:h:h}/app"
unset OFFICE_OCU_DIRECT OFFICE_OCU_VISUAL OFFICE_OCU_GESTURE OFFICE_OCU_MAC_DRAG
case "${1:-direct}" in
  drag) export OFFICE_OCU_MAC_DRAG=1 OFFICE_OCU_GESTURE=1 OFFICE_OCU_VISUAL=1 OFFICE_OCU_DIRECT=1 OFFICE_OCU_AI=claude ;;
  selection) export OFFICE_OCU_GESTURE=1 OFFICE_OCU_VISUAL=1 OFFICE_OCU_DIRECT=1 OFFICE_OCU_AI=claude ;;
  selection-claude) export OFFICE_OCU_GESTURE=1 OFFICE_OCU_VISUAL=1 OFFICE_OCU_AI=claude ;;
  visual) export OFFICE_OCU_VISUAL=1 OFFICE_OCU_DIRECT=1 OFFICE_OCU_AI=claude ;;
  team-visual) export OFFICE_OCU_VISUAL=1 OFFICE_OCU_AI=team-visual ;;
  team-drag) export OFFICE_OCU_MAC_DRAG=1 OFFICE_OCU_GESTURE=1 OFFICE_OCU_VISUAL=1 OFFICE_OCU_AI=team-visual ;;
  visual-codex) export OFFICE_OCU_VISUAL=1 OFFICE_OCU_AI=codex ;;
  direct) export OFFICE_OCU_DIRECT=1 OFFICE_OCU_AI=claude ;;
  claude|codex|gemini|team|team-save) export OFFICE_OCU_AI=$1 ;;
  *) exit 2 ;;
esac
target="$app/src-tauri/target"
[[ -x $target/debug/agents-office ]] || exit 2
(cd "$app"; node scripts/ocu.mjs mac "${@:2}")
mkdir -p "$target/debug/ocu"
cp "$target/ocu/mac.zip" "$target/debug/ocu/"
cargo build --manifest-path fixture/Cargo.toml --target-dir fixture/target
dir=$(mktemp -d /private/tmp/office-ocu.XXXXXXXX)
cd "$dir"
bundle=OfficeOCUProbe.app/Contents
mkdir -p "$bundle/MacOS"
cp "$OLDPWD/fixture/target/debug/OfficeOCUProbe" "$bundle/MacOS/"
plutil -create xml1 "$bundle/Info.plist"
for key in CFBundleName CFBundleExecutable; do
  plutil -insert "$key" -string OfficeOCUProbe "$bundle/Info.plist"
done
plutil -insert CFBundlePackageType -string APPL "$bundle/Info.plist"
plutil -insert CFBundleIdentifier -string local.office.ocuprobe "$bundle/Info.plist"
codesign -s - --force OfficeOCUProbe.app
"$bundle/MacOS/OfficeOCUProbe" &
probe=$!
trap 'kill "$probe" 2>/dev/null || true; wait "$probe" 2>/dev/null || true; rm -rf -- "$dir"' EXIT
export OFFICE_OCU_PROBE_DIR=$dir OFFICE_OCU_TEST_PID=$probe OFFICE_E2E_DATA_DIR="$dir/data"
for n in {1..100}; do
  [[ -s A.state && -s B.state ]] && break
  sleep 0.1
done
[[ -s A.state && -s B.state ]]
cd "$app"
zsh e2e/run.sh ocu.spec.mjs
