use std::{
    os::{fd::AsRawFd, unix::process::CommandExt},
    process::{Child, Command},
};

// 프록시를 쓰면 앱과 분리된 도우미가 소켓으로 계속 요청을 받는다.
pub fn configure(cmd: &mut Command) -> &mut Command {
    cmd.env_clear()
        .env("HOME", crate::plat::home())
        .env("PATH", "/usr/bin:/bin")
        .env("OPEN_COMPUTER_USE_DISABLE_APP_AGENT_PROXY", "1")
        .env("OPEN_COMPUTER_USE_VISUAL_CURSOR", "0")
        .env(
            "OPEN_COMPUTER_USE_CONFIG_FILE",
            "/var/empty/office-ocu.json",
        )
}

pub struct Group;
impl Group {
    pub fn new(cmd: &mut Command, step: &super::Step) -> super::Result<Self> {
        configure(cmd);
        let fd = step.lock.as_raw_fd();
        // 부모가 강제로 종료돼도 파이프 EOF로 자식이 끝나기 전까지 잠금을 유지한다.
        unsafe {
            cmd.pre_exec(move || {
                if libc::fcntl(fd, libc::F_SETFD, 0) < 0 {
                    return Err(std::io::Error::last_os_error());
                }
                Ok(())
            });
        }
        Ok(Self)
    }

    pub fn stop(&mut self, child: &mut Child) -> bool {
        let _ = child.kill();
        child.wait().is_ok()
    }
}
