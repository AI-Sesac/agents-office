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
    /// 바로가기(심볼릭 링크)로 만들었나. 아니면 원본을 읽으라는 글이다(윈도우).
    pub link: bool,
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
        if let Ok(link) = point(dir, target, source) {
            made.push(Made { made: target.to_string(), from: source.to_string(), link });
        }
    }
    made
}

/// 원본을 가리키는 파일을 만든다. 맥은 바로가기라 원본의 내용이 그대로 읽힌다(세 AI 모두 따르는 것을 실측, 2026-12-02).
#[cfg(unix)]
fn point(dir: &Path, target: &str, source: &str) -> std::io::Result<bool> {
    std::os::unix::fs::symlink(source, dir.join(target))?;
    Ok(true)
}

/// 윈도우는 바로가기를 만들 권한이 없는 경우가 많아 글로 가리킨다. 클로드는 `@파일`이 그 파일을 끌어온다.
#[cfg(windows)]
fn point(dir: &Path, target: &str, source: &str) -> std::io::Result<bool> {
    let body = if target == "CLAUDE.md" { format!("@{source}\n") } else { format!("이 프로젝트의 지침은 같은 폴더의 `{source}`에 있다. 일을 시작하기 전에 그 파일을 읽고 따른다.\n") };
    // 그사이에 생겼으면 덮어쓰지 않는다.
    use std::io::Write;
    std::fs::OpenOptions::new().write(true).create_new(true).open(dir.join(target))?.write_all(body.as_bytes())?;
    Ok(false)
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
        // 만든 것으로 원본의 내용이 읽힌다(맥). 윈도우는 원본을 가리키는 글이다.
        let body = std::fs::read_to_string(d.join("AGENTS.md")).unwrap();
        if made[0].link { assert_eq!(body, "프로젝트의 지침") } else { assert!(body.contains("CLAUDE.md")) }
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
