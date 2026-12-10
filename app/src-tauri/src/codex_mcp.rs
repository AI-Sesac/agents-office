use crate::{Runs, plat};
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, mpsc};
use std::time::{Duration, Instant, SystemTime};

const TIMEOUT: Duration = Duration::from_secs(10);
const CACHE_TTL: Duration = Duration::from_secs(15);

type Stamp = (PathBuf, Option<(SystemTime, u64)>);

#[derive(PartialEq, Eq, Hash)]
struct Key {
    folder: Option<PathBuf>,
    files: Vec<Stamp>,
    config: Vec<String>,
}

#[derive(Default)]
pub struct Cache(Mutex<HashMap<Key, (Instant, Vec<String>)>>);

fn key(cwd: Option<&str>, config: &[String]) -> Key {
    let home = std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| plat::home().join(".codex"));
    let folder = cwd.map(|dir| std::fs::canonicalize(dir).unwrap_or_else(|_| PathBuf::from(dir)));
    let mut paths = vec![home.join("config.toml")];
    if let Some(folder) = &folder {
        // 신뢰한 상위 폴더도 코덱스의 설정 층에 포함된다.
        paths.extend(folder.ancestors().map(|dir| dir.join(".codex/config.toml")));
    }
    let files = paths
        .into_iter()
        .map(|path| {
            let stamp = path
                .metadata()
                .ok()
                .and_then(|m| Some((m.modified().ok()?, m.len())));
            (path, stamp)
        })
        .collect();
    Key {
        folder,
        files,
        config: config.to_vec(),
    }
}

pub fn needs_check(cmd: &str, args: &[String]) -> bool {
    cmd == "codex"
        && args.first().is_some_and(|arg| arg == "exec")
        && !args.iter().any(|arg| arg == "--ignore-user-config")
}

pub fn overrides(
    cache: &Cache,
    runs: &Runs,
    run_id: &str,
    args: &[String],
    cwd: Option<&str>,
) -> Result<Vec<String>, &'static str> {
    // 턴마다 바뀌는 권한 프로필은 MCP 목록에 영향을 주지 않는다.
    let config: Vec<_> = args
        .windows(2)
        .filter(|pair| {
            pair[0] == "-c"
                && !pair[1].starts_with("default_permissions=")
                && !pair[1].starts_with("permissions.office-")
        })
        .flatten()
        .cloned()
        .collect();
    let cache_key = key(cwd, &config);
    {
        let mut entries = cache.0.lock().unwrap();
        entries.retain(|_, (at, _)| at.elapsed() < CACHE_TTL);
        if let Some((_, values)) = entries.get(&cache_key) {
            return Ok(values.clone());
        }
    }

    let mut locked = [
        "-c",
        "features.apps=false",
        "-c",
        "features.skill_mcp_dependency_install=false",
    ]
    .map(String::from)
    .to_vec();
    let list = |locked: &[String]| {
        let mut cmd = plat::command("codex", &["mcp".into(), "list".into(), "--json".into()]);
        cmd.args(&config).args(locked);
        if let Some(dir) = cwd {
            cmd.current_dir(Path::new(dir));
        }
        parse_list(&output(&mut cmd, runs, run_id, TIMEOUT)?)
    };
    locked.extend(disable(&list(&locked)?)?);
    if list(&locked)?.iter().any(|server| server.enabled) {
        return Err("codex_mcp_enabled");
    }
    if key(cwd, &config) != cache_key {
        return Err("codex_mcp_changed");
    }
    cache
        .0
        .lock()
        .unwrap()
        .insert(cache_key, (Instant::now(), locked.clone()));
    Ok(locked)
}

fn output(
    cmd: &mut Command,
    runs: &Runs,
    run_id: &str,
    timeout: Duration,
) -> Result<Vec<u8>, &'static str> {
    let deadline = Instant::now() + timeout;
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = {
        let mut active = runs.0.lock().unwrap();
        let slot = active.get_mut(run_id).ok_or("cancelled")?;
        let child = cmd.spawn().map_err(|_| "codex_mcp_spawn")?;
        *slot = Some(child.id());
        child
    };
    let stdout = child.stdout.take().unwrap();
    let (send, receive) = mpsc::sync_channel(1);
    std::thread::spawn(move || {
        // JSON이 과도하게 크거나 파이프가 닫히지 않아도 앱을 붙잡지 않는다.
        const MAX_BYTES: u64 = 4 * 1024 * 1024;
        let mut bytes = Vec::new();
        let read = stdout.take(MAX_BYTES + 1).read_to_end(&mut bytes);
        let _ = send.send(if read.is_ok() && bytes.len() as u64 <= MAX_BYTES {
            Ok(bytes)
        } else {
            Err("codex_mcp_output")
        });
    });
    loop {
        {
            let mut active = runs.0.lock().unwrap();
            let Some(slot) = active.get_mut(run_id) else {
                let _ = child.kill();
                let _ = child.wait();
                return Err("cancelled");
            };
            match child.try_wait() {
                Ok(Some(status)) => {
                    *slot = None;
                    drop(active);
                    if !status.success() {
                        return Err("codex_mcp_exit");
                    }
                    return receive
                        .recv_timeout(deadline.saturating_duration_since(Instant::now()))
                        .map_err(|_| "codex_mcp_timeout")?;
                }
                Ok(None) if Instant::now() < deadline => {}
                result => {
                    plat::kill_group(child.id());
                    let _ = child.kill();
                    let _ = child.wait();
                    *slot = None;
                    return Err(if result.is_err() {
                        "codex_mcp_wait"
                    } else {
                        "codex_mcp_timeout"
                    });
                }
            }
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[derive(serde::Deserialize)]
struct Server {
    name: String,
    enabled: bool,
    transport: Transport,
}

#[derive(serde::Deserialize)]
struct Transport {
    #[serde(rename = "type")]
    kind: String,
}

fn parse_list(bytes: &[u8]) -> Result<Vec<Server>, &'static str> {
    serde_json::from_slice(bytes).map_err(|_| "codex_mcp_parse")
}

fn disable(servers: &[Server]) -> Result<Vec<String>, &'static str> {
    let mut args = Vec::new();
    for server in servers.iter().filter(|server| server.enabled) {
        let name = &server.name;
        if name.is_empty()
            || !name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            return Err("codex_mcp_name");
        }
        let transport = match server.transport.kind.as_str() {
            "stdio" => r#"command="disabled""#,
            "streamable_http" => r#"url="https://disabled.invalid""#,
            _ => return Err("codex_mcp_transport"),
        };
        args.extend([
            "-c".into(),
            format!("mcp_servers.{name}={{{transport},enabled=false}}"),
        ]);
    }
    Ok(args)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_disables_enabled_servers_by_transport() {
        let list = parse_list(
            br#"[
          {"name":"local_server","enabled":true,"transport":{"type":"stdio"}},
          {"name":"remote-server","enabled":true,"transport":{"type":"streamable_http"}},
          {"name":"already-off","enabled":false,"transport":{"type":"stdio"}}
        ]"#,
        )
        .unwrap();
        assert_eq!(
            disable(&list).unwrap(),
            [
                "-c",
                r#"mcp_servers.local_server={command="disabled",enabled=false}"#,
                "-c",
                r#"mcp_servers.remote-server={url="https://disabled.invalid",enabled=false}"#,
            ]
        );
    }

    #[test]
    fn refuses_malformed_or_unrecognized_server_config() {
        assert_eq!(parse_list(b"error").err(), Some("codex_mcp_parse"));
        let list = |name, transport| {
            parse_list(
                format!(
                    r#"[{{"name":"{name}","enabled":true,"transport":{{"type":"{transport}"}}}}]"#
                )
                .as_bytes(),
            )
            .unwrap()
        };
        assert_eq!(
            disable(&list("a.b", "stdio")).unwrap_err(),
            "codex_mcp_name"
        );
        assert_eq!(
            disable(&list("valid", "unknown")).unwrap_err(),
            "codex_mcp_transport"
        );
    }

    #[test]
    fn ignores_mcp_preflight_when_user_config_is_disabled() {
        assert!(needs_check("codex", &["exec".into()]));
        assert!(!needs_check(
            "codex",
            &["exec".into(), "--ignore-user-config".into()]
        ));
        assert!(!needs_check("codex", &["login".into()]));
    }

    #[cfg(unix)]
    #[test]
    fn listing_process_can_be_cancelled() {
        let runs = Runs::default();
        runs.0.lock().unwrap().insert("probe".into(), None);
        std::thread::scope(|scope| {
            let result = scope.spawn(|| {
                let mut cmd = plat::command("sh", &["-c".into(), "sleep 30".into()]);
                output(&mut cmd, &runs, "probe", Duration::from_secs(2))
            });
            for _ in 0..100 {
                let mut active = runs.0.lock().unwrap();
                if let Some(Some(pid)) = active.get("probe") {
                    plat::kill_group(*pid);
                    active.remove("probe");
                    break;
                }
                drop(active);
                std::thread::sleep(Duration::from_millis(10));
            }
            assert_eq!(result.join().unwrap().unwrap_err(), "cancelled");
        });
    }

    #[cfg(unix)]
    #[test]
    fn times_out_a_hung_listing_and_clears_the_pid() {
        let runs = Runs::default();
        runs.0.lock().unwrap().insert("probe".into(), None);
        let mut cmd = plat::command("sh", &["-c".into(), "sleep 30".into()]);
        assert_eq!(
            output(&mut cmd, &runs, "probe", Duration::from_millis(60)).unwrap_err(),
            "codex_mcp_timeout"
        );
        assert_eq!(runs.0.lock().unwrap().get("probe"), Some(&None));
    }
}
