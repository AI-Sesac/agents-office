use serde_json::{Value, json};
use std::path::Path;

/// 방의 .cache 자체가 링크면 agy가 링크 대상까지 허용한다. 실행 직전 실제 폴더에만 규칙을 더한다.
pub fn allow_cache(args: &mut Vec<String>, room: &Path) {
    if !args.windows(2).any(|a| a == ["--mode", "accept-edits"]) || !room.is_absolute() {
        return;
    }
    let cache = room.join(".cache");
    let Ok(meta) = cache.symlink_metadata() else {
        return;
    };
    if !meta.is_dir() {
        return;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // 심볼릭 링크 외에 정션 등 다른 재분석 지점도 제외한다.
        if meta.file_attributes() & 0x400 != 0 {
            return;
        }
    }
    let Some(path) = cache.to_str() else { return };
    let rule = format!("read_file({path})");
    if let Some(i) = args.iter().position(|a| a == "--settings") {
        let Some(raw) = args.get_mut(i + 1) else {
            return;
        };
        let Ok(mut settings) = serde_json::from_str::<Value>(raw) else {
            return;
        };
        let Some(permissions) = settings
            .get_mut("permissions")
            .and_then(Value::as_object_mut)
        else {
            return;
        };
        let allow = permissions.entry("allow").or_insert_with(|| json!([]));
        let Some(list) = allow.as_array_mut() else {
            return;
        };
        list.push(Value::String(rule));
        *raw = settings.to_string();
    } else {
        args.extend([
            "--settings".into(),
            json!({"permissions":{"allow":[rule]}}).to_string(),
        ]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_real_room_cache_adds_read_access_and_preserves_role_rules() {
        let room = std::env::temp_dir().join(format!("office-agy 방-{}", std::process::id()));
        std::fs::create_dir(&room).unwrap();
        let base = vec!["--mode".to_owned(), "accept-edits".to_owned()];
        let mut args = base.clone();
        let cache = room.join(".cache");
        allow_cache(&mut args, &room);
        assert_eq!(args, base);
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(room.parent().unwrap(), &cache).unwrap();
            allow_cache(&mut args, &room);
            assert_eq!(args, base);
            std::fs::remove_file(&cache).unwrap();
        }
        std::fs::create_dir(&cache).unwrap();
        let read = format!("read_file({})", cache.display());
        allow_cache(&mut args, &room);
        assert_eq!(args[2], "--settings");
        assert_eq!(
            serde_json::from_str::<Value>(&args[3]).unwrap(),
            json!({"permissions":{"allow":[read]}})
        );
        for (before, after) in [
            (
                json!({"deny":["write_file(*)","command(*)"]}),
                json!({"deny":["write_file(*)","command(*)"],"allow":[read]}),
            ),
            (
                json!({"allow":["command(*)"]}),
                json!({"allow":["command(*)",read]}),
            ),
        ] {
            let mut args = base.clone();
            args.extend([
                "--settings".into(),
                json!({"permissions":before}).to_string(),
                "--conversation".into(),
                "id".into(),
            ]);
            allow_cache(&mut args, &room);
            assert_eq!(args.len(), 6);
            assert_eq!(
                serde_json::from_str::<Value>(&args[3]).unwrap(),
                json!({"permissions":after})
            );
        }
        let mut status = vec!["models".to_owned()];
        allow_cache(&mut status, &room);
        assert_eq!(status, ["models"]);
        std::fs::remove_dir(cache).unwrap();
        std::fs::remove_dir(room).unwrap();
    }
}
