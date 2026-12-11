#!/bin/zsh
# 배포용 맥 앱을 만든다: universal 빌드, Developer ID 서명, 공증, 스테이플, 검증, 업데이트 묶음 서명. (docs/배포.md)
# 사용: npm run release:macos
#   APPLE_SIGNING_IDENTITY  서명 인증서의 SHA-1. 없으면 키체인의 Developer ID Application을 찾는다.
#   NOTARY_PROFILE          notarytool 자격 증명 프로파일 이름(기본 tinyfarm). 없거나 쓸 수 없으면 공증을 건너뛴다.
setopt err_exit pipe_fail
cd "${0:A:h}/.."
OUT=src-tauri/target/universal-apple-darwin/release/bundle
LOG=src-tauri/target/release-macos.log
mkdir -p src-tauri/target
exec > >(tee "$LOG") 2>&1

# 1. 서명 인증서. 이름이 같은 인증서가 여럿이면 codesign이 ambiguous로 실패하므로 해시로 준다.
if [[ -z $APPLE_SIGNING_IDENTITY ]]; then
  APPLE_SIGNING_IDENTITY=$(security find-identity -v -p codesigning | awk '/"Developer ID Application:/{print $2; exit}')
fi
[[ -n $APPLE_SIGNING_IDENTITY ]] || { echo "실패: Developer ID Application 인증서가 없다"; exit 1; }
export APPLE_SIGNING_IDENTITY
echo "서명: $(security find-identity -v -p codesigning | grep $APPLE_SIGNING_IDENTITY | sed 's/.*"\(.*\)"/\1/')"
PROFILE=${NOTARY_PROFILE:-tinyfarm}
# 0. 판 규칙(docs/배포.md): 판이 서로 같고, 커밋하지 않은 변경이 없고, 이 판의 맥 파일을 아직 올리지 않았다.
node scripts/version.mjs check mac

# 2. 빌드. Tauri가 빌드하면서 Hardened Runtime으로 서명한다. 시험용 통로(--features e2e)는 넣지 않는다.
rm -rf $OUT
npm run tauri build -- --target universal-apple-darwin --bundles app,dmg
APP=$(ls -d $OUT/macos/*.app)
DMG=$(ls $OUT/dmg/*.dmg)
BIN="$APP/Contents/MacOS/agents-office"

# 3. 검증: 서명, 식별 조건, 아키텍처, 시험용 통로가 없는지.
codesign --verify --deep --strict "$APP"
codesign -dvvv "$APP" 2>&1 | grep -E "^Authority=Developer ID|flags=.*runtime" | head -2
if codesign -d --requirements - "$APP" 2>&1 | grep -q cdhash; then echo "실패: 식별 조건이 cdhash로 굳었다(서명 안 됨)"; exit 1; fi
echo "OK: 인증서 기반 식별 조건이다"
[[ $(lipo -archs "$BIN") == *x86_64*arm64* || $(lipo -archs "$BIN") == *arm64*x86_64* ]] || { echo "실패: universal이 아니다: $(lipo -archs "$BIN")"; exit 1; }
echo "OK: universal ($(lipo -archs "$BIN"))"
if strings "$BIN" | grep -E "tauri-playwright|OFFICE_UPDATE_URL|_setWindowOcclusionDetectionEnabled:" > /dev/null; then echo "실패: 시험용 통로가 들어 있다"; exit 1; fi
echo "OK: 시험용 통로가 없다"

# 4. 공증. dmg를 내면 안의 앱도 함께 공증된다. 표는 dmg와 앱 양쪽에 붙인다.
if ! xcrun notarytool history --keychain-profile "$PROFILE" > /dev/null 2>&1; then
  echo "공증 생략: 프로파일 $PROFILE 을 쓸 수 없다"
  xcrun notarytool history --keychain-profile "$PROFILE" 2>&1 | head -2 || true
  exit 3
fi
RES=$(xcrun notarytool submit "$DMG" --keychain-profile "$PROFILE" --wait 2>&1); echo "$RES"
if ! grep -q "status: Accepted" <<< "$RES"; then
  ID=$(awk '/^  id:/{print $2; exit}' <<< "$RES")
  echo "실패: 공증 거절. 원인: xcrun notarytool log $ID --keychain-profile $PROFILE"
  exit 1
fi
xcrun stapler staple "$DMG"
xcrun stapler staple "$APP"
spctl --assess --type execute --verbose=2 "$APP"
spctl --assess --type open --context context:primary-signature --verbose=2 "$DMG"
# 릴리스에는 판이 없는 이름의 DMG와 업데이트 묶음을 올린다.
mkdir -p src-tauri/target/release-files
cp "$DMG" src-tauri/target/release-files/Agent-Office-mac.dmg
UPD=src-tauri/target/release-files/Agent-Office-mac.app.tar.gz
COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata -czf "$UPD" -C "$OUT/macos" "${APP:t}"
(
  T=$(mktemp -d)
  trap 'rm -rf -- "$T"' EXIT
  tar -xzf "$UPD" -C "$T"
  [[ "$(ls -A "$T")" == "Agent Office.app" && -d "$T/Agent Office.app" ]] || { echo "실패: 묶음의 맨 위가 앱 하나가 아니다"; exit 1; }
  codesign --verify --deep --strict "$T/Agent Office.app"
  xcrun stapler validate "$T/Agent Office.app"
  spctl --assess --type execute --verbose=2 "$T/Agent Office.app"
)
node scripts/update.mjs sign mac
echo "완료: $DMG"
echo "올릴 파일: src-tauri/target/release-files/Agent-Office-mac.dmg"
echo "올릴 파일: $UPD"
