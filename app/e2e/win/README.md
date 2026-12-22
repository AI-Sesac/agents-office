# Windows 한국어·영어 화면 검사

1. Windows의 임시 복제본에서 `app`으로 들어가 `npm ci`, `npm run e2e:build`를 실행한다.
2. Windows 데스크톱 세션의 PowerShell에서 아래 명령으로 시험용 앱을 띄운다. SSH로 띄울 때는 같은 명령을 로그인한 사용자의 `-LogonType Interactive` 예약 작업으로 실행한다. `$run`은 존재하지 않는 임시 경로여야 한다.

   ```powershell
   $run = Join-Path $env:TEMP ('office-win-' + [guid]::NewGuid())
   $run
   powershell -NoProfile -ExecutionPolicy Bypass -File e2e\win\launch.ps1 -Exe src-tauri\target\debug\agents-office.exe -RunDir $run -Chat
   ```

3. 다른 Windows 셸의 `app`에서 `$run`을 2번에서 출력된 경로로 설정한다. 한 언어를 검사한 뒤 4번으로 정리하고, 새 `$run`으로 2번부터 다시 시작해 다른 언어를 검사한다. 빈 자료와 빈 WebView2 프로필로 시작해야 자동으로 뜨는 소개 카드를 검사할 수 있다.

   ```powershell
   $lang = 'en' # 두 번째 실행은 'ko'
   $env:OFFICE_WIN_CHAT = '1'
   $env:OFFICE_SHOT_DIR = Join-Path $PWD "office-$lang-win-shots"
   node e2e/win/check.mjs (Join-Path $run 'data') $lang
   ```

   `-Chat`은 가짜 CLI를 PATH 맨 앞에 놓고 시험용 빌드의 자동 시작 가이드를 켠다. 기존 29개 화면과 소개, 대화, 대화 맵, 도구 진행, 서버 오류, 확인 카드 11종을 창 1440×900과 1100×640, 글자 크기 100%, 115%, 125%에서 검사한다. 카드의 실행 버튼은 누르지 않는다. 두 언어에서 잘림, 가로 스크롤, 필수 칸의 높이를 확인하고 영어에서 한글도 확인한다. 각 화면의 검사 결과는 JSON Lines로 출력되며 문제가 있으면 종료 코드는 1이다. CDP 주소가 다르면 세 번째 인자로 지정한다.

   `-Chat` 모드에서는 같은 두 창 크기의 메인 화면에서 글자 크기 85%, 90%일 때 Claude 사용량 이름이 잘리는지도 확인한다.

4. 결과를 보관하고 시험 앱 창을 닫는다. `$run\app.pid`의 프로세스와 `$run\profile`에 속한 WebView2 프로세스가 끝나면 시험 폴더와 만든 예약 작업을 제거한다. 두 언어 검사와 결과 복사가 끝나면 임시 복제본도 제거한다.

기존 화면만 검사하려면 `-Chat`을 빼고 `OFFICE_WIN_CHAT`을 지운다. 이 모드에는 AI 세 개가 연결된 Windows 계정이 필요하다.

## Windows에서 Rust 시험이 시작되지 않을 때

오멘에서 `cargo test --locked`가 `STATUS_ENTRYPOINT_NOT_FOUND`(0xc0000139)로 끝나면 시험 실행 파일에 Windows 공용 컨트롤 6 매니페스트가 있는지 확인한다. 2026-12-12에는 SSH와 데스크톱에서 모두 같은 오류가 났다. 시험용 앱에는 매니페스트가 있었고 Rust 시험 파일에는 없었다.

위 1번까지 마친 뒤 `app/src-tauri`에서 PowerShell로 아래 명령을 실행한다. Windows SDK의 `mt.exe`로 앱의 매니페스트를 읽어 라이브러리 시험 파일에만 넣는다. Cargo 설정이나 배포용 앱은 바꾸지 않는다. 오멘에서 81건이 통과했고 격리 실측용 1건은 기본 제외됐다.

```powershell
$mt = (Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\*\x64\mt.exe' | Sort-Object FullName | Select-Object -Last 1).FullName
$manifest = Join-Path $env:TEMP ("office-" + [guid]::NewGuid() + ".manifest")
try {
    & $mt -nologo '-inputresource:target\debug\agents-office.exe;#1' "-out:$manifest"
    if ($LASTEXITCODE) { throw 'mt.exe failed' }
    $out = cargo rustc --locked --profile test --lib --message-format=json -- -C link-arg=/MANIFEST:EMBED -C "link-arg=/MANIFESTINPUT:$manifest"
    if ($LASTEXITCODE) { throw 'cargo rustc failed' }
    $exe = ($out | ConvertFrom-Json | Where-Object executable).executable
    & $exe
    if ($LASTEXITCODE) { throw 'Rust tests failed' }
} finally {
    Remove-Item -LiteralPath $manifest -ErrorAction SilentlyContinue
}
```

## 코덱스 대화와 파일 승인

구독을 사용하는 별도 시험이다. 로그인된 기기에서 새 시험 자료 폴더로 `launch.ps1`을 실행한다. `-Chat`은 생략한다. 앱이 뜨면 `app`에서 `node e2e/win/codex-rpc.mjs (Join-Path $run 'data')`를 실행한다. 기존 앱이나 사용자의 평소 자료 폴더에서는 돌리지 않는다. 이 시험은 새 방 안의 시험용 파일을 만든 뒤 삭제는 미루고, 미리 작성한 계산 명령만 확인해 실행한다. 맥에서는 새 `OFFICE_E2E_DATA_DIR`로 `e2e/run.sh codex-rpc.spec.mjs`를 실행한다.

## 제품 기본 지시문으로 세 AI의 역할을 바꾸는 시험

세 AI의 실제 구독을 사용한다. `all.sh`에는 넣지 않았다. 새 자료 폴더와 시험용 빌드에서만 돌린다. 지시문과 CLI 연결은 제품 그대로 두고, 각 AI가 팀장, 만들기, 검토를 한 번씩 맡는다. 모델은 기존 시험과 같이 가벼운 모델과 낮은 추론 수준으로 지정한다.

- Windows에서는 위 코덱스 시험과 같이 `-Chat` 없이 앱을 띄우고 `app`에서 `node e2e/win/team-work.mjs (Join-Path $run 'data')`를 실행한다.
- 맥에서는 `app`에서 `OFFICE_E2E_DATA_DIR="$(mktemp -d /private/tmp/office-team.XXXXXXXX)" e2e/run.sh team-work.spec.mjs`를 실행한다.
- 한 조합만 다시 볼 때는 시험을 실행하는 셸의 `OFFICE_TEAM_LEAD`에 `claude`, `codex`, `gemini` 중 팀장 이름을 넣는다.

메모를 읽어 초대장과 문자를 작성한 뒤, 시험기가 문의 문구를 덧붙인다. 이어서 두 글의 시간만 바꿔 달라고 한다. 원문 보존, 검토 담당의 판정, 같은 팀장 대화 유지, 승인 카드와 내부 문구 노출을 확인한다. 한 조합의 PASS는 과제 완료만 뜻한다. 마지막에 failed와 exposed가 모두 비었는지, 종료 코드가 0인지 확인한다. 글의 자연스러움과 메모에 없는 사실을 더했는지는 결과물을 읽어 확인한다.
