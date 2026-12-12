//! 삭제할 이름은 링크를 풀지 않는다. 끊길 연결을 찾을 때만 방 안에서 링크를 읽는다.
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::ErrorKind;
#[cfg(unix)]
use std::os::unix::fs::MetadataExt;
use std::path::{Component, Path, PathBuf};

#[derive(serde::Serialize)]
pub struct Preview {
    links: Vec<usize>,
    affected: Vec<String>,
    stamp: String,
}

fn relative<'a>(root: &Path, real: &Path, path: &'a Path) -> Option<&'a Path> {
    if path.is_absolute() {
        path.strip_prefix(root).or_else(|_| path.strip_prefix(real)).ok()
    } else {
        Some(path)
    }
}

#[derive(PartialEq, Hash)]
struct Item {
    path: PathBuf,
    link: Option<PathBuf>,
    dir: bool,
    modified: Option<std::time::SystemTime>,
    #[cfg(unix)]
    identity: (u64, u64),
}

impl Item {
    fn matches(&self, path: &Path, meta: &fs::Metadata) -> bool {
        if self.path == path { return true; }
        // 맥의 한글 정규화와 대소문자가 달라도 같은 항목이다. 별도 하드 링크는 제외한다.
        #[cfg(unix)]
        { self.identity == (meta.dev(), meta.ino()) && (meta.is_dir() || meta.nlink() == 1) }
        #[cfg(windows)]
        { self.dir == meta.is_dir() && self.path.to_string_lossy().to_lowercase() == path.to_string_lossy().to_lowercase() }
    }
}

fn items(root: &Path, real: &Path, detail: &str) -> Result<Vec<Item>, String> {
    let mut out: Vec<Item> = vec![];
    for line in detail.lines().map(str::trim).filter(|s| !s.is_empty()) {
        let outside = || format!("outside:{line}");
        let rel = relative(root, real, Path::new(line)).ok_or_else(outside)?;
        let mut path = root.to_path_buf();
        let mut parts = rel.components().peekable();
        let meta = loop {
            match parts.next() {
                Some(Component::Normal(name)) => path.push(name),
                Some(Component::CurDir) => continue,
                _ => return Err(outside()),
            }
            let meta = fs::symlink_metadata(&path).map_err(|_| format!("not_found:{line}"))?;
            if parts.peek().is_none() { break meta; }
            // 윈도우 정션도 is_symlink로 잡힌다. 클라우드 파일까지 연결로 취급하지 않는다.
            if meta.is_symlink() { return Err("linked_parent".into()); }
        };
        let link = if meta.is_symlink() {
            Some(fs::read_link(&path).map_err(|_| "link_failed")?)
        } else { None };
        if out.iter().any(|p| p.matches(&path, &meta) || p.path.starts_with(&path) || path.starts_with(&p.path)) {
            return Err("overlapping_delete".into());
        }
        out.push(Item {
            path, link, dir: meta.is_dir(), modified: meta.modified().ok(),
            #[cfg(unix)]
            identity: (meta.dev(), meta.ino()),
        });
    }
    if out.is_empty() { Err("empty_confirm".into()) } else { Ok(out) }
}

// 링크를 한 단계씩 풀어 방 밖은 조회하지 않는다. 끊긴 연결과 순환은 세지 않는다.
fn loses_target(root: &Path, real: &Path, link: &Path, targets: &[Item]) -> Result<bool, String> {
    let mut next = link.to_owned();
    let mut affected = false;
    'resolve: for _ in 0..40 {
        let Some(rel) = relative(root, real, &next) else { return Ok(false) };
        let mut path = root.to_owned();
        let mut parts = rel.components();
        while let Some(part) = parts.next() {
            match part {
                Component::CurDir => continue,
                Component::ParentDir if path != root => { path.pop(); continue; }
                Component::Normal(name) => path.push(name),
                _ => return Ok(false),
            }
            let meta = match fs::symlink_metadata(&path) {
                Ok(meta) => meta,
                Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => return Ok(false),
                Err(_) => return Err("link_failed".into()),
            };
            affected |= targets.iter().any(|item| item.matches(&path, &meta));
            if meta.is_symlink() {
                let dest = match fs::read_link(&path) {
                    Ok(dest) => dest,
                    Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
                    Err(_) => return Err("link_failed".into()),
                };
                path.pop();
                next = path.join(dest).join(parts.as_path());
                continue 'resolve;
            }
        }
        return Ok(affected);
    }
    Ok(false)
}

fn inspect(folder: &str, detail: &str) -> Result<(Vec<Item>, Preview), String> {
    let root = super::absolute_folder(folder)?;
    let real = root.canonicalize().map_err(|_| "folder_failed")?;
    let targets = items(root, &real, detail)?;
    let mut links = vec![];
    for (i, item) in targets.iter().enumerate() {
        if item.link.is_some() { links.push(i); }
    }
    let mut affected = vec![];
    let mut dirs = vec![root.to_owned()];
    while let Some(dir) = dirs.pop() {
        // 대기 중 폴더가 연결로 바뀌면 새 위치를 탐색하지 않는다.
        match fs::symlink_metadata(&dir) {
            Ok(meta) if meta.is_symlink() => return Err("linked_parent".into()),
            Err(e) if e.kind() == ErrorKind::NotFound && dir != root => continue,
            Err(_) => return Err("scan_failed".into()),
            _ => {}
        }
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == ErrorKind::NotFound && dir != root => continue,
            Err(_) => return Err("scan_failed".into()),
        };
        for entry in entries {
            let (path, meta) = match entry.and_then(|e| Ok((e.path(), e.metadata()?))) {
                Ok(pair) => pair,
                Err(e) if e.kind() == ErrorKind::NotFound => continue,
                Err(_) => return Err("scan_failed".into()),
            };
            if !meta.is_dir() && !meta.is_symlink() { continue; }
            if targets.iter().any(|item| item.matches(&path, &meta)) { continue; }
            if meta.is_symlink() {
                if loses_target(root, &real, &path, &targets)? {
                    let rel = path.strip_prefix(root).map_err(|_| "outside")?;
                    affected.push(rel.to_str().ok_or("bad_path")?.to_owned());
                }
            } else {
                dirs.push(path);
            }
        }
    }
    affected.sort();
    let mut hash = DefaultHasher::new();
    (&real, &targets, &affected).hash(&mut hash);
    Ok((targets, Preview { links, affected, stamp: format!("{:016x}", hash.finish()) }))
}

pub fn preview(folder: &str, detail: &str) -> Result<Preview, String> {
    inspect(folder, detail).map(|(_, preview)| preview)
}

pub fn execute(folder: &str, detail: &str, seen: Option<&str>, trash: impl Fn(&Path) -> Result<(), String>) -> Result<String, String> {
    let changed = "delete_changed";
    let (targets, preview) = inspect(folder, detail).map_err(|e| if seen.is_some() { changed.to_string() } else { e })?;
    if seen != Some(preview.stamp.as_str()) { return Err(changed.into()); }
    let root = Path::new(folder);
    let real = root.canonicalize().map_err(|_| changed)?;
    if items(root, &real, detail).map_err(|_| changed)? != targets { return Err(changed.into()); }
    for target in &targets {
        trash(&target.path)?;
    }
    Ok(targets.len().to_string())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    fn room(name: &str, test: impl FnOnce(&Path, &str)) {
        let root = std::env::temp_dir().join(format!("ao-delete-{}-{name}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let dir = root.join("room");
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("original"), "keep").unwrap();
        test(&dir, dir.to_str().unwrap());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn deletes_links_only_and_blocks_linked_parents() {
        room("links", |dir, folder| {
            fs::write(dir.parent().unwrap().join("outside"), "keep").unwrap();
            symlink("original", dir.join("alias")).unwrap();
            symlink("missing", dir.join("broken")).unwrap();
            symlink("../outside", dir.join("external")).unwrap();
            symlink(".", dir.join("sub")).unwrap();
            assert_eq!(preview(folder, "sub/original").err().as_deref(), Some("linked_parent"));
            for bad in [".", "../outside", "original\n../outside"] {
                assert!(preview(folder, bad).is_err());
            }
            let detail = "alias\nbroken\nexternal\nsub";
            let seen = preview(folder, detail).unwrap();
            assert_eq!(seen.links, vec![0, 1, 2, 3]);
            execute(folder, detail, Some(&seen.stamp), |p| {
                assert!(p.is_symlink());
                fs::rename(p, p.with_extension("trash")).unwrap();
                Ok(())
            }).unwrap();
            for kept in ["original", "../outside"] {
                assert_eq!(fs::read_to_string(dir.join(kept)).unwrap(), "keep");
            }
        });
    }

    #[test]
    fn counts_surviving_links_in_this_room_only() {
        room("affected", |dir, folder| {
            fs::create_dir(dir.join("notes")).unwrap();
            fs::write(dir.join("notes/draft"), "content").unwrap();
            symlink("../original", dir.join("notes/a")).unwrap();
            symlink("notes/a", dir.join("chain")).unwrap();
            symlink("notes", dir.join("alias")).unwrap();
            symlink("alias/draft", dir.join("indirect")).unwrap();
            symlink(dir.join("notes/draft"), dir.join("absolute")).unwrap();
            symlink(dir.join("original"), dir.parent().unwrap().join("outside")).unwrap();
            symlink("loop", dir.join("loop")).unwrap();
            symlink("missing", dir.join("broken")).unwrap();
            assert_eq!(preview(folder, "original").unwrap().affected, ["chain", "notes/a"]);
            assert_eq!(preview(folder, "notes/draft").unwrap().affected, ["absolute", "indirect"]);
            assert_eq!(preview(folder, "notes").unwrap().affected, ["absolute", "alias", "chain", "indirect"]);
            assert_eq!(preview(folder, "notes/a\noriginal").unwrap().affected, ["chain"]);
        });
    }

    #[test]
    fn matches_the_same_name_on_case_insensitive_volumes() {
        room("names", |dir, folder| {
            fs::write(dir.join("회의록.TXT"), "notes").unwrap();
            let alternate = "회의록.txt";
            symlink(alternate, dir.join("alias")).unwrap();
            let preview = preview(folder, "회의록.TXT").unwrap();
            assert_eq!(preview.affected.len(), usize::from(dir.join(alternate).exists()));
        });
    }

    #[test]
    fn changes_require_a_fresh_approval_before_any_move() {
        room("changed", |dir, folder| {
            let seen = preview(folder, "original").unwrap();
            symlink("original", dir.join("alias")).unwrap();
            let detail = "other\nalias";
            fs::write(dir.join("other"), "keep").unwrap();
            let links = preview(folder, detail).unwrap();
            let refuse = |detail: &str, stamp| {
                assert_eq!(execute(folder, detail, stamp, |_| panic!("unexpected move")).unwrap_err(), "delete_changed");
            };
            refuse("original", None);
            refuse("original", Some(&seen.stamp));
            fs::remove_file(dir.join("alias")).unwrap();
            fs::write(dir.join("alias"), "real file").unwrap();
            refuse(detail, Some(&links.stamp));
        });
    }
}
