#!/bin/zsh
# 화면 시안을 다시 만든다: screens.py -> agents-office-pc.fig -> PNG 6장.
# op-openpencil(한글 글꼴을 미리 올리는 OpenPencil CLI 래퍼)이 필요하다.
set -e
cd "${0:A:h}"
# 설치된 명령이 없으면 저장소에 든 래퍼를 쓴다.
command -v op-openpencil >/dev/null 2>&1 || op-openpencil() { ../tools/op-openpencil/op.sh "$@"; }
TMP=$(mktemp -d)
echo '<body></body>' > $TMP/blank.html
python3 screens.py $TMP
rm -f agents-office-pc.fig *.png
op-openpencil import $TMP/blank.html -o agents-office-pc.fig >/dev/null
for f in $TMP/v3_*.json; do op-openpencil tool call render agents-office-pc.fig --args-file $f -w >/dev/null; done
op-openpencil tree agents-office-pc.fig | grep '^  \[' | while read -r line; do
  id=$(echo "$line" | sed -E 's/.*\(([0-9:]+)\)$/\1/')
  case "$line" in
    *'"01 '*) n=01-대화;; *'"02 '*) n=02-방만들기;; *'"03 '*) n=03-역할바꾸기;;
    *'"04 '*) n=04-AI연결;; *'"05 '*) n=05-파일고르기;; *'"06 '*) n=06-파일놓기;; *) continue;;
  esac
  op-openpencil export agents-office-pc.fig -o $n.png --node "$id" -s 1 >/dev/null
done
rm -rf $TMP
ls *.png
