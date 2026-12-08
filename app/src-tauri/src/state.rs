//! 방 폴더의 파일 목록과 각 파일의 크기, 고친 시각. 만들기 전후를 비교해 검토에게 바뀐 파일을 알려 주려고 쓴다.
//! 검토는 이것이 없으면 만들기가 새로 만든 파일과 원래 있던 파일을 가르지 못했다(2026-12-08, 시키지 않은 파일을 놓쳤다).

use std::path::Path;
use std::time::UNIX_EPOCH;

/// 들어가지 않는 폴더. 버전 관리, 받은 패키지, 빌드 결과처럼 도구가 만드는 것은 검토할 거리가 아니다. 첨부는 사용자의 원본이다.
const SKIP_DIRS: &[&str] = &[
    ".git", "node_modules", "첨부", ".dart_tool", "build", "target", "dist", ".next", ".gradle", "Pods", "DerivedData", ".venv", "__pycache__",
];
/// 파일이 아주 많은 폴더에서 오래 걸리지 않게 이만큼에서 멈춘다.
const MAX_FILES: usize = 20_000;

/// (폴더에서 본 경로, 크기, 고친 시각 밀리초). 경로 순.
pub fn folder_state(folder: &Path) -> Vec<(String, u64, u64)> {
    let mut out = vec![];
    walk(folder, folder, &mut out);
    out.sort();
    out
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<(String, u64, u64)>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        if out.len() >= MAX_FILES {
            return;
        }
        let path = e.path();
        let Ok(meta) = e.metadata() else { continue };
        if meta.is_dir() {
            if !SKIP_DIRS.contains(&e.file_name().to_string_lossy().as_ref()) {
                walk(root, &path, out);
            }
            continue;
        }
        let ms = meta.modified().ok().and_then(|m| m.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
        out.push((path.strip_prefix(root).unwrap_or(&path).to_string_lossy().into_owned(), meta.len(), ms));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_files_and_skips_tool_folders() {
        let dir = std::env::temp_dir().join(format!("ao-state-test-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::create_dir_all(dir.join("node_modules").join("x")).unwrap();
        std::fs::write(dir.join("sub").join("a.txt"), "가").unwrap();
        std::fs::write(dir.join("b.txt"), "bb").unwrap();
        std::fs::write(dir.join("node_modules").join("x").join("c.js"), "c").unwrap();
        let got: Vec<_> = folder_state(&dir).into_iter().map(|(p, n, _)| (p, n)).collect();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(got, vec![("b.txt".to_string(), 2), (Path::new("sub").join("a.txt").to_string_lossy().into_owned(), 3)]);
    }
}
