#!/bin/zsh
# op-openpencil: headless OpenPencil CLI with macOS system fonts (incl. Korean Apple SD Gothic Neo .ttc, split in memory).
# Usage: op-openpencil <openpencil args...>   e.g.  op-openpencil export file.fig -o out.png -s 2
# Env: OP_FONT_FILES (colon list of .ttf/.otf/.ttc), OP_FONT_DEBUG=1 (print registered faces), OP_CORE_TEXT (override core module path)
HERE=${0:A:h}
if ! command -v openpencil >/dev/null 2>&1; then
  for d in ~/.local/share/fnm/aliases/default/bin /opt/homebrew/bin /usr/local/bin; do
    [[ -x $d/openpencil ]] && { export PATH=$d:$PATH; break; }
  done
fi
command -v openpencil >/dev/null 2>&1 || { echo "op-openpencil: openpencil CLI not found (npm i -g @open-pencil/cli)" >&2; exit 127; }
export PATH=${$(command -v openpencil):h}:$PATH   # fnm bin dir: use the node that owns this openpencil
export OP_FONT_FILES=${OP_FONT_FILES:-/System/Library/Fonts/AppleSDGothicNeo.ttc:/System/Library/Fonts/Supplemental/AppleGothic.ttf:/System/Library/Fonts/Supplemental/AppleMyungjo.ttf}
export NODE_OPTIONS="--import=$HERE/ttcfaces.mjs ${NODE_OPTIONS:-}"
exec openpencil "$@"
