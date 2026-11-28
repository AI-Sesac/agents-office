#!/bin/zsh
# 이 기기에 op-openpencil 명령과 Claude Code용 스킬을 설치한다. 다시 돌려도 안전하다.
set -e
HERE=${0:A:h}
command -v openpencil >/dev/null 2>&1 || npm i -g @open-pencil/cli
mkdir -p ~/.local/share/openpencil-fonts ~/.local/bin ~/.claude/skills/openpencil
cp $HERE/op.sh $HERE/ttcfaces.mjs ~/.local/share/openpencil-fonts/
chmod +x ~/.local/share/openpencil-fonts/op.sh
ln -sf ~/.local/share/openpencil-fonts/op.sh ~/.local/bin/op-openpencil
cp $HERE/SKILL.md ~/.claude/skills/openpencil/SKILL.md
echo "설치됨: $(command -v op-openpencil || echo '~/.local/bin 이 PATH에 없음')"
