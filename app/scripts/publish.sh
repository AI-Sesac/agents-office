#!/bin/zsh
# 배포 빌드한 파일을 공개 릴리스에 올린다. 규칙은 docs/배포.md "판 규칙".
# 사용: npm run publish -- mac|windows
# 그 판의 릴리스(v<판>)가 없으면 만들고 최신으로 둔다. 이미 올린 파일은 덮어쓰지 않는다. 소스 저장소에 v<판> 태그를 붙인다(올리기는 따로 확인받는다).
setopt err_exit pipe_fail
cd "${0:A:h}/.."
REPO=cheng80/agent-office-releases
WHICH=$1
case $WHICH in
  mac) FILE=src-tauri/target/release-files/Agent-Office-mac.dmg ;;
  windows) FILE=src-tauri/target/release-files/Agent-Office-windows-setup.exe ;;
  *) echo "사용: npm run publish -- mac|windows"; exit 1 ;;
esac
node scripts/version.mjs check $WHICH
V=$(node scripts/version.mjs)
[[ -f $FILE ]] || { echo "실패: $FILE 이 없다. 먼저 npm run release:$( [[ $WHICH == mac ]] && echo macos || echo windows )"; exit 1; }
# 그 파일이 지금 판으로 만든 것인지 본다(이름에 판이 없으므로 원본 이름으로 확인한다).
if [[ $WHICH == mac ]]; then SRC=(src-tauri/target/universal-apple-darwin/release/bundle/dmg/*_${V}_*.dmg(N))
else SRC=(src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*_${V}_*setup.exe(N)); fi
SRC=${SRC[1]}
[[ -n $SRC ]] && cmp -s "$SRC" "$FILE" || { echo "실패: $FILE 이 v$V 로 만든 파일이 아니다. 다시 빌드한다"; exit 1; }
if gh release view v$V --repo $REPO > /dev/null 2>&1; then
  gh release upload v$V "$FILE" --repo $REPO
else
  gh release create v$V "$FILE" --repo $REPO --title "Agent Office v$V" --notes "Agent Office v$V" --latest
fi
git rev-parse -q --verify "refs/tags/v$V" > /dev/null || git tag v$V
echo "올렸다: https://github.com/$REPO/releases/latest/download/${FILE:t}"
