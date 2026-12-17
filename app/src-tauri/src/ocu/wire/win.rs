use std::{
    mem,
    os::windows::{io::AsRawHandle, process::CommandExt},
    path::Path,
    process::{Child, Command},
    ptr::null_mut,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE},
    System::{Diagnostics::ToolHelp::*, JobObjects::*, Threading::*},
};

pub struct Group {
    job: HANDLE,
}
impl Drop for Group {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.job);
        }
    }
}

impl Group {
    pub fn new(cmd: &mut Command, _: &super::Step) -> super::Result<Self> {
        Self::prepare(cmd)
    }

    fn prepare(cmd: &mut Command) -> super::Result<Self> {
        cmd.env_clear()
            .creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED);
        for key in [
            "SystemRoot",
            "WINDIR",
            "SystemDrive",
            "USERPROFILE",
            "APPDATA",
            "LOCALAPPDATA",
            "PROGRAMDATA",
            "TEMP",
            "TMP",
        ] {
            if let Some(value) = std::env::var_os(key) {
                cmd.env(key, value);
            }
        }
        let root = std::env::var_os("SystemRoot").ok_or("ocu_start")?;
        let sys = Path::new(&root).join("System32");
        let ps = sys.join("WindowsPowerShell/v1.0");
        cmd.env("COMSPEC", sys.join("cmd.exe"))
            .env("PSModulePath", ps.join("Modules"))
            .env(
                "PATH",
                std::env::join_paths([ps, sys]).map_err(|_| "ocu_start")?,
            );
        // 이름 없는 Job을 쓰고 앱이 비정상 종료되어도 마지막 핸들과 함께 자손을 닫는다.
        unsafe {
            let job = CreateJobObjectW(null_mut(), std::ptr::null());
            if job.is_null() {
                return Err("ocu_start");
            }
            let group = Self { job };
            let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                mem::size_of_val(&limits) as u32,
            ) == 0
            {
                return Err("ocu_start");
            }
            Ok(group)
        }
    }
    pub fn attach(&self, child: &Child) -> super::Result<()> {
        // std::process는 주 스레드 핸들을 닫으므로 Job 등록 후 소유 PID를 확인해서 재개한다.
        unsafe {
            if AssignProcessToJobObject(self.job, child.as_raw_handle()) == 0 {
                return Err("ocu_start");
            }
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
            if snapshot == INVALID_HANDLE_VALUE {
                return Err("ocu_start");
            }
            let mut entry = THREADENTRY32 {
                dwSize: mem::size_of::<THREADENTRY32>() as u32,
                ..Default::default()
            };
            let mut found = Thread32First(snapshot, &mut entry);
            let mut tid = None;
            while found != 0 {
                if entry.th32OwnerProcessID == child.id()
                    && tid.replace(entry.th32ThreadID).is_some()
                {
                    tid = None;
                    break;
                }
                found = Thread32Next(snapshot, &mut entry);
            }
            CloseHandle(snapshot);
            let thread = OpenThread(
                THREAD_SUSPEND_RESUME | THREAD_QUERY_LIMITED_INFORMATION,
                0,
                tid.ok_or("ocu_start")?,
            );
            if thread.is_null() {
                return Err("ocu_start");
            }
            let ok = GetProcessIdOfThread(thread) == child.id() && ResumeThread(thread) == 1;
            CloseHandle(thread);
            ok.then_some(()).ok_or("ocu_start")
        }
    }
    pub fn stop(&mut self, child: &mut Child) -> bool {
        let killed = unsafe { TerminateJobObject(self.job, 1) } != 0;
        if !killed {
            let _ = child.kill();
        }
        let ended = child.wait().is_ok();
        let deadline = Instant::now() + Duration::from_secs(3);
        while Instant::now() < deadline {
            let mut info = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
            let ok = unsafe {
                QueryInformationJobObject(
                    self.job,
                    JobObjectBasicAccountingInformation,
                    (&mut info as *mut JOBOBJECT_BASIC_ACCOUNTING_INFORMATION).cast(),
                    mem::size_of_val(&info) as u32,
                    null_mut(),
                )
            };
            if ok == 0 {
                return false;
            }
            if info.ActiveProcesses == 0 {
                return ended && killed;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        false
    }
}

#[test]
fn suspended_helper_only_runs_inside_job_and_stops() {
    const CHILD: &str = "OFFICE_OCU_JOB_TEST";
    if std::env::var_os(CHILD).is_some() {
        let path =
            std::env::temp_dir().join(format!("office-job-probe-{}.txt", std::process::id()));
        std::fs::File::create_new(path).unwrap();
        std::thread::sleep(Duration::from_secs(8));
        return;
    }
    let mut cmd = Command::new(std::env::current_exe().unwrap());
    let mut group = Group::prepare(&mut cmd).unwrap();
    cmd.args([
        "--exact",
        "ocu::wire::win::suspended_helper_only_runs_inside_job_and_stops",
    ])
    .env(CHILD, "1");
    let mut child = cmd.spawn().unwrap();
    let path = std::env::temp_dir().join(format!("office-job-probe-{}.txt", child.id()));
    assert!(!path.exists());
    if group.attach(&child).is_err() {
        let _ = child.kill();
        let _ = child.wait();
        panic!("job assignment or resume");
    }
    let deadline = Instant::now() + Duration::from_secs(3);
    while !path.is_file() && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(30));
    }
    assert!(child.try_wait().unwrap().is_none());
    assert!(group.stop(&mut child));
    assert!(path.is_file());
    std::fs::remove_file(path).unwrap();
}
