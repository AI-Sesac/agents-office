//! 운영체제마다 다른 일. 맥이 기준이고, 윈도우는 서명 없이 크로스 컴파일로 만든다(docs/배포.md).
//! 윈도우 쪽은 윈도우 11에서 실제로 쟀다(2026-11-30, docs/배포.md "윈도우 실측").

use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(target_os = "macos")]
pub fn read_only_volume(path: &Path) -> bool {
    use std::{ffi::CString, mem::MaybeUninit, os::unix::ffi::OsStrExt};

    let Ok(path) = CString::new(path.as_os_str().as_bytes()) else {
        return false;
    };
    let mut stats = MaybeUninit::<libc::statfs>::uninit();
    // statfs는 성공한 경우에만 구조체를 초기화한다.
    unsafe {
        libc::statfs(path.as_ptr(), stats.as_mut_ptr()) == 0
            && stats.assume_init().f_flags & libc::MNT_RDONLY as u32 != 0
    }
}

#[cfg(not(target_os = "macos"))]
pub fn read_only_volume(_path: &Path) -> bool {
    false
}

/// 사용자의 홈 폴더. 윈도우에는 보통 `HOME`이 없어 `USERPROFILE`을 본다.
pub fn home() -> PathBuf {
    std::env::var_os("HOME").filter(|h| !h.is_empty()).or_else(|| if cfg!(windows) { std::env::var_os("USERPROFILE") } else { None }).map(PathBuf::from).unwrap_or_default()
}

/// 실행 파일을 찾는 PATH의 폴더들.
fn path_dirs() -> Vec<PathBuf> {
    std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default()
}

/// PATH에서 명령을 찾아 전체 경로를 돌려준다. 윈도우는 `.exe`, `.cmd` 같은 확장자를 붙여 찾는다.
/// 윈도우에서 확장자 없는 파일은 건너뛴다: npm은 `codex`(Git Bash용 sh 스크립트), `codex.cmd`, `codex.ps1`을 함께 만드는데,
/// 확장자 없는 쪽은 윈도우에서 띄울 수 없다(다른 맥에서 받은 윈도우판이 코덱스를 찾지 못한 원인으로 보인다, 2026-11-30).
pub fn which(cmd: &str) -> Option<PathBuf> {
    // 앱이 켜진 뒤에 깐 CLI도 찾는다(관리 화면의 설치). 그때 생긴 자리를 PATH에 더해 한 번 더 본다.
    find(cmd).or_else(|| {
        add_bundled_path();
        find(cmd)
    })
}

fn find(cmd: &str) -> Option<PathBuf> {
    let exts: Vec<String> = if cfg!(windows) {
        let has_ext = Path::new(cmd).extension().is_some();
        let pathext = std::env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into());
        let list: Vec<String> = pathext.split(';').filter(|e| !e.is_empty()).map(|e| e.to_ascii_lowercase()).collect();
        if has_ext { vec![String::new()] } else { list }
    } else {
        vec![String::new()]
    };
    for dir in path_dirs() {
        for ext in &exts {
            let p = dir.join(format!("{cmd}{ext}"));
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

/// CLI를 띄울 명령을 만든다. 맥은 새 프로세스 그룹으로(멈출 때 자손까지 끝내려고), 윈도우는 콘솔 창 없이 띄운다.
/// 확인 카드의 명령(`sh -lc <명령>`)은 윈도우에서 `cmd /C <명령>`으로 바꾼다.
pub fn command(cmd: &str, args: &[String]) -> Command {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let mut c = Command::new(cmd);
        c.args(args).process_group(0);
        c
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        let mut c = if cmd == "sh" && args.first().map(|a| a.as_str()) == Some("-lc") {
            // 명령은 AI가 쓴 한 줄 그대로다. 보통 인자로 넘기면 안쪽 `"`가 `\"`로 바뀌는데 cmd는 그것을 모른다(`git commit -m "메시지"`가 깨진다).
            // 사람이 친 것처럼 그대로 넘긴다. cmd 내장 명령(echo, dir)의 출력은 시스템 코드 페이지(한국어 윈도우는 CP949)라 한글이 깨진다.
            // 앞에 chcp 65001을 붙여도 출력은 그대로 CP949였다(윈도우 11, 2026-11-30).
            let mut c = Command::new("cmd");
            c.arg("/C").raw_arg(args[1..].join(" "));
            c
        } else {
            // .cmd(npm으로 깐 CLI)는 이름만으로는 찾지 못한다. 전체 경로로 띄운다.
            let mut c = Command::new(which(cmd).unwrap_or_else(|| PathBuf::from(cmd)));
            c.args(args);
            c
        };
        c.creation_flags(CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP);
        c
    }
}

/// 창 없이 한 번 돌리는 보조 명령(윈도우에서 콘솔 창이 깜빡이지 않게).
#[allow(unused_mut, dead_code)]
fn quiet(program: &str) -> Command {
    let mut c = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c
}

/// pid의 모든 자손(맥). 부모가 죽으면 관계가 끊기므로 반드시 죽이기 전에 모은다.
#[cfg(unix)]
fn descendants(root: u32) -> Vec<u32> {
    let out = Command::new("ps").args(["-axo", "pid=,ppid="]).output();
    let text = out.map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
    let pairs: Vec<(u32, u32)> = text
        .lines()
        .filter_map(|l| {
            let mut it = l.split_whitespace();
            Some((it.next()?.parse().ok()?, it.next()?.parse().ok()?))
        })
        .collect();
    let mut found = vec![root];
    let mut i = 0;
    while i < found.len() {
        let parent = found[i];
        found.extend(pairs.iter().filter(|(_, pp)| *pp == parent).map(|(p, _)| *p));
        i += 1;
    }
    found.split_off(1)
}

/// 그룹 리더가 종료되면 PID를 거두기 전에 남은 그룹에 신호를 보낸다.
pub fn sweep_group(_pid: u32) {
    #[cfg(unix)]
    unsafe {
        let mut info = std::mem::zeroed::<libc::siginfo_t>();
        loop {
            if libc::waitid(libc::P_PID, _pid, &mut info, libc::WEXITED | libc::WNOWAIT) == 0 {
                libc::kill(-(_pid as i32), libc::SIGTERM);
                break;
            }
            if std::io::Error::last_os_error().kind() != std::io::ErrorKind::Interrupted {
                break;
            }
        }
    }
}

/// 종료가 확인되면 그룹을 쓸고 리더를 거둔다. 실행 중에는 기다리지 않는다.
pub fn try_wait_sweeping(child: &mut std::process::Child) -> std::io::Result<Option<std::process::ExitStatus>> {
    #[cfg(unix)]
    {
        let mut info = unsafe { std::mem::zeroed::<libc::siginfo_t>() };
        let pid = child.id();
        let result = unsafe { libc::waitid(libc::P_PID, pid, &mut info, libc::WEXITED | libc::WNOWAIT | libc::WNOHANG) };
        if result != 0 {
            let error = std::io::Error::last_os_error();
            return if error.kind() == std::io::ErrorKind::Interrupted { Ok(None) } else { Err(error) };
        }
        if unsafe { info.si_pid() } == 0 { return Ok(None); }
        sweep_group(pid);
    }
    child.try_wait()
}

/// 실행 하나와 그 자손을 모두 끝낸다.
pub fn kill_group(pid: u32) {
    #[cfg(unix)]
    {
        // codex처럼 도구 명령을 자기 프로세스 그룹으로 띄우는 CLI가 있어, 그룹 신호만으로는 남는다.
        let kids = descendants(pid);
        // 음수 pid = 프로세스 그룹 전체.
        unsafe { libc::kill(-(pid as i32), libc::SIGTERM) };
        for k in kids {
            unsafe { libc::kill(k as i32, libc::SIGTERM) };
        }
    }
    #[cfg(windows)]
    {
        let _ = quiet("taskkill").args(["/PID", &pid.to_string(), "/T", "/F"]).output();
    }
}

/// 그 pid가 지금 돌고 있는 프로그램의 이름(경로 없이, 확장자 없이). 없으면 빈 글.
pub fn process_name(pid: u32) -> String {
    #[cfg(unix)]
    let text = Command::new("ps").args(["-o", "comm=", "-p", &pid.to_string()]).output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default();
    #[cfg(windows)]
    let text = image_path(pid).unwrap_or_default();
    base_name(&text)
}

/// 도는 프로세스의 실행 파일 경로. 끝났거나 볼 수 없으면 None. `tasklist`를 띄우면 한 번에 0.1초 안팎이 들어 직접 묻는다.
#[cfg(windows)]
fn image_path(pid: u32) -> Option<String> {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows_sys::Win32::Foundation::WAIT_TIMEOUT;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, WaitForSingleObject, PROCESS_NAME_NATIVE, PROCESS_QUERY_LIMITED_INFORMATION,
        PROCESS_SYNCHRONIZE,
    };
    let raw = unsafe { OpenProcess(PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if raw.is_null() {
        return None;
    }
    // 여기서부터는 어디로 나가도 닫힌다.
    let process = unsafe { OwnedHandle::from_raw_handle(raw) };
    // 윈도우 경로의 가장 긴 길이. 파일 이름만 쓰므로 드라이브 글자로 바꾸지 않은 경로(NATIVE)를 받는다.
    let mut path = vec![0u16; 32768];
    let mut len = path.len() as u32;
    if unsafe { QueryFullProcessImageNameW(process.as_raw_handle(), PROCESS_NAME_NATIVE, path.as_mut_ptr(), &mut len) } == 0 {
        return None;
    }
    // 끝난 프로세스도 누가 핸들을 쥐고 있으면(부모의 Child) 열린다. 끝난 것은 이름이 없는 것으로 본다.
    // 종료 코드로 가리면 259(STILL_ACTIVE)로 끝난 것을 도는 것으로 잘못 본다. 기다리지 않고 끝났는지만 묻는다.
    if unsafe { WaitForSingleObject(process.as_raw_handle(), 0) } != WAIT_TIMEOUT {
        return None;
    }
    Some(String::from_utf16_lossy(&path[..len as usize]))
}

/// 경로와 확장자를 뗀 이름. 지난 실행이 남긴 CLI를 알아볼 때 쓴다.
pub fn base_name(s: &str) -> String {
    let file = s.rsplit(['/', '\\']).next().unwrap_or("");
    let lower = file.to_ascii_lowercase();
    for ext in [".exe", ".cmd", ".bat"] {
        if lower.ends_with(ext) {
            return file[..file.len() - ext.len()].to_string();
        }
    }
    file.to_string()
}

/// 아이콘으로 띄운 맥 앱은 터미널의 PATH를 물려받지 않는다. 로그인 셸에 물어 채운다. 윈도우는 앱도 사용자의 PATH를 받는다.
pub fn fix_path() {
    #[cfg(unix)]
    {
        use std::process::Stdio;
        if std::env::var("OFFICE_NO_PATHFIX").is_ok() {
            return;
        }
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
        let out = Command::new(shell)
            .args(["-ilc", "printf '__P__%s__P__' \"$PATH\""])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output();
        if let Ok(o) = out {
            if let Some(p) = String::from_utf8_lossy(&o.stdout).split("__P__").nth(1) {
                if !p.is_empty() {
                    unsafe { std::env::set_var("PATH", p) };
                }
            }
        }
    }
}

/// PATH에서 못 찾을 때 볼 자리. PATH의 맨 뒤에 붙여, 따로 설치한 CLI가 있으면 그것이 먼저 쓰이게 한다.
/// 맥: 공식 데스크톱 앱 안에 든 CLI(docs/ROADMAP.md R6, 2026-11-29 확인).
/// 윈도우: 설치 스크립트와 npm이 CLI를 두는 자리, 그리고 공식 데스크톱 앱 안에 든 CLI(2026-11-30 윈도우 11에서 확인).
fn bundled_dirs() -> Vec<PathBuf> {
    let mut out = vec![];
    #[cfg(target_os = "macos")]
    {
        // 세 공식 설치 스크립트(클로드, 코덱스, 제미나이)가 CLI를 두는 자리. 로그인 셸의 PATH에 없을 수 있다(docs/CLI_FLAGS.md 19번).
        out.push(home().join(".local/bin"));
        // ChatGPT 앱의 codex, Gemini 앱의 agy.
        out.push(PathBuf::from("/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin"));
        out.push(PathBuf::from("/Applications/Gemini.app/Contents/Helpers"));
        // Claude 앱이 받아 둔 claude. 앱이 깔려 있을 때만 쓴다(앱을 지워도 사본은 남고 더는 업데이트되지 않는다).
        let apps = [PathBuf::from("/Applications/Claude.app"), home().join("Applications/Claude.app")];
        for hash in desktop_claude(&apps, &home().join("Library/Application Support/Claude/claude-code")) {
            out.push(hash.join("claude.app/Contents/MacOS"));
        }
    }
    #[cfg(windows)]
    {
        // 공식 설치 스크립트의 자리: 클로드 `.local\bin`, 코덱스 `Programs\OpenAI\Codex\bin`, 제미나이 `agy\bin`(예전 판은 `Programs\Antigravity\bin`).
        for (var, sub) in [
            ("USERPROFILE", ".local\\bin"),
            ("LOCALAPPDATA", "Programs\\OpenAI\\Codex\\bin"),
            ("LOCALAPPDATA", "agy\\bin"),
            ("APPDATA", "npm"),
            ("LOCALAPPDATA", "Programs\\Antigravity\\bin"),
        ] {
            if let Ok(base) = std::env::var(var) {
                out.push(Path::new(&base).join(sub));
            }
        }
        // Claude 앱이 받아 둔 claude.exe. 앱(`%LOCALAPPDATA%\AnthropicClaude\claude.exe`, 이것은 데스크톱 앱 자체라 넣지 않는다)이
        // 깔려 있을 때만 쓴다. 앱을 지워도 `%APPDATA%\Claude\claude-code`의 사본은 남고 더는 업데이트되지 않는다(오멘, 2026-12-01).
        if let (Ok(appdata), Ok(local)) = (std::env::var("APPDATA"), std::env::var("LOCALAPPDATA")) {
            let apps = [Path::new(&local).join("AnthropicClaude\\claude.exe")];
            out.extend(desktop_claude(&apps, &Path::new(&appdata).join("Claude\\claude-code")));
        }
        // 코덱스 앱(스토어 앱)의 codex.exe: `Program Files\WindowsApps\OpenAI.Codex_<버전>_x64__<게시자>\app\resources`. 가장 새 버전을 쓴다.
        let apps = PathBuf::from(std::env::var("ProgramFiles").unwrap_or_else(|_| "C:\\Program Files".into())).join("WindowsApps");
        let mut codex: Vec<_> = std::fs::read_dir(&apps)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().starts_with("OpenAI.Codex_"))
            .map(|e| e.path())
            .collect();
        codex.sort_by_key(|p| version_key(&p.file_name().unwrap_or_default().to_string_lossy().split('_').nth(1).unwrap_or("").to_string()));
        if let Some(newest) = codex.last() {
            out.push(newest.join("app\\resources"));
        }
    }
    out.into_iter().filter(|p| p.is_dir()).collect()
}

/// "2.1.321" 같은 버전을 비교할 수 있게 숫자 목록으로.
#[allow(dead_code)]
fn version_key(v: &str) -> Vec<u64> {
    v.split('.').map(|x| x.parse::<u64>().unwrap_or(0)).collect()
}

/// Claude 데스크톱 앱이 받아 둔 CLI의 폴더. 앱(`apps` 가운데 하나)이 깔려 있을 때만.
/// 데스크톱 앱은 로그인할 때와 실행할 때 코드 탭용 사본을 데이터 폴더에 받고 업데이트한다(공식 문서, docs/CLI_FLAGS.md 19번).
/// CLI만 깐 사람은 PATH와 공식 설치 자리에서 먼저 찾으므로 영향이 없다.
#[allow(dead_code)]
fn desktop_claude(apps: &[PathBuf], data: &Path) -> Vec<PathBuf> {
    if apps.iter().any(|a| a.exists()) { claude_app_cli(data) } else { vec![] }
}

/// Claude 앱이 CLI를 두는 `claude-code\<버전>\<해시>` 폴더들. 가장 새 버전의 것만.
#[allow(dead_code)]
fn claude_app_cli(root: &Path) -> Vec<PathBuf> {
    let mut versions: Vec<_> = std::fs::read_dir(root).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
    versions.sort_by_key(|p| version_key(&p.file_name().unwrap_or_default().to_string_lossy()));
    versions.last().map(|newest| std::fs::read_dir(newest).into_iter().flatten().flatten().map(|e| e.path()).collect()).unwrap_or_default()
}

pub fn add_bundled_path() {
    let mut dirs = path_dirs();
    for d in bundled_dirs() {
        if !dirs.contains(&d) {
            dirs.push(d);
        }
    }
    if let Ok(p) = std::env::join_paths(dirs) {
        unsafe { std::env::set_var("PATH", p) };
    }
}

/// 폴더나 주소를 그 운영체제의 기본 앱으로 연다(맥은 파인더와 브라우저, 윈도우는 탐색기와 브라우저).
pub fn open(target: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let r = Command::new("open").arg(target).spawn();
    // 주소는 윈도우의 "기본 앱으로 열기"(ShellExecuteW)로 기본 브라우저에 넘긴다(오멘, 2026-12-01).
    // `explorer <주소>`는 브라우저와 함께 파일 탐색기 창을 하나 더 띄웠고, 앱이 띄운 `rundll32 url.dll,FileProtocolHandler <주소>`는
    // 한 번 불렀는데 크롬 탭이 두 개 열렸다(앱의 기록으로 한 번 부른 것을 확인).
    #[cfg(windows)]
    if target.starts_with("https://") || target.starts_with("http://") {
        return shell_open(target);
    }
    #[cfg(windows)]
    let r = quiet("explorer").arg(target).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

/// 주소를 기본 브라우저로 연다(윈도우). 성공하면 ShellExecuteW가 32보다 큰 값을 돌려준다.
#[cfg(windows)]
fn shell_open(url: &str) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (verb, file) = (wide("open"), wide(url));
    let r = unsafe { ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), file.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL) };
    if r as isize > 32 { Ok(()) } else { Err(format!("shell_execute:{}", r as isize)) }
}

/// 글을 클립보드에 넣는다. 시험용 빌드에서 자료 폴더를 따로 준 경우, 맥은 쓰던 클립보드를 건드리지 않게 다른 보드(ruler)에 넣는다.
pub fn copy_text(text: &str, test_board: bool) -> Result<(), String> {
    use std::io::Write;
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("/usr/bin/pbcopy");
        if test_board {
            c.args(["-pboard", "ruler"]);
        }
        // 한글이 깨지지 않게 UTF-8로 받게 한다.
        c.env("LANG", "en_US.UTF-8");
        c
    };
    #[cfg(windows)]
    let mut cmd = {
        let _ = test_board;
        let mut c = quiet("powershell");
        c.args(["-NoProfile", "-NonInteractive", "-Command", "[Console]::InputEncoding=[Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())"]);
        c
    };
    let mut child = cmd.stdin(std::process::Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    child.stdin.take().ok_or("no_stdin")?.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    let ok = child.wait().map_err(|e| e.to_string())?.success();
    if ok { Ok(()) } else { Err("copy_failed".into()) }
}

/// 파일 하나를 휴지통으로 옮긴다. 맥은 `~/.Trash`로 옮기며 이름이 겹치면 free_name이 정한 이름을 쓴다. 윈도우는 휴지통에 넣는다.
pub fn trash(file: &Path, free_name: impl Fn(&Path, &str) -> String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let bin = PathBuf::from(std::env::var("HOME").map_err(|e| e.to_string())?).join(".Trash");
        if !bin.is_dir() {
            return Err("no_dest".into());
        }
        let name = free_name(&bin, &file.file_name().unwrap_or_default().to_string_lossy());
        std::fs::rename(file, bin.join(name)).map_err(|e| e.to_string())
    }
    #[cfg(windows)]
    {
        let _ = free_name;
        trash::delete(file).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn sweep_group_ends_inherited_pipe_holder() {
        use std::io::{BufRead, BufReader};
        let mut child = command("sh", &["-c".into(), "sleep 30 & echo $!".into()])
            .stdout(std::process::Stdio::piped()).spawn().unwrap();
        let mut out = BufReader::new(child.stdout.take().unwrap());
        let mut line = String::new();
        out.read_line(&mut line).unwrap();
        let grandchild: i32 = line.trim().parse().unwrap();
        assert_eq!(unsafe { libc::kill(grandchild, 0) }, 0);
        sweep_group(child.id());
        assert!(child.wait().unwrap().success());
        for _ in 0..100 {
            if unsafe { libc::kill(grandchild, 0) } == -1 { return; }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        panic!("process {grandchild} survived sweep");
    }

    #[test]
    fn temp_volume_is_writable() {
        assert!(!read_only_volume(&std::env::temp_dir()));
    }

    #[test]
    fn desktop_claude_copy_only_while_app_installed() {
        let root = std::env::temp_dir().join(format!("office-desktop-claude-{}", std::process::id()));
        let data = root.join("claude-code");
        std::fs::create_dir_all(data.join("2.1.321").join("d0e2")).unwrap();
        std::fs::create_dir_all(data.join("2.1.308").join("c17a")).unwrap();
        let app = root.join("Claude.app");
        // 앱을 지웠고 사본만 남았으면 쓰지 않는다.
        assert!(desktop_claude(&[app.clone()], &data).is_empty());
        // 앱이 있으면 가장 새 판의 사본을 쓴다.
        std::fs::create_dir_all(&app).unwrap();
        assert_eq!(desktop_claude(&[app], &data), vec![data.join("2.1.321").join("d0e2")]);
        std::fs::remove_dir_all(&root).ok();
    }

    /// 스크립트로 된 CLI는 다른 프로그램이 돌린다(맥은 셸이나 node, 윈도우의 `.cmd`는 `cmd.exe`).
    /// 남은 것을 치울 때는 명령의 이름이 아니라 이 이름으로 알아본다.
    #[test]
    fn script_cli_runs_under_its_runner_name() {
        let dir = std::env::temp_dir().join(format!("office-script-cli-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        #[cfg(unix)]
        let (file, body, runner) = (dir.join("fakecli"), "#!/bin/sh\nsleep 30\n", "sh");
        #[cfg(windows)]
        let (file, body, runner) = (dir.join("fakecli.cmd"), "@ping -n 30 127.0.0.1 >nul\r\n", "cmd");
        std::fs::write(&file, body).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let mut child = command(&file.to_string_lossy(), &[]).spawn().unwrap();
        let name = process_name(child.id());
        kill_group(child.id());
        let _ = child.wait();
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(name, runner);
        assert_ne!(name, base_name(&file.to_string_lossy()));
        // 끝난 pid는 이름이 없다. 치우기는 이름이 같을 때만 끝내므로 건드리지 않는다.
        assert_eq!(process_name(child.id()), "");
    }

    /// 도는 것은 실행 파일의 이름을, 없는 pid와 끝난 pid는 빈 글을 준다. 끝난 뒤에도 Child가 핸들을 쥐고 있어 pid는 아직 열린다.
    #[cfg(windows)]
    #[test]
    fn process_name_reads_running_image_only() {
        let me = std::env::current_exe().unwrap();
        assert_eq!(process_name(std::process::id()).to_lowercase(), base_name(&me.to_string_lossy()).to_lowercase());
        // 0은 시스템의 유휴 프로세스라 열 수 없고, pid는 4의 배수라 u32::MAX는 쓰이지 않는다.
        assert_eq!(process_name(0), "");
        assert_eq!(process_name(u32::MAX), "");
        for code in ["0", "1", "259"] {
            let mut child = quiet("cmd").args(["/C", "exit", code]).spawn().unwrap();
            assert_eq!(child.wait().unwrap().code(), code.parse().ok());
            assert_eq!(process_name(child.id()), "", "종료 코드 {code}");
        }
    }

    #[test]
    fn home_is_found() {
        assert!(home().is_dir(), "홈 폴더를 찾지 못했다: {:?}", home());
    }

    #[test]
    fn base_name_drops_path_and_ext() {
        assert_eq!(base_name(r"C:\Users\x\AppData\Roaming\npm\codex.CMD"), "codex");
        assert_eq!(base_name("/usr/local/bin/claude"), "claude");
    }

    /// 확인 카드의 명령: AI가 쓴 한 줄이 따옴표까지 그대로 셸에 닿는다.
    #[test]
    fn confirm_command_keeps_quotes() {
        let line = if cfg!(windows) { r#"echo "a b"&& echo end"# } else { r#"echo "a b" && echo end"# };
        let out = command("sh", &["-lc".into(), line.into()]).output().unwrap();
        let text = String::from_utf8_lossy(&out.stdout).replace("\r\n", "\n");
        let want = if cfg!(windows) { "\"a b\"\nend\n" } else { "a b\nend\n" };
        assert_eq!(text, want);
    }

    /// 공식 앱의 CLI 폴더: 가장 새 버전 아래의 해시 폴더.
    #[test]
    fn claude_app_cli_picks_newest_version() {
        let root = std::env::temp_dir().join(format!("ao-plat-test-{}", std::process::id()));
        for v in ["2.1.9", "2.1.321", "2.1.40"] {
            std::fs::create_dir_all(root.join(v).join("h1")).unwrap();
        }
        let got = claude_app_cli(&root);
        std::fs::remove_dir_all(&root).unwrap();
        assert_eq!(got, vec![root.join("2.1.321").join("h1")]);
    }
}

#[derive(Clone, serde::Serialize)]
pub struct BrowserApp {
    pub id: &'static str,
    pub name: &'static str,
    #[serde(skip)]
    pub executable: PathBuf,
}

pub fn browser_command(app: &BrowserApp) -> std::io::Result<Command> {
    #[cfg(target_os = "macos")]
    {
        let bundle = app
            .executable
            .ancestors()
            .find(|path| path.extension().is_some_and(|ext| ext == "app"))
            .ok_or_else(|| std::io::Error::other("missing browser app bundle"))?;
        let mut command = Command::new("/usr/bin/open");
        command.args(["-n", "-g", "-a"]).arg(bundle).arg("--args");
        Ok(command)
    }
    #[cfg(not(target_os = "macos"))]
    Ok(Command::new(&app.executable))
}

fn browser_candidates(
    mac_roots: &[PathBuf],
    windows_roots: &[Option<PathBuf>; 3],
    windows: bool,
) -> Vec<BrowserApp> {
    let mut candidates = Vec::new();
    for (id, name, windows_path, order) in [
        ("chrome", "Chrome", r"Google\Chrome\Application\chrome.exe", [0, 1, 2]),
        ("edge", "Edge", r"Microsoft\Edge\Application\msedge.exe", [1, 0, 2]),
        ("brave", "Brave", r"BraveSoftware\Brave-Browser\Application\brave.exe", [0, 1, 2]),
    ] {
        let paths: Vec<_> = if windows {
            order.iter()
                .filter_map(|i| windows_roots[*i].as_ref())
                .map(|root| root.join(windows_path))
                .collect()
        } else {
            let app = match id {
                "chrome" => "Google Chrome",
                "edge" => "Microsoft Edge",
                _ => "Brave Browser",
            };
            mac_roots.iter()
                .map(|root| root.join(format!("{app}.app/Contents/MacOS/{app}")))
                .collect()
        };
        candidates.extend(paths.into_iter().map(|executable| BrowserApp { id, name, executable }));
    }
    candidates
}

pub fn browsers() -> Vec<BrowserApp> {
    let roots = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
        .map(|key| std::env::var_os(key).filter(|path| !path.is_empty()).map(PathBuf::from));
    let mut mac_roots = vec![PathBuf::from("/Applications")];
    let user = home();
    if user.is_absolute() {
        mac_roots.push(user.join("Applications"));
    }
    let mut apps = Vec::<BrowserApp>::new();
    for candidate in browser_candidates(&mac_roots, &roots, cfg!(windows)) {
        if candidate.executable.is_file() && !apps.iter().any(|app| app.id == candidate.id) {
            apps.push(candidate);
        }
    }
    apps
}

#[test]
fn browser_paths_follow_platform_install_order() {
    let mac = browser_candidates(&["/Applications".into(), "/user/Applications".into()], &[None, None, None], false);
    assert_eq!(mac.iter().map(|app| app.id).collect::<Vec<_>>(), ["chrome", "chrome", "edge", "edge", "brave", "brave"]);
    assert_eq!(mac[1].executable, Path::new("/user/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"));
    let windows = browser_candidates(&[], &[Some("pf".into()), Some("pf86".into()), Some("local".into())], true);
    assert_eq!(windows[2].executable, Path::new("local").join(r"Google\Chrome\Application\chrome.exe"));
    assert_eq!(windows[3].executable, Path::new("pf86").join(r"Microsoft\Edge\Application\msedge.exe"));
    assert_eq!(windows[8].executable, Path::new("local").join(r"BraveSoftware\Brave-Browser\Application\brave.exe"));
}
