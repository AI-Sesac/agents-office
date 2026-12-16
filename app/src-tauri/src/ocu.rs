// 권한 상태만 읽는다. OCU의 앱 제어 도구나 권한 요청 창은 열지 않는다.
#[derive(serde::Deserialize, serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Permissions {
    accessibility_trusted: bool,
    screen_capture_granted: bool,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Pane {
    Accessibility,
    ScreenRecording,
}

impl Pane {
    fn url(&self) -> &'static str {
        match self {
            Self::Accessibility => {
                "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
            }
            Self::ScreenRecording => {
                "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"
            }
        }
    }
}

#[tauri::command]
pub fn ocu_settings_open(pane: Pane) -> Result<(), String> {
    let url = pane.url();
    #[cfg(all(target_os = "macos", not(feature = "e2e")))]
    return crate::plat::open(url);
    #[cfg(any(not(target_os = "macos"), feature = "e2e"))]
    {
        let _ = url;
        if cfg!(feature = "e2e") {
            Ok(())
        } else {
            Err("unsupported".into())
        }
    }
}

#[tauri::command]
pub async fn ocu_permissions() -> Result<Option<Permissions>, &'static str> {
    // 시험 빌드에서만 허용/거절 상태를 재현한다. 시스템 권한은 변경하지 않는다.
    #[cfg(feature = "e2e")]
    if let Some(dir) = std::env::var_os("OFFICE_DATA_DIR") {
        let fixture = std::path::Path::new(&dir).join("ocu-test.json");
        if fixture.is_file() {
            let data = std::fs::read(fixture).map_err(|_| "check_failed")?;
            return serde_json::from_slice(&data).map_err(|_| "check_failed");
        }
    }
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(mac::check)
        .await
        .map_err(|_| "check_failed")?;
    #[cfg(not(target_os = "macos"))]
    Err("unsupported")
}

#[cfg(target_os = "macos")]
mod mac {
    use super::Permissions;
    use std::path::Path;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    // 세 명령의 정상 출력은 경로 한 줄 또는 작은 JSON 하나다.
    fn read(cmd: &mut Command) -> Result<Vec<u8>, &'static str> {
        let mut child = cmd
            .current_dir("/")
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|_| "check_failed")?;
        let start = Instant::now();
        loop {
            match child.try_wait() {
                Ok(Some(status)) if status.success() => {
                    return child
                        .wait_with_output()
                        .map(|o| o.stdout)
                        .map_err(|_| "check_failed");
                }
                Ok(Some(_)) => return Err("check_failed"),
                Ok(None) if start.elapsed() < Duration::from_secs(6) => {
                    std::thread::sleep(Duration::from_millis(30));
                }
                _ => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("check_failed");
                }
            }
        }
    }

    pub(super) fn check() -> Result<Option<Permissions>, &'static str> {
        // Launch Services에서 찾되 번들 이름과 식별자만으로 실행 파일을 신뢰하지 않는다.
        let found = read(Command::new("/usr/bin/osascript").args([
            "-l", "JavaScript", "-e",
            r#"ObjC.import("AppKit"); const url = $.NSWorkspace.sharedWorkspace.URLForApplicationWithBundleIdentifier("com.ifuryst.opencomputeruse"); if (url && !url.isNil()) ObjC.unwrap(url.path)"#,
        ]))?;
        let path = std::str::from_utf8(&found)
            .map_err(|_| "check_failed")?
            .trim_end();
        if path.is_empty() {
            return Ok(None);
        }
        let bundle = Path::new(path);
        let binary = bundle.join("Contents/MacOS/OpenComputerUse");
        if !bundle.is_absolute()
            || !binary.is_file()
            || binary.canonicalize().as_ref().ok() != Some(&binary)
        {
            return Err("unverified");
        }
        read(Command::new("/usr/bin/codesign").args([
            "--verify", "--strict",
            r#"-R=anchor apple generic and identifier "com.ifuryst.opencomputeruse" and certificate leaf[subject.OU] = "J9P29FA5BX""#,
        ]).arg(bundle)).map_err(|_| "unverified")?;
        let data = read(
            Command::new(binary)
                .env_clear()
                .env("HOME", crate::plat::home())
                .env("PATH", "/usr/bin:/bin")
                .args(["doctor", "--json"]),
        )?;
        serde_json::from_slice(&data)
            .map(Some)
            .map_err(|_| "check_failed")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_both_permissions_without_treating_missing_values_as_grants() {
        let p: Permissions = serde_json::from_str(
            r#"{"accessibilityTrusted":true,"screenCaptureGranted":false,"allGranted":false}"#,
        )
        .unwrap();
        assert!(p.accessibility_trusted && !p.screen_capture_granted);
        assert!(serde_json::from_str::<Permissions>(r#"{"allGranted":true}"#).is_err());
    }

    #[test]
    fn settings_are_limited_to_two_privacy_panes() {
        assert!(Pane::Accessibility.url().ends_with("Privacy_Accessibility"));
        assert!(
            Pane::ScreenRecording
                .url()
                .ends_with("Privacy_ScreenCapture")
        );
        assert!(serde_json::from_str::<Pane>(r#""https://example.com""#).is_err());
    }
}
