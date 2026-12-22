//! 클로드가 쓰기 도중 만든 빈 .claude/.cc-writes만 정리한다.
use std::fs::File;
use std::io;
use std::os::fd::{AsRawFd, FromRawFd};
use std::os::unix::fs::OpenOptionsExt;

fn config(room: &File) -> io::Result<File> {
    let flags = libc::O_RDONLY | libc::O_CLOEXEC | libc::O_DIRECTORY | libc::O_NOFOLLOW;
    // 방이 바뀌거나 .claude가 링크로 바뀌어도 새 경로를 따라가지 않는다.
    let fd = unsafe { libc::openat(room.as_raw_fd(), c".claude".as_ptr(), flags) };
    if fd < 0 {
        return Err(io::Error::last_os_error());
    }
    // openat이 새로 연 핸들을 File에 한 번만 넘긴다.
    Ok(unsafe { File::from_raw_fd(fd) })
}

pub fn before(cmd: &str, args: &[String], cwd: Option<&str>) -> Option<File> {
    if cmd != "claude"
        || !args
            .windows(2)
            .any(|a| a == ["--permission-mode", "acceptEdits"])
    {
        return None;
    }
    let room = File::options()
        .read(true)
        .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW)
        .open(cwd?)
        .ok()?;
    match config(&room) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Some(room),
        _ => None,
    }
}

pub fn finish(room: File) {
    let Ok(dir) = config(&room) else { return };
    // 두 호출 모두 열린 폴더 바로 아래의 고정 이름만 쓴다. 비어 있지 않거나 링크면 OS가 거절한다.
    unsafe {
        if libc::unlinkat(dir.as_raw_fd(), c".cc-writes".as_ptr(), libc::AT_REMOVEDIR) == 0 {
            libc::unlinkat(room.as_raw_fd(), c".claude".as_ptr(), libc::AT_REMOVEDIR);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::symlink};

    #[test]
    fn only_new_empty_pair() {
        let root = std::env::temp_dir().join(format!("office-scratch-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let dir = root.join(".claude");
        let leaf = dir.join(".cc-writes");
        let args = ["--permission-mode".into(), "acceptEdits".into()];
        let start = || before("claude", &args, root.to_str()).unwrap();
        assert!(before("codex", &args, root.to_str()).is_none());
        assert!(before("claude", &[], root.to_str()).is_none());
        let room = start();
        fs::create_dir_all(&leaf).unwrap();
        assert!(before("claude", &args, root.to_str()).is_none());
        finish(room);
        assert!(!dir.exists());

        let room = start();
        let outside = root.join("other");
        fs::create_dir_all(outside.join(".cc-writes")).unwrap();
        symlink(&outside, &dir).unwrap();
        finish(room);
        assert!(leaf.is_dir());
        fs::remove_file(&dir).unwrap();

        let room = start();
        fs::create_dir_all(&leaf).unwrap();
        fs::write(leaf.join("keep"), "text").unwrap();
        finish(room);
        assert_eq!(fs::read(leaf.join("keep")).unwrap(), b"text");
        fs::remove_dir_all(root).unwrap();
    }
}
