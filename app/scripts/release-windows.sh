#!/bin/zsh
# 윈도우용 설치 파일을 이 맥에서 크로스 빌드하고 업데이트 서명을 만든다. (docs/배포.md)
# 사용: npm run release:windows
# 필요한 것(한 번만): rustup target add x86_64-pc-windows-msvc, cargo install --locked cargo-xwin, brew install llvm lld nsis
setopt err_exit
cd "${0:A:h}/.."
# makensis는 UTF-8 로캘이 없으면 무엇을 받든 std::bad_alloc으로 죽는다(2026-11-30 확인).
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
export PATH=/opt/homebrew/opt/llvm/bin:$PATH
# 판 규칙(docs/배포.md): 판이 서로 같고, 커밋하지 않은 변경이 없고, 이 판의 윈도우 파일을 아직 올리지 않았다.
node scripts/version.mjs check windows
# 예전 이름의 설치 파일이 남지 않게 비우고 만든다.
rm -rf src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis
npm run tauri build -- --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis
ls -la src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*setup.exe
# 받는 주소가 판마다 바뀌지 않게 판이 없는 이름으로도 둔다. 릴리스에는 이 파일을 올린다.
mkdir -p src-tauri/target/release-files
cp src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*setup.exe src-tauri/target/release-files/Agent-Office-windows-setup.exe
node scripts/update.mjs sign windows
echo "올릴 파일: src-tauri/target/release-files/Agent-Office-windows-setup.exe"
