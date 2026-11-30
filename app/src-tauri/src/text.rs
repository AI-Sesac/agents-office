//! 방 폴더의 글 파일을 BOM 없는 UTF-8로 맞춘다.
//! 윈도우의 코덱스는 명령을 Windows PowerShell 5.1로 돌린다(화면에는 pwsh.exe로 적혀도, 2026-11-30 윈도우 11에서 확인).
//! 5.1은 인코딩을 주지 않으면 시스템 코드 페이지(한국어 윈도우는 CP949)로 쓰고, `>`와 Out-File은 UTF-16으로,
//! `-Encoding utf8`은 BOM을 붙여 쓴다. 지시문으로 막아도 모델이 어길 수 있어, 쓰는 턴이 끝나면 앱이 바꾼다.

use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// 맞출 파일의 확장자. 바이너리를 건드리지 않게 글 파일만 본다.
/// .ps1, .bat, .cmd는 뺀다: 윈도우의 셸은 BOM이나 시스템 코드 페이지를 기대한다.
const TEXT: &[&str] = &[
    "txt", "md", "markdown", "csv", "tsv", "json", "jsonc", "html", "htm", "css", "scss", "less", "js", "mjs", "cjs", "ts", "tsx", "jsx", "vue",
    "svelte", "py", "rb", "go", "rs", "java", "kt", "swift", "c", "h", "cpp", "hpp", "cs", "php", "sql", "xml", "svg", "yml", "yaml", "toml", "ini",
    "cfg", "conf", "env", "log", "sh",
];
/// 들어가지 않는 폴더. 첨부는 사용자가 붙인 원본이라 그대로 둔다.
const SKIP_DIRS: &[&str] = &[".git", "node_modules", "첨부"];
const MAX_BYTES: u64 = 10 * 1024 * 1024;

/// 내용을 BOM 없는 UTF-8로 바꾼 것. 이미 그렇거나 무엇인지 모르면 None.
pub fn to_utf8(bytes: &[u8]) -> Option<Vec<u8>> {
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return std::str::from_utf8(rest).ok().map(|_| rest.to_vec());
    }
    let utf16 = if bytes.starts_with(&[0xFF, 0xFE]) {
        Some(encoding_rs::UTF_16LE)
    } else if bytes.starts_with(&[0xFE, 0xFF]) {
        Some(encoding_rs::UTF_16BE)
    } else {
        None
    };
    if let Some(enc) = utf16 {
        return enc.decode_without_bom_handling_and_without_replacement(&bytes[2..]).map(|s| s.into_owned().into_bytes());
    }
    if std::str::from_utf8(bytes).is_ok() {
        return None;
    }
    // UTF-8이 아니면 CP949(웹 표준 이름 EUC-KR, 확장 완성형 포함)로 읽어 본다. 그것도 아니면 건드리지 않는다.
    encoding_rs::EUC_KR.decode_without_bom_handling_and_without_replacement(bytes).map(|s| s.into_owned().into_bytes())
}

/// since(밀리초) 뒤에 바뀐 글 파일을 맞추고, 바꾼 파일의 경로(폴더에서 본)를 돌려준다.
pub fn fix_folder(folder: &Path, since_ms: u64) -> Vec<String> {
    // 파일 시각의 거칠기를 생각해 1초 앞부터 본다.
    let since = UNIX_EPOCH + Duration::from_millis(since_ms.saturating_sub(1000));
    let mut out = vec![];
    walk(folder, folder, since, &mut out);
    out
}

fn walk(root: &Path, dir: &Path, since: SystemTime, out: &mut Vec<String>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = e.path();
        let Ok(meta) = e.metadata() else { continue };
        if meta.is_dir() {
            if !SKIP_DIRS.contains(&e.file_name().to_string_lossy().as_ref()) {
                walk(root, &path, since, out);
            }
            continue;
        }
        let ext = path.extension().map(|x| x.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
        if !TEXT.contains(&ext.as_str()) || meta.len() > MAX_BYTES || meta.modified().map_or(true, |m| m < since) {
            continue;
        }
        let Ok(bytes) = std::fs::read(&path) else { continue };
        if let Some(fixed) = to_utf8(&bytes) {
            if std::fs::write(&path, fixed).is_ok() {
                out.push(path.strip_prefix(root).unwrap_or(&path).to_string_lossy().into_owned());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_plain_utf8() {
        assert_eq!(to_utf8("가나다\n".as_bytes()), None);
        assert_eq!(to_utf8(b"abc"), None);
    }

    #[test]
    fn strips_bom() {
        assert_eq!(to_utf8(&[0xEF, 0xBB, 0xBF, 0xEA, 0xB0, 0x80]), Some("가".as_bytes().to_vec()));
    }

    #[test]
    fn converts_cp949_and_utf16() {
        // "안녕" in CP949
        assert_eq!(to_utf8(&[0xBE, 0xC8, 0xB3, 0xE7]), Some("안녕".as_bytes().to_vec()));
        // "안녕" in UTF-16LE with BOM (PowerShell 5.1의 `>`)
        assert_eq!(to_utf8(&[0xFF, 0xFE, 0x48, 0xC5, 0x55, 0xB1]), Some("안녕".as_bytes().to_vec()));
    }

    #[test]
    fn leaves_unknown_bytes() {
        assert_eq!(to_utf8(&[0x80, 0xFF, 0x00, 0x81]), None);
    }

    #[test]
    fn fixes_only_recent_text_files() {
        let dir = std::env::temp_dir().join(format!("ao-text-test-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("첨부")).unwrap();
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        let cp949 = [0xBE, 0xC8, 0xB3, 0xE7];
        std::fs::write(dir.join("sub").join("a.txt"), cp949).unwrap();
        std::fs::write(dir.join("b.ps1"), cp949).unwrap();
        std::fs::write(dir.join("첨부").join("c.txt"), cp949).unwrap();
        std::fs::write(dir.join("d.png"), cp949).unwrap();
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis() as u64;
        let fixed = fix_folder(&dir, now);
        let later = fix_folder(&dir, now + 60_000);
        let a = std::fs::read(dir.join("sub").join("a.txt")).unwrap();
        let b = std::fs::read(dir.join("b.ps1")).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(fixed, vec![Path::new("sub").join("a.txt").to_string_lossy().into_owned()]);
        assert!(later.is_empty());
        assert_eq!(a, "안녕".as_bytes());
        assert_eq!(b, cp949);
    }
}
