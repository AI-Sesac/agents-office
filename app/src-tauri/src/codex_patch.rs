//! 코덱스 app-server가 승인을 요청한 파일 변경 가운데 묻지 않고 허용할 것을 고른다.
//! 방 안의 새 파일과 작은 글 수정만 허용하고, 하나라도 확실하지 않으면 묶음 전체를 거절한다.
//! 판정한 뒤 실제로 쓰기 전에 파일이 바뀌는 것까지는 막지 못한다.
use serde_json::Value;
use std::collections::HashSet;
use std::fs::{self, Metadata};
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};

pub const MAX_BYTES: usize = 1024 * 1024;
/// 바뀌어 사라지는 글자(공백 제외). 짧은 교정은 파일 크기와 무관하게, 그보다 크면 원문의 절반 미만일 때만 허용한다.
const SHORT_EDIT: usize = 20;
const MAX_LOST: usize = 400;

pub fn allow(root: &Path, changes: &Value) -> bool {
    check(root, changes).is_some()
}

fn room_path(root: &Path) -> Option<PathBuf> {
    let real = root.canonicalize().ok().filter(|_| root.is_absolute())?;
    // AI와 도구의 설정 폴더(~/.codex 등)를 방으로 열었으면 모두 거절한다.
    if real
        .components()
        .any(|c| c.as_os_str().to_string_lossy().starts_with('.'))
    {
        return None;
    }
    Some(real)
}

fn check(root: &Path, changes: &Value) -> Option<()> {
    let real = room_path(root)?;
    let changes = changes.as_array().filter(|c| !c.is_empty())?;
    let mut seen = HashSet::new();
    for change in changes {
        let path = change["path"].as_str()?;
        let diff = change["diff"].as_str()?;
        let kind = change["kind"].as_object()?;
        // move_path처럼 종류 말고 다른 값이 있으면 단순한 변경이 아니다.
        if kind.iter().any(|(k, v)| k != "type" && !v.is_null())
            || !seen.insert(path.to_lowercase())
            || diff.len() > MAX_BYTES
            || diff.contains('\0')
        {
            return None;
        }
        let found = target(root, &real, Path::new(path))?;
        match (kind.get("type")?.as_str()?, found) {
            ("add", None) => {}
            ("update", Some(meta)) if plain_file(&meta, path) => {
                let old = fs::read_to_string(path).ok()?;
                if old.contains('\0') {
                    return None;
                }
                small_edit(&old, diff)?;
            }
            _ => return None,
        }
    }
    Some(())
}

/// 방 안의 일반 경로인지 보고, 이미 있으면 그 정보를 준다. 바깥 None은 거절, 안쪽 None은 없는 파일.
fn target(root: &Path, real: &Path, path: &Path) -> Option<Option<Metadata>> {
    let rel = path
        .strip_prefix(root)
        .or_else(|_| path.strip_prefix(real))
        .ok()?;
    let mut at = real.to_path_buf();
    let mut parts = rel.components().peekable();
    loop {
        let Component::Normal(name) = parts.next()? else {
            return None;
        };
        if protected(name.to_str()?)
            || (name.to_str()?.eq_ignore_ascii_case("browser")
                && at.ends_with("com.cheng80.agents-office"))
        {
            return None;
        }
        at.push(name);
        let meta = match fs::symlink_metadata(&at) {
            Ok(meta) => Some(meta),
            Err(e) if e.kind() == ErrorKind::NotFound => None,
            Err(_) => return None,
        };
        #[cfg(windows)]
        if meta
            .as_ref()
            .is_some_and(|m| std::os::windows::fs::MetadataExt::file_attributes(m) & 0x400 != 0)
        {
            return None;
        }
        if parts.peek().is_none() {
            return Some(meta);
        }
        // 링크와 윈도우 정션은 is_dir이 아니다.
        if meta.is_some_and(|m| !m.is_dir()) {
            return None;
        }
    }
}

fn protected(name: &str) -> bool {
    let name = name.to_lowercase();
    // 점으로 시작하는 설정. 윈도우에서 다른 이름을 가리키는 표기(끝의 점과 공백, 스트림, 짧은 이름)도 막는다.
    name.starts_with('.')
        || name.ends_with(['.', ' '])
        || name.contains([':', '~'])
        || ["credential", "secret", "id_rsa", "id_ed25519"]
            .iter()
            .any(|s| name.starts_with(s))
        || [".env", ".pem", ".key", ".p12", ".pfx"]
            .iter()
            .any(|s| name.ends_with(s))
        || matches!(
            name.as_str(),
            "agents.md"
                | "agents.override.md"
                | "claude.md"
                | "gemini.md"
                | "keychains"
                | "launchagents"
                | "launchdaemons"
                | "appdata"
        )
}

fn plain_file(meta: &Metadata, _path: &str) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::{
            BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle,
        };
        let Ok(file) = fs::File::open(_path) else {
            return false;
        };
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        // 열린 파일의 링크 수를 확인한다. 경로만으로는 다른 이름으로 연결된 원본을 구별할 수 없다.
        if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0
            || info.nNumberOfLinks != 1
        {
            return false;
        }
    }
    // 하드 링크는 방 밖의 파일과 이어져 있을 수 있다.
    #[cfg(unix)]
    if std::os::unix::fs::MetadataExt::nlink(meta) != 1 {
        return false;
    }
    meta.is_file() && meta.len() <= MAX_BYTES as u64
}

/// 방 기준 상대 경로에 이미 있는 것의 경로와 정보. 보호한 이름, 링크, 방 밖은 거절한다.
fn found(root: &Path, name: &str) -> Option<(PathBuf, Metadata)> {
    let real = room_path(root)?;
    if Path::new(name).is_absolute() {
        return None;
    }
    let path = root.join(name);
    let meta = target(root, &real, &path)??;
    Some((path, meta))
}

/// `found`가 확인한 것이 일반 UTF-8 글 파일일 때만 읽는다. 폴더는 거절한다.
fn read_file(path: &Path, meta: &Metadata) -> Option<String> {
    if !plain_file(meta, path.to_str()?) {
        return None;
    }
    fs::read_to_string(path)
        .ok()
        .filter(|s| !s.contains('\0') && s.len() <= MAX_BYTES)
}

/// 방 안의 글 파일 하나의 글자 수. 읽는 조건은 `read`와 같고 내용은 돌려주지 않는다.
/// 화면 쪽의 `Array.from(body.replaceAll("\r\n", "\n").trim()).length`와 같은 값이다.
pub fn length(root: &Path, name: &str) -> Option<usize> {
    let (path, meta) = found(root, name)?;
    let body = read_file(&path, &meta)?.replace("\r\n", "\n");
    // JS의 trim은 BOM을 빼고 U+0085는 남긴다. Rust의 공백 판정은 그 반대다.
    let blank = |c: char| c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}');
    Some(body.trim_matches(blank).chars().count())
}

/// 셸을 쓰지 않고 방 안의 일반 글 파일이나 한 단계의 목록만 읽는다.
pub fn read(root: &Path, name: &str) -> Option<String> {
    let path = if name == "." {
        room_path(root)?;
        root.to_path_buf()
    } else {
        let (path, meta) = found(root, name)?;
        if !meta.is_dir() {
            return read_file(&path, &meta);
        }
        path
    };
    let mut names = Vec::new();
    for entry in fs::read_dir(path).ok()?.take(1000) {
        let entry = entry.ok()?;
        let name = entry.file_name().into_string().ok()?;
        if !protected(&name) {
            names.push(name);
        }
    }
    serde_json::to_string(&names).ok()
}

/// diff가 지금 파일과 맞고, 내용을 조금만 바꾸는지 본다.
fn small_edit(old: &str, diff: &str) -> Option<()> {
    let lines: Vec<&str> = old.lines().collect();
    let mut rest = diff.lines();
    let (mut at, mut lost, mut hunks) = (0, 0, 0);
    while let Some(head) = rest.next() {
        // 끝의 빈 줄과 "\ No newline at end of file".
        if hunks > 0 && (head.is_empty() || head.starts_with('\\')) {
            continue;
        }
        let (ranges, _) = head.strip_prefix("@@ -")?.split_once(" @@")?;
        let (before, after) = ranges.split_once(" +")?;
        let (start, mut left) = range(before)?;
        let (_, mut right) = range(after)?;
        // 길이가 0이면 시작 번호는 끼워 넣을 자리의 앞줄이다.
        let start = if left == 0 {
            start
        } else {
            start.checked_sub(1)?
        };
        if start < at || start > lines.len() {
            return None;
        }
        at = start;
        hunks += 1;
        let (mut minus, mut plus) = (vec![], vec![]);
        while left > 0 || right > 0 {
            let line = rest.next()?;
            if line.starts_with('\\') {
                continue;
            }
            let (sign, text) = (line.get(..1)?, line.get(1..)?);
            if sign != "+" {
                if *lines.get(at)? != text {
                    return None;
                }
                at += 1;
                left = left.checked_sub(1)?;
            }
            if sign != "-" {
                right = right.checked_sub(1)?;
            }
            match sign {
                "-" => minus.push(text),
                "+" => plus.push(text),
                " " => {
                    lost += block_loss(&minus, &plus)?;
                    minus.clear();
                    plus.clear();
                }
                _ => return None,
            }
        }
        lost += block_loss(&minus, &plus)?;
    }
    let small = lost <= SHORT_EDIT || (lost <= MAX_LOST && lost * 2 < letters(old).len());
    (hunks > 0 && small).then_some(())
}

fn range(s: &str) -> Option<(usize, usize)> {
    let (start, len) = s.split_once(',').unwrap_or((s, "1"));
    Some((start.parse().ok()?, len.parse().ok()?))
}

fn letters(s: &str) -> Vec<char> {
    s.chars().filter(|c| !c.is_whitespace()).collect()
}

/// 이어진 변경 한 덩어리에서 사라지는 글자 수. 줄이 줄거나 글이 절반 넘게 줄면 None.
fn block_loss(minus: &[&str], plus: &[&str]) -> Option<usize> {
    let filled = |lines: &[&str]| lines.iter().filter(|l| !l.trim().is_empty()).count();
    let (old, new) = (minus.concat(), plus.concat());
    if filled(minus) > filled(plus) || letters(&old).len() > letters(&new).len() * 2 {
        return None;
    }
    // 줄 수가 같으면 줄끼리 견준다. 표의 여러 줄에서 값만 고친 것을 통째로 바꾼 것으로 세지 않는다.
    Some(if minus.len() == plus.len() {
        minus.iter().zip(plus).map(|(a, b)| replaced(a, b)).sum()
    } else {
        replaced(&old, &new)
    })
}

/// 앞뒤의 같은 부분을 뺀, 바뀌어 사라지는 글자 수.
fn replaced(old: &str, new: &str) -> usize {
    let (old, new) = (letters(old), letters(new));
    let head = old.iter().zip(&new).take_while(|(a, b)| a == b).count();
    let (old, new) = (&old[head..], &new[head..]);
    let tail = old
        .iter()
        .rev()
        .zip(new.iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    old.len() - tail
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    struct Room(PathBuf);

    impl Room {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir()
                .join(format!("office-codex-patch-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(dir.join("방")).unwrap();
            Self(dir)
        }
        fn root(&self) -> PathBuf {
            self.0.join("방")
        }
        fn put(&self, name: &str, text: &str) {
            fs::write(self.root().join(name), text).unwrap();
        }
        fn item(&self, kind: &str, name: &str, diff: &str) -> Value {
            json!({"path": self.root().join(name), "kind": {"type": kind, "move_path": null}, "diff": diff})
        }
        fn allows(&self, kind: &str, name: &str, diff: &str) -> bool {
            allow(&self.root(), &json!([self.item(kind, name, diff)]))
        }
        /// 파일을 old로 두고 diff를 묻는다.
        fn edits(&self, old: &str, diff: &str) -> bool {
            self.put("글.txt", old);
            self.allows("update", "글.txt", diff)
        }
    }

    impl Drop for Room {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    const PRICE: &str = "@@ -1 +1 @@\n-11900\n+12000\n";

    #[test]
    fn read_is_limited_to_the_room() {
        let room = Room::new("read");
        room.put("글.txt", "내용");
        room.put(".env", "hidden");
        assert_eq!(read(&room.root(), "글.txt").as_deref(), Some("내용"));
        assert_eq!(read(&room.root(), ".").as_deref(), Some(r#"["글.txt"]"#));
        for path in ["../방/글.txt", ".env", "/tmp"] {
            assert!(read(&room.root(), path).is_none());
        }
    }

    #[test]
    fn length_counts_like_the_screen_and_only_plain_files() {
        let room = Room::new("length");
        let root = room.root();
        // 기대값은 Node에서 Array.from(body.replaceAll("\r\n","\n").trim()).length로 확인했다.
        for (body, expected) in [
            ("", 0),
            (" \r\n\t", 0),
            ("안녕 하세요\n", 6),
            ("\u{feff}첫 줄\r\n둘째 줄\r\n", 8),
            ("a\rb", 3),
            ("👍🏽 e\u{301}", 5),
            ("\u{3000}가\u{85}\u{a0}", 2),
        ] {
            room.put("글.txt", body);
            assert_eq!(length(&root, "글.txt"), Some(expected), "{body:?}");
        }
        // 실제로 검토와 팀장이 67자라고 알린 길이.
        room.put("글.txt", &format!("{}\n", "가 나".repeat(25)));
        assert_eq!(length(&root, "글.txt"), Some(75));

        room.put(".env", "hidden");
        room.put("AGENTS.md", "규칙");
        room.put("빈칸.txt", "a\0b");
        fs::write(root.join("옛글.txt"), [0xB0, 0xA1]).unwrap();
        fs::write(root.join("큰글.txt"), "a".repeat(MAX_BYTES + 1)).unwrap();
        fs::create_dir(root.join("폴더.txt")).unwrap();
        fs::write(room.0.join("밖.txt"), "밖").unwrap();
        for name in [
            "",
            ".",
            "없음.txt",
            ".env",
            "AGENTS.md",
            "빈칸.txt",
            "옛글.txt",
            "큰글.txt",
            "폴더.txt",
            "../밖.txt",
        ] {
            assert_eq!(length(&root, name), None, "{name}");
        }
        assert_eq!(length(&root, root.join("글.txt").to_str().unwrap()), None);
    }

    #[test]
    fn allows_new_files_and_small_edits() {
        let room = Room::new("small");
        assert!(room.allows("add", "안내문.md", "# 안내\n"));
        assert!(room.allows("add", "새 폴더/계산.js", "console.log(1)\n"));
        assert!(room.edits("11900\n", PRICE));
        assert!(room.edits("11900\r\n", PRICE));
        assert!(room.edits(
            "11900",
            "@@ -1 +1 @@\n-11900\n\\ No newline at end of file\n+12000\n"
        ));
        assert!(room.edits(
            "제목\n내일 뵙겠읍니다.\n끝\n",
            "@@ -1,3 +1,3 @@\n 제목\n-내일 뵙겠읍니다.\n+내일 뵙겠습니다.\n 끝\n"
        ));
        assert!(room.edits("하나\n둘\n", "@@ -2 +2,2 @@\n 둘\n+셋\n"));
        assert!(room.edits("하나\n둘\n", "@@ -1,0 +2 @@\n+사이\n"));
        assert!(room.edits("", "@@ -0,0 +1 @@\n+첫 줄\n"));
        assert!(room.edits(
            "아메리카노 한 잔 3000원\n카페라테 한 잔 4000원\n",
            "@@ -1,2 +1,2 @@\n-아메리카노 한 잔 3000원\n-카페라테 한 잔 4000원\n+아메리카노 한 잔 3500원\n+카페라테 한 잔 4500원\n"
        ));
    }

    #[test]
    fn rejects_loss() {
        let room = Room::new("loss");
        assert!(!room.edits("11900\n", "@@ -1 +0,0 @@\n-11900\n"));
        assert!(!room.edits("11900\n", "@@ -1 +1 @@\n-11900\n+\n"));
        assert!(!room.edits("11900\n", "@@ -1 +1 @@\n-11900\n+x\n"));
        assert!(!room.edits("하나\n둘\n셋\n", "@@ -1,3 +1,2 @@\n 하나\n-둘\n 셋\n"));
        // 글자 수가 같아도 전부 바꾸면 묻는다.
        let (a, b) = ("가".repeat(30), "나".repeat(30));
        assert!(!room.edits(&a, &format!("@@ -1 +1 @@\n-{a}\n+{b}\n")));
        // 큰 파일의 일부라도 많이 바꾸면 묻는다.
        let (a, b) = ("가".repeat(401), "나".repeat(401));
        let old = format!("{a}\n{}\n", "다".repeat(2000));
        assert!(!room.edits(&old, &format!("@@ -1 +1 @@\n-{a}\n+{b}\n")));
    }

    #[test]
    fn rejects_other_kinds_and_mixed_changes() {
        let room = Room::new("kinds");
        room.put("a.txt", "11900\n");
        let root = room.root();
        assert!(!room.allows("delete", "a.txt", "11900\n"));
        assert!(!room.allows("add", "a.txt", "12000\n"));
        assert!(!room.allows("update", "없음.txt", PRICE));
        assert!(!room.allows("rename", "a.txt", PRICE));
        let moved = json!([{"path": root.join("a.txt"), "kind": {"type": "update", "move_path": root.join("b.txt")}, "diff": PRICE}]);
        assert!(!allow(&root, &moved));
        let edit = room.item("update", "a.txt", PRICE);
        assert!(allow(
            &root,
            &json!([edit, room.item("add", "b.txt", "새 글\n")])
        ));
        assert!(!allow(
            &root,
            &json!([edit, room.item("delete", "a.txt", "")])
        ));
        assert!(!allow(
            &root,
            &json!([
                room.item("add", "b.txt", "새 글\n"),
                room.item("add", ".env", "")
            ])
        ));
        assert!(!allow(&root, &json!([edit, edit])));
    }

    #[test]
    fn rejects_when_the_patch_does_not_parse_or_match() {
        let room = Room::new("parse");
        for diff in [
            "",
            "11900",
            "@@ 1 @@\n-11900\n+12000\n",
            "@@ -1,2 +1 @@\n-11900\n+12000\n",
            "@@ -1 +1 @@\n-11800\n+12000\n",
            "@@ -2 +2 @@\n-11900\n+12000\n",
            "@@ -1 +1 @@\n-11900\n+12000\n+13000\n",
            "@@ -1 +1 @@\n-11900\n+12000\n\nMoved to: b.txt",
            "@@ -1 +1 @@\n가11900\n+12000\n",
        ] {
            assert!(!room.edits("11900\n", diff), "{diff}");
        }
        let root = room.root();
        for changes in [
            json!(null),
            json!([]),
            json!([null]),
            json!([{"path": root.join("b.txt")}]),
        ] {
            assert!(!allow(&root, &changes), "{changes}");
        }
        fs::write(root.join("글.txt"), [0xB0, 0xA1]).unwrap();
        assert!(!room.allows("update", "글.txt", PRICE));
    }

    #[test]
    fn rejects_protected_and_outside_paths() {
        let room = Room::new("paths");
        for name in [
            ".env",
            ".git/config",
            "sub/.codex/config.toml",
            "AGENTS.md",
            "Claude.md",
            "prod.env",
            "secrets.json",
            "server.key",
            "GIT~1/config",
            "a.txt:b",
            "../밖.txt",
            "sub/../../밖.txt",
            "",
        ] {
            assert!(!room.allows("add", name, "x\n"), "{name}");
        }
        let relative = json!([{"path": "a.txt", "kind": {"type": "add"}, "diff": "x\n"}]);
        assert!(!allow(&room.root(), &relative));
        // 이름의 앞부분만 같은 옆 폴더.
        assert!(!room.allows("add", "../방2/a.txt", "x\n"));
        let hidden = room.0.join(".codex");
        fs::create_dir(&hidden).unwrap();
        let inside =
            json!([{"path": hidden.join("a.txt"), "kind": {"type": "add"}, "diff": "x\n"}]);
        assert!(!allow(&hidden, &inside));
        assert!(read(&hidden, ".").is_none());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_links() {
        use std::os::unix::fs::symlink;
        let room = Room::new("links");
        let root = room.root();
        room.put("a.txt", "11900\n");
        symlink("a.txt", root.join("link.txt")).unwrap();
        symlink("없음", root.join("broken.txt")).unwrap();
        symlink(&room.0, root.join("out")).unwrap();
        assert!(room.allows("update", "a.txt", PRICE));
        assert!(!room.allows("update", "link.txt", PRICE));
        assert!(!room.allows("add", "broken.txt", "x\n"));
        assert!(!room.allows("add", "out/b.txt", "x\n"));
        assert_eq!(length(&root, "a.txt"), Some(5));
        fs::write(room.0.join("b.txt"), "밖").unwrap();
        assert_eq!(length(&root, "link.txt"), None);
        assert_eq!(length(&root, "out/b.txt"), None);
        fs::hard_link(root.join("a.txt"), room.0.join("same.txt")).unwrap();
        assert_eq!(length(&root, "a.txt"), None);
        assert!(!room.allows("update", "a.txt", PRICE));
    }
}
