use super::control::Target;

#[derive(Default, serde::Deserialize)]
struct Desktop {
    front: u32,
    window: u64,
    list: Vec<Target>,
}

fn eligible(t: &Target) -> bool {
    if t.pid == std::process::id()
        || t.pid == 0
        || t.started == 0
        || t.window == 0
        || t.bounds[2] < 40
        || t.bounds[3] < 40
        || !t.path.is_absolute()
        || t.app.is_empty()
    {
        return false;
    }
    let name = t
        .path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    let id = t.app.to_lowercase();
    !name.is_empty()
        && !matches!(
            name.as_str(),
            "agents-office"
                | "agent office"
                | "opencomputeruse"
                | "open-computer-use"
                | "securityagent"
                | "loginwindow"
                | "system settings"
                | "system preferences"
                | "systemsettings"
                | "applicationframehost"
                | "mmc"
                | "wt"
                | "windowsterminal"
                | "warp-stable"
                | "electron"
                | "xcode"
                | "devenv"
                | "osascript"
                | "script editor"
                | "automator"
                | "control"
                | "consent"
                | "credentialuibroker"
                | "taskmgr"
                | "regedit"
                | "explorer"
                | "finder"
                | "safari"
                | "google chrome"
                | "chrome"
                | "chromium"
                | "whale"
                | "naver whale"
                | "firefox"
                | "msedge"
                | "microsoft edge"
                | "brave"
                | "brave browser"
                | "opera"
                | "arc"
                | "vivaldi"
                | "cmd"
                | "conhost"
                | "powershell"
                | "powershell_ise"
                | "pwsh"
                | "wsl"
                | "bash"
                | "iterm2"
                | "iterm"
                | "warp"
                | "alacritty"
                | "ghostty"
                | "kitty"
                | "hyper"
                | "mintty"
                | "code"
                | "code - insiders"
                | "idea64"
                | "pycharm64"
                | "webstorm64"
                | "clion64"
                | "goland64"
                | "rider64"
                | "studio64"
                | "rustrover64"
                | "phpstorm64"
                | "rubymine64"
                | "datagrip64"
                | "cursor"
                | "orca"
                | "codex"
                | "claude"
                | "keychain access"
                | "passwords"
                | "암호"
                | "보안 에이전트"
        )
        && ![
            "terminal",
            "com.apple.safari",
            "com.google.chrome",
            "org.chromium.chromium",
            "com.naver.whale",
            "com.microsoft.edgemac",
            "org.mozilla.firefox",
            "com.brave.browser",
            "dev.warp.",
            "com.microsoft.vscode",
            "com.apple.scripteditor",
            "com.apple.automator",
            "jetbrains",
            "com.apple.dt.xcode",
            "com.mitchellh.ghostty",
            "com.todesktop.",
            "com.googlecode.iterm",
            "wezterm",
            "keepass",
            "1password",
            "bitwarden",
            "dashlane",
            "lastpass",
            "protonpass",
            "enpass",
            "systempreferences",
            "keychainaccess",
            "com.apple.passwords",
            "com.cheng80.agents-office",
            "opencomputeruse",
        ]
        .iter()
        .any(|s| id.contains(s) || name.contains(s))
}

pub fn list() -> Result<Vec<Target>, &'static str> {
    let mut windows = desktop(None)?.list;
    windows.retain(eligible);
    Ok(windows)
}

#[cfg(target_os = "macos")]
mod ax;
#[cfg(target_os = "macos")]
pub(super) mod drag;
#[cfg(target_os = "macos")]
pub(super) mod selection;

pub fn validate(t: &Target) -> Result<(), &'static str> {
    validate_focus(t, true)
}

fn validate_focus(t: &Target, allow_office: bool) -> Result<(), &'static str> {
    let d = desktop(Some(t.pid))?;
    if (!allow_office || d.front != std::process::id())
        && (d.front != t.pid || d.window != t.window)
    {
        return Err("ocu_focus");
    }
    if !eligible(t) || !d.list.contains(t) {
        return Err("ocu_target");
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub fn process(pid: u32) -> Option<(std::path::PathBuf, u64)> {
    use std::{ffi::OsStr, mem, os::unix::ffi::OsStrExt};
    // 두 버퍼는 호출 동안 살아 있고 반환 길이를 확인한 뒤에만 읽는다.
    unsafe {
        let mut info = mem::zeroed::<libc::proc_bsdinfo>();
        let len = mem::size_of_val(&info) as i32;
        if libc::proc_pidinfo(
            pid as i32,
            libc::PROC_PIDTBSDINFO,
            0,
            (&mut info as *mut libc::proc_bsdinfo).cast(),
            len,
        ) != len
            || info.pbi_uid != libc::geteuid()
        {
            return None;
        }
        let mut buf = [0u8; 4096];
        let n = libc::proc_pidpath(pid as i32, buf.as_mut_ptr().cast(), buf.len() as u32);
        if n <= 0 {
            return None;
        }
        Some((
            OsStr::from_bytes(&buf[..n as usize]).into(),
            info.pbi_start_tvsec * 1_000_000 + info.pbi_start_tvusec,
        ))
    }
}

#[cfg(target_os = "macos")]
fn desktop(pid: Option<u32>) -> Result<Desktop, &'static str> {
    let mut c = std::process::Command::new("/usr/bin/osascript");
    c.args(["-l", "JavaScript", "-e", include_str!("windows.js")]);
    if let Some(pid) = pid {
        c.arg(pid.to_string());
    }
    let output = super::mac::read(&mut c).map_err(|_| "ocu_desktop")?;
    let mut d: Desktop = serde_json::from_slice(&output).map_err(|_| "ocu_desktop")?;
    d.list.retain_mut(|t| {
        let Some((path, start)) = process(t.pid) else {
            return false;
        };
        if t.path.canonicalize().ok().as_ref() != Some(&path) {
            return false;
        }
        t.path = path;
        t.started = start;
        true
    });
    Ok(d)
}

#[cfg(windows)]
mod win;
#[cfg(windows)]
use win::desktop;
#[cfg(windows)]
pub(super) use win::type_at;
#[cfg(windows)]
pub(super) mod webview;

#[cfg(not(any(target_os = "macos", windows)))]
fn desktop(_: Option<u32>) -> Result<Desktop, &'static str> {
    Err("unsupported")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn refuses_sensitive_targets_and_own_pid() {
        let mut t = Target {
            pid: 1,
            app: "app.test".into(),
            path: std::env::temp_dir().join("demo.exe"),
            window: 1,
            started: 2,
            title: "Demo".into(),
            bounds: [0, 0, 300, 200],
        };
        assert!(eligible(&t));
        for name in [
            "PowerShell.exe",
            "SystemSettings.exe",
            "WindowsTerminal.exe",
            "agents-office",
            "Bitwarden.exe",
            "Code - Insiders.exe",
            "idea64.exe",
            "PyCharm64.exe",
            "Chromium",
            "Whale.exe",
        ] {
            t.path.set_file_name(name);
            assert!(!eligible(&t));
        }
        t.path.set_file_name("demo");
        for app in [
            "com.apple.Terminal",
            "dev.warp.Warp-Stable",
            "com.microsoft.VSCode",
        ] {
            t.app = app.into();
            assert!(!eligible(&t));
        }
        t.app = "demo".into();
        t.pid = std::process::id();
        assert!(!eligible(&t));
    }
}
