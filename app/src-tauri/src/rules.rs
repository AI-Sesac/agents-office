//! 프로젝트(방의 폴더)의 지침 파일. AI마다 읽는 이름이 다르다: 클로드는 CLAUDE.md, 코덱스는 AGENTS.md,
//! 제미나이는 AGENTS.md와 GEMINI.md. 폴더에 그중 하나만 있으면 다른 AI는 프로젝트의 지침을 모른다.
//! 방에 켜진 AI가 읽는 이름으로, 없는 것만 채운다. 이미 있는 파일은 건드리지 않는다. (docs/기술명세.md 4.16)
use std::path::Path;

/// 찾는 순서이자 원본으로 삼는 순서.
const FILES: [&str; 3] = ["CLAUDE.md", "AGENTS.md", "GEMINI.md"];

/// 그 AI가 스스로 읽는 지침 파일의 이름. 앞의 것이 만들 때 쓰는 이름이다.
fn reads(ai: &str) -> &'static [&'static str] {
    match ai {
        "claude" => &["CLAUDE.md"],
        "codex" => &["AGENTS.md"],
        "gemini" => &["AGENTS.md", "GEMINI.md"],
        _ => &[],
    }
}

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Made {
    /// 만든 파일의 이름.
    pub made: String,
    /// 가리키는 원본의 이름.
    pub from: String,
    /// 만든 방식: link(바로가기), same(하드 링크), copy(사본).
    pub how: &'static str,
}

/// 끊어진 바로가기도 "있는 것"으로 친다. 덮어쓰지 않으려는 것이다.
fn present(dir: &Path, name: &str) -> bool {
    std::fs::symlink_metadata(dir.join(name)).is_ok()
}

/// 폴더에 지침 파일이 하나라도 있으면, 켜진 AI가 읽는 이름 가운데 없는 것을 원본을 가리키게 만든다.
pub fn sync(dir: &Path, ais: &[String]) -> Vec<Made> {
    let Some(source) = FILES.iter().copied().find(|f| present(dir, f)) else { return vec![] };
    let mut made = Vec::new();
    for ai in ais {
        let names = reads(ai);
        // 그 AI가 읽는 이름이 하나라도 있으면 됐다(앞의 AI를 위해 방금 만든 것 포함).
        let Some(target) = names.first().copied().filter(|_| !names.iter().any(|n| present(dir, n))) else { continue };
        if let Ok(how) = point(dir, target, source) {
            made.push(Made { made: target.to_string(), from: source.to_string(), how });
        }
    }
    made
}

/// 원본과 같은 내용이 읽히는 파일을 만든다. 되는 것 가운데 앞의 것을 쓴다(세 AI가 셋 다 따르는 것을 맥과 윈도우에서 실측, 2026-12-02).
/// - link: 바로가기(심볼릭 링크). 윈도우는 개발자 모드가 꺼져 있으면 권한이 없어 실패한다.
/// - same: 하드 링크. 같은 파일에 이름이 하나 더 붙는다. 권한이 필요 없다. 편집기가 파일을 바꿔치기로 저장하면 끊긴다.
/// - copy: 사본. 원본을 고쳐도 따라오지 않는다.
/// "원본을 읽어라"라는 글로 가리키는 방식은 쓰지 않는다. 윈도우의 코덱스가 따르지 않았다.
fn point(dir: &Path, target: &str, source: &str) -> std::io::Result<&'static str> {
    let to = dir.join(target);
    #[cfg(unix)]
    let linked = std::os::unix::fs::symlink(source, &to);
    #[cfg(windows)]
    let linked = std::os::windows::fs::symlink_file(source, &to);
    if linked.is_ok() {
        return Ok("link");
    }
    if std::fs::hard_link(dir.join(source), &to).is_ok() {
        return Ok("same");
    }
    // 그사이에 생겼으면 덮어쓰지 않는다.
    let body = std::fs::read(dir.join(source))?;
    use std::io::Write;
    std::fs::OpenOptions::new().write(true).create_new(true).open(&to)?.write_all(&body)?;
    Ok("copy")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn room(name: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("office-rules-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    fn ais(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn nothing_without_any_rule_file() {
        let d = room("none");
        assert_eq!(sync(&d, &ais(&["claude", "codex", "gemini"])), vec![]);
        assert_eq!(std::fs::read_dir(&d).unwrap().count(), 0);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn fills_only_what_the_rooms_ais_read() {
        let d = room("claude-md");
        std::fs::write(d.join("CLAUDE.md"), "프로젝트의 지침").unwrap();
        // 클로드만 있는 방: 만들 것이 없다.
        assert_eq!(sync(&d, &ais(&["claude"])), vec![]);
        // 코덱스와 제미나이가 있으면 AGENTS.md 하나로 둘 다 읽는다. GEMINI.md는 만들지 않는다.
        let made = sync(&d, &ais(&["claude", "codex", "gemini"]));
        assert_eq!(made.len(), 1);
        assert_eq!((made[0].made.as_str(), made[0].from.as_str()), ("AGENTS.md", "CLAUDE.md"));
        assert!(!present(&d, "GEMINI.md"));
        // 어느 방식으로 만들었든 원본의 내용이 그대로 읽힌다.
        assert!(["link", "same", "copy"].contains(&made[0].how));
        assert_eq!(std::fs::read_to_string(d.join("AGENTS.md")).unwrap(), "프로젝트의 지침");
        // 바로가기와 하드 링크는 원본을 고치면 함께 바뀐다.
        if made[0].how != "copy" {
            std::fs::write(d.join("CLAUDE.md"), "고친 지침").unwrap();
            assert_eq!(std::fs::read_to_string(d.join("AGENTS.md")).unwrap(), "고친 지침");
        }
        // 다시 불러도 더 만들지 않는다.
        assert_eq!(sync(&d, &ais(&["claude", "codex", "gemini"])), vec![]);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn keeps_existing_files_and_points_at_the_first_one() {
        let d = room("agents-md");
        std::fs::write(d.join("AGENTS.md"), "에이전트 지침").unwrap();
        std::fs::write(d.join("GEMINI.md"), "제미나이 지침").unwrap();
        let made = sync(&d, &ais(&["gemini", "codex", "claude"]));
        // 코덱스와 제미나이는 이미 읽을 것이 있다. 클로드의 것만 만들고, 원본은 순서에서 앞선 AGENTS.md다.
        assert_eq!(made.iter().map(|m| (m.made.as_str(), m.from.as_str())).collect::<Vec<_>>(), vec![("CLAUDE.md", "AGENTS.md")]);
        assert_eq!(std::fs::read_to_string(d.join("AGENTS.md")).unwrap(), "에이전트 지침");
        assert_eq!(std::fs::read_to_string(d.join("GEMINI.md")).unwrap(), "제미나이 지침");
        let _ = std::fs::remove_dir_all(&d);
    }
}
