#!/bin/zsh
# 실제 앱 시험 전체. 빈 자료에서 시작해 뒤쪽 창구, 방, 재시작 후 저장 유지를 차례로 본다.
cd "${0:A:h}/.."
rm -rf e2e/.data
for spec in backend.spec.mjs rooms.spec.mjs persist.spec.mjs; do
  e2e/run.sh $spec || exit 1
done
