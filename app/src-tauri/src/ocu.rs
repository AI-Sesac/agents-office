mod control;
mod driver;
pub mod session;
mod windows;
mod wire;
use tauri::{AppHandle, Manager};

fn binary(app: &AppHandle) -> Result<std::path::PathBuf, &'static str> {
    let resources = app
        .path()
        .resource_dir()
        .map_err(|_| "ocu_missing")?
        .join("ocu");
    #[cfg(target_os = "macos")]
    return mac::install(
        &resources,
        &crate::data_dir(app).map_err(|_| "ocu_missing")?,
    );
    #[cfg(windows)]
    return wire::verified(&resources.join("open-computer-use.exe"));
}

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
    {
        mac::prompt(&pane);
        crate::plat::open(url)
    }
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
pub async fn ocu_permissions(_app: AppHandle) -> Result<Option<Permissions>, &'static str> {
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
    return tauri::async_runtime::spawn_blocking(move || match binary(&_app) {
        Ok(bin) => mac::check(&bin),
        Err("ocu_missing") => Ok(None),
        Err(_) => Err("unverified"),
    })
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

    use core_foundation::dictionary::CFDictionaryRef;
    use core_graphics::access::ScreenCaptureAccess;

    #[link(name = "ApplicationServices", kind = "framework")]
    unsafe extern "C" {
        fn AXIsProcessTrustedWithOptions(options: CFDictionaryRef) -> u8;
        #[cfg(not(feature = "e2e"))]
        static kAXTrustedCheckOptionPrompt: core_foundation::string::CFStringRef;
    }

    // 읽기와 요청을 분리한다. 해당 권한 단추를 누른 경우에만 시스템에 등록한다.
    #[cfg(not(feature = "e2e"))]
    pub(super) fn prompt(pane: &super::Pane) {
        use core_foundation::{
            base::TCFType, boolean::CFBoolean, dictionary::CFDictionary, string::CFString,
        };
        match pane {
            super::Pane::Accessibility => unsafe {
                let key = CFString::wrap_under_get_rule(kAXTrustedCheckOptionPrompt);
                let opts = CFDictionary::from_CFType_pairs(&[(key, CFBoolean::true_value())]);
                AXIsProcessTrustedWithOptions(opts.as_concrete_TypeRef());
            },
            super::Pane::ScreenRecording => {
                ScreenCaptureAccess.request();
            }
        }
    }

    pub(super) fn granted() -> bool {
        unsafe {
            AXIsProcessTrustedWithOptions(std::ptr::null()) != 0 && ScreenCaptureAccess.preflight()
        }
    }

    // 창 목록은 파이프보다 클 수 있어 종료를 기다리는 동안 읽는다.
    pub(super) fn read(cmd: &mut Command) -> Result<Vec<u8>, &'static str> {
        let mut child = cmd
            .current_dir("/")
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|_| "check_failed")?;
        let start = Instant::now();
        use std::io::Read;
        let pipe = child.stdout.take().ok_or("check_failed")?;
        let output = std::thread::spawn(move || {
            let mut data = Vec::new();
            pipe.take(1024 * 1024).read_to_end(&mut data).map(|_| data)
        });
        loop {
            match child.try_wait() {
                Ok(Some(status)) if status.success() => {
                    return output
                        .join()
                        .map_err(|_| "check_failed")?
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

    pub(super) fn install(
        resources: &Path,
        dir: &Path,
    ) -> Result<std::path::PathBuf, &'static str> {
        // 원본 서명과 권한 주체를 유지하도록 공식 앱 묶음을 판별로 한 번만 푼다.
        let archive = resources.join("mac.zip");
        if !archive.is_file() {
            return Err("ocu_missing");
        }
        let root = dir.join("ocu-1.1.7");
        if !root.exists() {
            let bytes = std::fs::read(&archive).map_err(|_| "ocu_missing")?;
            if super::wire::digest(&bytes)
                != "2a1fb4b2741dec27922f7df4b72aa84c14d8c0173fcd84497177e2d842288cbb"
            {
                return Err("unverified");
            }
            let stage = dir.join(format!(
                "ocu-stage-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_nanos()
            ));
            std::fs::create_dir(&stage).map_err(|_| "check_failed")?;
            let result = read(
                Command::new("/usr/bin/ditto")
                    .args(["-x", "-k"])
                    .arg(archive)
                    .arg(&stage),
            );
            if result.is_err() || std::fs::rename(&stage, &root).is_err() {
                let _ = std::fs::remove_dir_all(&stage);
                if !root.exists() {
                    return Err("check_failed");
                }
            }
        }
        let bundle = root.join("Open Computer Use.app");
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
        super::wire::verified(&binary)
    }

    pub(super) fn check(binary: &Path) -> Result<Option<Permissions>, &'static str> {
        let data = read(
            super::wire::mac::configure(&mut Command::new(binary)).args(["doctor", "--json"]),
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
