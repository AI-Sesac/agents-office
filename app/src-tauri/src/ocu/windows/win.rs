use super::{Desktop, Target};
use std::{mem, ptr::null_mut};
use windows_sys::Win32::{
    Foundation::{CloseHandle, FILETIME, HWND, LPARAM, RECT},
    Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation},
    System::{RemoteDesktop::*, StationsAndDesktops::*, Threading::*},
    UI::WindowsAndMessaging::*,
};

fn active() -> bool {
    // 잠금 화면과 연결이 끊긴 세션에서는 화면을 읽거나 조작하지 않는다.
    unsafe {
        let mut data = null_mut();
        let mut size = 0;
        if WTSQuerySessionInformationW(
            null_mut(),
            WTS_CURRENT_SESSION,
            WTSConnectState,
            &mut data,
            &mut size,
        ) == 0
        {
            return false;
        }
        let ok = !data.is_null() && size >= 4 && data.cast::<i32>().read_unaligned() == WTSActive;
        WTSFreeMemory(data.cast());
        if !ok {
            return false;
        }
        let desktop = OpenInputDesktop(0, 0, DESKTOP_READOBJECTS);
        if desktop.is_null() {
            return false;
        }
        CloseDesktop(desktop);
        true
    }
}

fn identify(hwnd: HWND, filter: Option<u32>) -> Option<Target> {
    // EnumWindows가 돌려준 핸들은 빌린 값이다. 여기서 연 프로세스와 토큰만 닫는다.
    unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0
            || pid == std::process::id()
            || filter.is_some_and(|p| p != pid)
            || IsWindowVisible(hwnd) == 0
            || IsIconic(hwnd) != 0
            || !GetWindow(hwnd, GW_OWNER).is_null()
        {
            return None;
        }
        let mut title = [0u16; 256];
        let n = GetWindowTextW(hwnd, title.as_mut_ptr(), title.len() as i32);
        let mut r = RECT::default();
        if n <= 0 || GetWindowRect(hwnd, &mut r) == 0 {
            return None;
        }
        let (path, started) = process_info(pid)?;
        Some(Target {
            app: path.file_stem()?.to_str()?.to_owned(),
            path,
            pid,
            started,
            window: hwnd as usize as u64,
            title: String::from_utf16_lossy(&title[..n as usize]),
            bounds: [
                r.left,
                r.top,
                r.right.saturating_sub(r.left),
                r.bottom.saturating_sub(r.top),
            ],
        })
    }
}

pub(super) fn desktop(filter: Option<u32>) -> Result<Desktop, &'static str> {
    if !active() {
        return Err("ocu_desktop");
    }
    struct Scan {
        filter: Option<u32>,
        data: Desktop,
    }
    unsafe extern "system" fn visit(hwnd: HWND, arg: LPARAM) -> i32 {
        // EnumWindows는 이 스레드에서 동기적으로 콜백을 부른다.
        let scan = unsafe { &mut *(arg as *mut Scan) };
        if let Some(t) = identify(hwnd, scan.filter) {
            scan.data.list.push(t);
        }
        1
    }
    let mut scan = Scan {
        filter,
        data: Desktop::default(),
    };
    unsafe {
        if EnumWindows(Some(visit), (&mut scan as *mut Scan) as LPARAM) == 0 {
            return Err("ocu_desktop");
        }
        let front = GetForegroundWindow();
        GetWindowThreadProcessId(front, &mut scan.data.front);
        scan.data.window = front as u64;
    }
    Ok(scan.data)
}

// 전역 키 입력은 쓰지 않는다. 승인한 창 안에서 클릭한 편집 컨트롤에만 문자를 보낸다.
pub(in crate::ocu) fn type_at(
    step: &crate::ocu::control::Step,
    x: u32,
    y: u32,
    text: &str,
) -> Result<(), &'static str> {
    let t = &step.target;
    let root = t.window as HWND;
    let mut child: HWND = null_mut();
    for ch in text.encode_utf16() {
        if step.cancelled() || !active() {
            return Err("ocu_cancelled");
        }
        unsafe {
            let mut info = GUITHREADINFO {
                cbSize: mem::size_of::<GUITHREADINFO>() as u32,
                ..Default::default()
            };
            if GetForegroundWindow() != root
                || GetGUIThreadInfo(0, &mut info) == 0
                || info.hwndFocus.is_null()
                || GetAncestor(info.hwndFocus, GA_ROOT) != root
            {
                return Err("ocu_focus");
            }
            let mut pid = 0;
            GetWindowThreadProcessId(info.hwndFocus, &mut pid);
            if pid != t.pid {
                return Err("ocu_focus");
            }
            if child.is_null() {
                child = info.hwndFocus;
                let mut class = [0u16; 128];
                let n = GetClassNameW(child, class.as_mut_ptr(), 128);
                let name = String::from_utf16_lossy(&class[..n as usize]).to_lowercase();
                let mut rect: RECT = mem::zeroed();
                let (px, py) = (t.bounds[0] + x as i32, t.bounds[1] + y as i32);
                let edit = name == "edit" || name.starts_with("windowsforms10.edit.");
                if !(name == "flutterview" || edit)
                    || (edit && GetWindowLongW(child, GWL_STYLE) & ES_PASSWORD != 0)
                    || GetWindowRect(child, &mut rect) == 0
                    || !(rect.left..rect.right).contains(&px)
                    || !(rect.top..rect.bottom).contains(&py)
                {
                    return Err("ocu_focus");
                }
            }
            if child != info.hwndFocus
                || SendMessageTimeoutW(
                    child,
                    WM_CHAR,
                    ch as usize,
                    1,
                    SMTO_ABORTIFHUNG | SMTO_BLOCK,
                    200,
                    null_mut(),
                ) == 0
            {
                return Err("ocu_unknown");
            }
        }
    }
    Ok(())
}

fn process_info(pid: u32) -> Option<(std::path::PathBuf, u64)> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return None;
        }
        let mut token = null_mut();
        let mut buf = [0u16; 4096];
        let mut len = buf.len() as u32;
        let mut start = FILETIME::default();
        let mut end = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        let ok = QueryFullProcessImageNameW(process, 0, buf.as_mut_ptr(), &mut len) != 0
            && GetProcessTimes(process, &mut start, &mut end, &mut kernel, &mut user) != 0
            && OpenProcessToken(process, TOKEN_QUERY, &mut token) != 0;
        CloseHandle(process);
        if !ok {
            return None;
        }
        let mut elevated = TOKEN_ELEVATION::default();
        let mut size = 0;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            (&mut elevated as *mut TOKEN_ELEVATION).cast(),
            mem::size_of_val(&elevated) as u32,
            &mut size,
        );
        CloseHandle(token);
        if ok == 0 || elevated.TokenIsElevated != 0 {
            return None;
        }
        let path = std::path::PathBuf::from(String::from_utf16(&buf[..len as usize]).ok()?)
            .canonicalize()
            .ok()?;
        Some((
            path,
            ((start.dwHighDateTime as u64) << 32) | start.dwLowDateTime as u64,
        ))
    }
}

// WebView2는 별도 프로세스다. 창 클래스나 실행 파일 이름만으로 신뢰하지 않는다.
pub(super) fn webview_child(t: &Target, pid: u32) -> bool {
    use windows_sys::Win32::{Foundation::INVALID_HANDLE_VALUE, System::Diagnostics::ToolHelp::*};
    let Some((path, started)) = process_info(pid) else {
        return false;
    };
    let Some(programs) = std::env::var_os("ProgramFiles(x86)") else {
        return false;
    };
    let Ok(base) = std::path::PathBuf::from(programs)
        .join(r"Microsoft\EdgeWebView\Application")
        .canonicalize()
    else {
        return false;
    };
    if started < t.started
        || path.ancestors().nth(2) != Some(&base)
        || !path.ends_with("msedgewebview2.exe")
    {
        return false;
    }
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return false;
        }
        let mut entry: PROCESSENTRY32W = mem::zeroed();
        entry.dwSize = mem::size_of_val(&entry) as u32;
        let mut more = Process32FirstW(snapshot, &mut entry);
        while more != 0 && entry.th32ProcessID != pid {
            more = Process32NextW(snapshot, &mut entry);
        }
        CloseHandle(snapshot);
        more != 0 && entry.th32ParentProcessID == t.pid
    }
}
