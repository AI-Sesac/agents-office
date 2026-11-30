#!/bin/zsh
# 실제 포인터로 파인더의 파일을 앱의 대화 영역에 끌어다 놓는다. 포인터가 2~3초 움직이고 파인더 창이 하나 열렸다 닫힌다.
# 필요한 권한(이것을 돌리는 터미널이나 도구에): 손쉬운 사용, 그리고 Finder와 System Events를 제어하는 자동화.
# npm run e2e 다음에 돌린다("색 묻기" 방이 있어야 한다). 실제 AI는 부르지 않는다.
cd "${0:A:h}/.."
BIN=$PWD/src-tauri/target/debug/agents-office
SOCK=/tmp/tauri-playwright.sock
DIR=/tmp/office-drag; NAME="끌기 시험.png"
[ -x e2e/drag ] || swiftc -O e2e/drag.swift -o e2e/drag || exit 2
rm -rf $DIR; mkdir -p $DIR
SRC=(e2e/.data/rooms/*/첨부/빨간\ 그림.png(N))
cp "$SRC[1]" "$DIR/$NAME" 2>/dev/null || { echo "먼저 npm run e2e 를 돌린다"; exit 2; }
osa() { perl -e 'alarm 40; exec @ARGV' osascript -e "with timeout of 30 seconds" -e "$1" -e "end timeout"; }
ev() { node e2e/eval.mjs "$1"; }
finish() { osa 'tell application "Finder" to close (every Finder window whose name is "office-drag")' >/dev/null 2>&1; kill $APP 2>/dev/null; wait $APP 2>/dev/null; rm -rf $DIR; }

pkill -f "^$BIN$" 2>/dev/null; rm -f $SOCK
env OFFICE_DATA_DIR=$PWD/e2e/.data $BIN > e2e/app.log 2>&1 &
APP=$!
for i in {1..100}; do [ -S $SOCK ] && break; sleep 0.3; done
sleep 1
ev "([...document.querySelectorAll('#rooms .room')].find((el) => el.querySelector('b').textContent === '색 묻기').click(), 'opened')"

# 파인더 창을 화면 왼쪽 위에 목록 보기로 띄운다. 창이 좁으면 파일 목록 칸이 접히므로 넉넉하게 둔다.
osa "tell application \"Finder\"
  activate
  set w to make new Finder window to (POSIX file \"$DIR\" as alias)
  set current view of w to list view
  set bounds of w to {0, 60, 900, 520}
end tell" >/dev/null || { echo "파인더 창을 열지 못했다(자동화 권한?)"; finish; exit 2; }
sleep 1.5
# 파일 이름 글자의 자리를 손쉬운 사용으로 읽는다. 그 글자를 잡고 끈다.
# 목록 보기의 구조: 창 > 나눔 칸 > 나눔 칸 > 스크롤 > 목록 > 줄(첫 줄은 머리글) > 칸 > 글자 칸.
# 창 안의 모든 것을 훑으면 너무 느려서(요소마다 0.3초) 자리를 바로 짚는다.
SRC=$(osa 'tell application "System Events" to tell process "Finder"
  set o to outline 1 of scroll area 1 of splitter group 1 of splitter group 1 of (first window whose name is "office-drag")
  repeat with r in rows of o
    try
      set f to text field 1 of UI element 1 of r
      if (value of f as text) contains "png" then return {position of f, size of f}
    end try
  end repeat
  return "없음"
end tell' 2>&1)
echo "파일 이름의 자리: $SRC"
read FX FY FW FH <<< $(echo $SRC | tr -d ' ' | tr ',' ' ')
[ -n "$FH" ] || { echo "파인더에서 파일을 찾지 못했다"; finish; exit 2; }
GEO=$(osa 'tell application "System Events" to tell process "agents-office" to get {position, size} of window 1' 2>&1)
echo "앱 창: $GEO"
read WX WY WW WH <<< $(echo $GEO | tr -d ' ' | tr ',' ' ')
[ -n "$WH" ] || { echo "앱 창의 자리를 읽지 못했다(손쉬운 사용 권한?)"; finish; exit 2; }
SX=$((FX + FW / 2)); SY=$((FY + FH / 2))
# 파인더 창이 가리지 않는 대화 영역(앱 창의 오른쪽, 역할 칸 바로 왼쪽)에 놓는다.
DX=$((WX + WW - 340 - 120)); DY=$((WY + WH / 2))
[ $DX -gt 920 ] || { echo "앱 창이 파인더 창에 가려 있다. 앱 창을 오른쪽으로 옮기고 다시 돌린다"; finish; exit 2; }
echo "끌기: ($SX,$SY) → ($DX,$DY)"
e2e/drag $SX $SY $DX $DY
sleep 1.5
RESULT=$(ev "JSON.stringify([...document.querySelectorAll('#chips .chip b')].map((b) => b.textContent.normalize('NFC')))")
echo "칩: $RESULT"
finish
echo "$RESULT" | grep -q "끌기 시험.png" && { echo "통과: 실제로 끌어다 놓은 파일이 칩으로 붙었다"; exit 0; }
echo "실패: 칩이 붙지 않았다"; exit 1
