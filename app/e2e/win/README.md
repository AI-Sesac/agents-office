# Windows 한국어·영어 화면 검사

1. Windows의 `app`에서 `npm install`, `npm run e2e:build`를 실행한다.
2. Windows 데스크톱 세션의 PowerShell에서 아래 명령으로 시험용 앱을 띄운다. SSH로 띄울 때는 같은 명령을 로그인한 사용자의 `-LogonType Interactive` 예약 작업으로 실행한다. `$run`은 존재하지 않는 임시 경로여야 한다.

   ```powershell
   $run = Join-Path $env:TEMP ('office-win-' + [guid]::NewGuid())
   $run
   powershell -NoProfile -ExecutionPolicy Bypass -File e2e\win\launch.ps1 -Exe src-tauri\target\debug\agents-office.exe -RunDir $run
   ```

3. 다른 Windows 셸의 `app`에서 `$run`을 2번에서 출력된 경로로 설정하고 아래 명령을 실행한다. AI 세 개가 연결된 Windows 계정에서 실행한다. `OFFICE_SHOT_DIR`로 그림 폴더를 지정할 수 있다. 영어에서만 한글을 검사한다. 두 언어에서 잘림, 가로 스크롤, 필수 칸의 높이를 본다. 세 번째 인자로 CDP 주소를 지정할 수 있다. 각 화면의 검사 결과는 JSON Lines로 출력되며 문제가 있으면 종료 코드는 1이다.

   ```powershell
   node e2e/win/check.mjs (Join-Path $run 'data') en
   node e2e/win/check.mjs (Join-Path $run 'data') ko
   ```

4. 결과를 보관하고 시험 앱 창을 닫는다. `$run\app.pid`의 프로세스와 `$run\profile`에 속한 WebView2 프로세스가 끝나면 시험 폴더와 만든 예약 작업을 제거한다.
