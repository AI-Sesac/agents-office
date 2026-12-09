#!/bin/zsh
# 배포 빌드한 맥과 윈도우 파일을 한 번에 공개 릴리스에 올린다. 규칙은 docs/배포.md "판 규칙".
# 사용: npm run publish   (대표님이 변경 사항을 보고 올리라고 한 뒤에만 돌린다)
# 필요한 것: 지금 판의 설치 파일과 업데이트 서명(npm run release:macos, npm run release:windows), 커밋된 변경 사항 docs/릴리스/v<판>.md.
# 릴리스 v<판>을 만들어 최신으로 두고, 변경 사항을 릴리스 설명으로 쓴다. 소스 저장소에 v<판> 태그를 붙인다(올리기는 따로 확인받는다).
setopt err_exit pipe_fail
cd "${0:A:h}/.."
REPO=cheng80/agent-office-releases
node scripts/version.mjs check mac
node scripts/version.mjs check windows
V=$(node scripts/version.mjs)
NOTES=../docs/릴리스/v$V.md
[[ -f $NOTES ]] || { echo "실패: 변경 사항 $NOTES 가 없다. 쓰고 대표님께 보인 뒤 커밋한다"; exit 1; }
if gh release view v$V --repo $REPO > /dev/null 2>&1; then
  echo "실패: v$V 릴리스가 이미 있다. 맥과 윈도우는 한 번에 올린다. 판을 올린다: npm run version -- patch"; exit 1
fi
MAC=src-tauri/target/release-files/Agent-Office-mac.dmg
WIN=src-tauri/target/release-files/Agent-Office-windows-setup.exe
UPD=src-tauri/target/release-files/Agent-Office-mac.app.tar.gz
JSON=src-tauri/target/release-files/latest.json
# 두 파일이 지금 판으로 만든 것인지 본다(올리는 이름에는 판이 없으므로 원본 이름으로 확인한다).
SRC_MAC=(src-tauri/target/universal-apple-darwin/release/bundle/dmg/*_${V}_*.dmg(N))
SRC_WIN=(src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*_${V}_*setup.exe(N))
for pair in "$MAC:${SRC_MAC[1]}" "$WIN:${SRC_WIN[1]}"; do
  f=${pair%%:*}; src=${pair#*:}
  [[ -f $f && -n $src ]] && cmp -s "$src" "$f" || { echo "실패: $f 이 v$V 로 만든 파일이 아니다. npm run release:macos, npm run release:windows 를 다시 돌린다"; exit 1; }
done
node scripts/update.mjs manifest
gh release create v$V "$MAC" "$WIN" "$UPD" "$JSON" --repo $REPO --title "Agent Office v$V" --notes-file "$NOTES" --latest
git rev-parse -q --verify "refs/tags/v$V" > /dev/null || git tag v$V
echo "올렸다:"
echo "  https://github.com/$REPO/releases/latest/download/${MAC:t}"
echo "  https://github.com/$REPO/releases/latest/download/${WIN:t}"
for attempt in {1..5}; do
  if node scripts/update.mjs check "https://github.com/$REPO/releases/latest/download/latest.json" "$V"; then
    break
  fi
  [[ $attempt -lt 5 ]] || exit 1
  sleep 3
done
