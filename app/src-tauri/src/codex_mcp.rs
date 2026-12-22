use crate::{McpListing, McpServer, Runs, claude_mcp, plat};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, mpsc};
use std::time::{Duration, Instant, SystemTime};

const TIMEOUT: Duration = Duration::from_secs(10);
const CACHE_TTL: Duration = Duration::from_secs(300);

#[derive(PartialEq, Eq, Hash)]
enum Contents {
    Missing,
    Bytes(Vec<u8>),
    Oversize(Option<SystemTime>, u64),
}

#[derive(PartialEq, Eq, Hash)]
struct Key {
    folder: Option<PathBuf>,
    files: Vec<(PathBuf, bool, Contents)>,
    plugins: Vec<PathBuf>,
    disabled: Vec<String>,
    config: Vec<String>,
}

#[derive(Default)]
pub struct Cache(Mutex<HashMap<Key, (Instant, Vec<String>)>>);

impl Cache {
    pub fn clear(&self) {
        self.0.lock().unwrap().clear();
    }
}

fn home() -> PathBuf {
    std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| plat::home().join(".codex"))
}

fn plugin_dirs(root: &Path) -> Vec<PathBuf> {
    let mut dirs = vec![root.to_path_buf()];
    for _ in 0..3 {
        dirs = dirs
            .iter()
            .flat_map(|dir| std::fs::read_dir(dir).into_iter().flatten())
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
            .map(|entry| entry.path())
            .collect();
    }
    dirs.sort();
    dirs
}

fn key(
    home: &Path,
    neutral: &Path,
    cwd: Option<&Path>,
    config: &[String],
    disabled: &[String],
) -> Result<Key, &'static str> {
    let canonical = |dir: &Path| dir.canonicalize().unwrap_or_else(|_| dir.to_owned());
    let folder = cwd.map(canonical);
    let neutral = canonical(neutral);
    let user_config = canonical(home).join("config.toml");
    let mut paths = vec![(user_config.clone(), false)];
    paths.extend(
        neutral
            .ancestors()
            .map(|dir| (dir.join(".codex/config.toml"), false)),
    );
    if let Some(folder) = &folder {
        paths.extend(
            folder
                .ancestors()
                .filter(|dir| !neutral.starts_with(dir))
                .map(|dir| (dir.join(".codex/config.toml"), true))
                .filter(|(path, _)| *path != user_config),
        );
    }
    paths.sort();
    paths.dedup();
    let files = paths
        .into_iter()
        .map(|(path, room)| {
            const MAX_BYTES: u64 = 1024 * 1024;
            let contents = match std::fs::File::open(&path) {
                Ok(file) => {
                    let mut bytes = Vec::new();
                    let meta = file.metadata().map_err(|_| "codex_mcp_output")?;
                    if meta.len() <= MAX_BYTES {
                        file.take(MAX_BYTES + 1)
                            .read_to_end(&mut bytes)
                            .map_err(|_| "codex_mcp_output")?;
                    }
                    if meta.len() > MAX_BYTES || bytes.len() as u64 > MAX_BYTES {
                        Contents::Oversize(meta.modified().ok(), meta.len())
                    } else {
                        Contents::Bytes(bytes)
                    }
                }
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Contents::Missing,
                Err(_) => return Err("codex_mcp_output"),
            };
            Ok((path, room, contents))
        })
        .collect::<Result<_, _>>()?;
    Ok(Key {
        folder,
        files,
        plugins: plugin_dirs(&home.join("plugins/cache")),
        config: config.to_vec(),
        disabled: disabled.to_vec(),
    })
}

fn room_names(key: &Key) -> Result<HashSet<String>, &'static str> {
    fn add_names(names: &mut HashSet<String>, value: Option<&toml::Value>) {
        if let Some(servers) = value.and_then(toml::Value::as_table) {
            names.extend(servers.keys().cloned());
        }
    }

    let mut names = HashSet::new();
    for (_, room, contents) in &key.files {
        if !room {
            continue;
        }
        let bytes = match contents {
            Contents::Missing => continue,
            Contents::Bytes(bytes) => bytes,
            Contents::Oversize(..) => return Err("codex_mcp_room_config"),
        };
        let contents = std::str::from_utf8(bytes).map_err(|_| "codex_mcp_room_config")?;
        let table: toml::Table = toml::from_str(contents).map_err(|_| "codex_mcp_room_config")?;
        add_names(&mut names, table.get("mcp_servers"));
        if let Some(plugins) = table.get("plugins").and_then(toml::Value::as_table) {
            for plugin in plugins.values() {
                add_names(&mut names, plugin.get("mcp_servers"));
            }
        }
    }
    Ok(names)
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
    cwd: Option<&Path>,
    neutral: &Path,
    disabled: &[String],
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
    let home = home();
    checked(
        cache,
        || key(&home, neutral, cwd, &config, disabled),
        |key| {
            let names = room_names(key)?;
            let mut locked = [
                "-c",
                "features.apps=false",
                "-c",
                "features.skill_mcp_dependency_install=false",
            ]
            .map(String::from)
            .to_vec();
            let list = |dir: &Path, locked: &[String]| query(runs, run_id, dir, &config, locked);
            let baseline = list(neutral, &locked)?;
            let effective = if let Some(dir) = cwd {
                list(dir, &locked)?
            } else {
                baseline.clone()
            };
            let blocked = if args.iter().any(|v| v == "features.hooks=false") {
                effective.iter().filter(|s| s.enabled).cloned().collect()
            } else {
                blocked_servers(&effective, &baseline, disabled, &names)
            };
            if blocked.is_empty() {
                return Ok(locked);
            }
            locked.extend(disable(&blocked)?);
            let allowed = effective
                .iter()
                .filter(|server| server.enabled && !blocked.iter().any(|b| b.name == server.name))
                .collect::<Vec<_>>();
            if list(cwd.unwrap_or(neutral), &locked)?.iter().any(|server| {
                server.enabled
                    && !allowed
                        .iter()
                        .any(|a| a.name == server.name && a.transport == server.transport)
            }) {
                return Err("codex_mcp_enabled");
            }
            Ok(locked)
        },
    )
}

fn checked(
    cache: &Cache,
    key: impl Fn() -> Result<Key, &'static str>,
    mut check: impl FnMut(&Key) -> Result<Vec<String>, &'static str>,
) -> Result<Vec<String>, &'static str> {
    for _ in 0..2 {
        let before = key()?;
        {
            let mut entries = cache.0.lock().unwrap();
            entries.retain(|_, (at, _)| at.elapsed() < CACHE_TTL);
            if let Some((_, values)) = entries.get(&before) {
                return Ok(values.clone());
            }
        }
        let result = check(&before);
        if result.as_ref().is_err_and(|error| *error == "cancelled") {
            return result;
        }
        if key()? != before {
            continue;
        }
        let values = result?;
        if !before
            .files
            .iter()
            .any(|(_, _, value)| matches!(value, Contents::Oversize(..)))
        {
            cache
                .0
                .lock()
                .unwrap()
                .insert(before, (Instant::now(), values.clone()));
        }
        return Ok(values);
    }
    Err("codex_mcp_changed")
}

fn query(
    runs: &Runs,
    id: &str,
    dir: &Path,
    config: &[String],
    extra: &[String],
) -> Result<Vec<Server>, &'static str> {
    query_with("codex", runs, id, dir, config, extra)
}

fn query_with(
    program: &str,
    runs: &Runs,
    id: &str,
    dir: &Path,
    config: &[String],
    extra: &[String],
) -> Result<Vec<Server>, &'static str> {
    let mut cmd = plat::command(program, &["mcp".into(), "list".into(), "--json".into()]);
    cmd.current_dir(dir).args(config).args(extra);
    parse_list(&output(&mut cmd, runs, id, TIMEOUT)?)
}

fn room_server(server: &Server, baseline: &[Server], names: &HashSet<String>) -> bool {
    names.contains(&server.name)
        || !baseline.iter().any(|base| {
            base.enabled && base.name == server.name && base.transport == server.transport
        })
}

fn blocked_servers(
    effective: &[Server],
    baseline: &[Server],
    disabled: &[String],
    names: &HashSet<String>,
) -> Vec<Server> {
    effective
        .iter()
        .filter(|server| {
            server.enabled
                && (disabled.contains(&server.name) || room_server(server, baseline, names))
        })
        .cloned()
        .collect()
}

/// 로컬 사본만 읽고, 서로 다른 플러그인이 내는 이름에는 이름표를 붙이지 않는다.
fn plugin_mapping(root: &Path) -> HashMap<String, (String, String)> {
    let safe = |part: &str| {
        (1..=40).contains(&part.len())
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    };
    let mut found: HashMap<String, Option<(String, String)>> = HashMap::new();
    for dir in plugin_dirs(root) {
        let Ok(rel) = dir.strip_prefix(root) else {
            continue;
        };
        let mut parts = rel.components().map(|c| c.as_os_str().to_str());
        let (Some(Some(market)), Some(Some(name))) = (parts.next(), parts.next()) else {
            continue;
        };
        if !safe(market) || !safe(name) {
            continue;
        }
        let Some(servers) =
            claude_mcp::manifest_server_names(&dir, &dir.join(".codex-plugin/plugin.json"))
        else {
            continue;
        };
        let plugin = (name.to_owned(), format!("{name}@{market}"));
        for server in servers {
            found
                .entry(server)
                .and_modify(|seen| {
                    if seen.as_ref() != Some(&plugin) {
                        *seen = None;
                    }
                })
                .or_insert_with(|| Some(plugin.clone()));
        }
    }
    found
        .into_iter()
        .filter_map(|(server, plugin)| Some((server, plugin?)))
        .collect()
}

pub fn list(
    neutral: &Path,
    cwd: Option<&Path>,
    listing: &McpListing,
) -> Result<Vec<McpServer>, &'static str> {
    list_with("codex", &home(), neutral, cwd, listing)
}

fn list_with(
    program: &str,
    home: &Path,
    neutral: &Path,
    cwd: Option<&Path>,
    listing: &McpListing,
) -> Result<Vec<McpServer>, &'static str> {
    let (runs, id) = (listing.runs, listing.id.as_str());
    let baseline = query_with(program, runs, id, neutral, &[], &[])?;
    let user = query_with(
        program,
        runs,
        id,
        neutral,
        &[],
        &["--disable".into(), "plugins".into()],
    )?;
    let mapping = if baseline
        .iter()
        .any(|s| s.enabled && !user.iter().any(|u| u.name == s.name))
    {
        plugin_mapping(&home.join("plugins/cache"))
    } else {
        HashMap::new()
    };
    let effective = if let Some(dir) = cwd {
        query_with(program, runs, id, dir, &[], &[])?
    } else {
        baseline.clone()
    };
    let names = if cwd.is_some() {
        room_names(&key(home, neutral, cwd, &[], &[])?)?
    } else {
        HashSet::new()
    };
    Ok(rows(&effective, &baseline, &user, &names, &mapping))
}

fn rows(
    effective: &[Server],
    baseline: &[Server],
    user: &[Server],
    names: &HashSet<String>,
    mapping: &HashMap<String, (String, String)>,
) -> Vec<McpServer> {
    effective
        .iter()
        .filter(|s| s.enabled && !room_server(s, baseline, names))
        .map(|s| {
            let source = if user.iter().any(|u| u.name == s.name) {
                "user"
            } else {
                "plugin"
            };
            let mut server = McpServer::new(&s.name, source);
            if source == "plugin" {
                if let Some((name, id)) = mapping.get(&s.name) {
                    server.plugin = Some(name.clone());
                    server.plugin_id = Some(id.clone());
                }
            }
            server.transport = match s.transport["type"].as_str() {
                Some("stdio") => Some("stdio"),
                Some("streamable_http") => Some("http"),
                _ => None,
            };
            if s.auth_status.as_deref() == Some("not_logged_in") {
                server.state = "needs_auth";
            }
            server
        })
        .collect()
}

#[derive(Clone, Debug, Default, PartialEq, serde::Serialize)]
pub struct HooksPending {
    pub pending: u32,
    pub names: Vec<String>,
}

pub fn parse_hooks_pending(message: &Value) -> HooksPending {
    let mut result = HooksPending::default();
    if message.get("error").is_some() {
        return result;
    }
    let mut seen = HashSet::new();
    for group in message["result"]["data"].as_array().into_iter().flatten() {
        for hook in group["hooks"].as_array().into_iter().flatten() {
            if hook["enabled"].as_bool() != Some(true)
                || !matches!(hook["trustStatus"].as_str(), Some("untrusted" | "modified"))
            {
                continue;
            }
            result.pending += 1;
            if hook["source"].as_str() != Some("plugin") {
                continue;
            }
            let Some(id) = hook["pluginId"].as_str() else {
                continue;
            };
            let name = id.split('@').next().unwrap_or_default();
            if (1..=40).contains(&name.len())
                && name
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
                && seen.insert(name)
            {
                result.names.push(name.to_owned());
            }
        }
    }
    result
}

pub fn hooks_pending(neutral: &Path, listing: &McpListing) -> HooksPending {
    let mut cmd = plat::command("codex", &["app-server".into()]);
    cmd.current_dir(neutral);
    hooks_pending_with(cmd, listing.runs, &listing.id, TIMEOUT)
}

fn read_hooks_response(stdout: impl Read) -> Option<HooksPending> {
    const MAX_LINE: u64 = 1024 * 1024;
    const MAX_BYTES: usize = 4 * 1024 * 1024;
    let mut reader = BufReader::new(stdout);
    let mut line = Vec::new();
    let mut total = 0;
    loop {
        let size = (&mut reader)
            .take(MAX_LINE.min((MAX_BYTES - total) as u64) + 1)
            .read_until(b'\n', &mut line)
            .ok()?;
        total += size;
        if size == 0 || size as u64 > MAX_LINE || total > MAX_BYTES {
            return None;
        }
        if let Ok(message) = serde_json::from_slice::<Value>(&line) {
            if message["id"].as_u64() == Some(2) {
                return Some(parse_hooks_pending(&message));
            }
        }
        line.clear();
    }
}

fn hooks_pending_with(
    mut cmd: Command,
    runs: &Runs,
    run_id: &str,
    timeout: Duration,
) -> HooksPending {
    let deadline = Instant::now() + timeout;
    let cwd = cmd.get_current_dir().unwrap_or_else(|| Path::new("."));
    let requests = [
        json!({"id": 1, "method": "initialize", "params": {"clientInfo": {"name": "agent-office", "version": "1"}}}),
        json!({"method": "initialized"}),
        json!({"id": 2, "method": "hooks/list", "params": {"cwds": [cwd.to_string_lossy()]}}),
    ];
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = {
        let mut active = runs.0.lock().unwrap();
        let Some(slot) = active.get_mut(run_id) else {
            return HooksPending::default();
        };
        let Ok(child) = cmd.spawn() else {
            return HooksPending::default();
        };
        *slot = Some(child.id());
        child
    };
    let mut stdin = child.stdin.take().unwrap();
    let stdout = child.stdout.take().unwrap();
    let (send, receive) = mpsc::sync_channel(1);
    std::thread::spawn(move || {
        for request in requests {
            if writeln!(stdin, "{request}").is_err() {
                return;
            }
        }
        if let Some(result) = read_hooks_response(stdout) {
            let _ = send.send((result, stdin));
        }
    });

    let interval = Duration::from_millis(20);
    let mut response = loop {
        if Instant::now() >= deadline || !runs.0.lock().unwrap().contains_key(run_id) {
            break None;
        }
        match receive.recv_timeout(interval.min(deadline.saturating_duration_since(Instant::now())))
        {
            Ok((result, stdin)) => {
                drop(stdin);
                break Some(result);
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break None,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
    };

    let exit_deadline = Instant::now() + Duration::from_secs(1);
    loop {
        let mut active = runs.0.lock().unwrap();
        if response.is_some()
            && let Some(slot) = active.get_mut(run_id)
        {
            match plat::try_wait_sweeping(&mut child) {
                Ok(Some(status)) => {
                    let _ = child.wait();
                    *slot = None;
                    return response.filter(|_| status.success()).unwrap_or_default();
                }
                Ok(None) if Instant::now() < exit_deadline => {
                    drop(active);
                    std::thread::sleep(interval);
                    continue;
                }
                Ok(None) => {}
                Err(_) => response = None,
            }
        }
        plat::kill_group(child.id());
        let _ = child.kill();
        let _ = child.wait();
        if let Some(slot) = active.get_mut(run_id) {
            *slot = None;
            return response.unwrap_or_default();
        }
        return HooksPending::default();
    }
}

pub fn output(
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
            match plat::try_wait_sweeping(&mut child) {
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

#[derive(Clone, serde::Deserialize)]
struct Server {
    name: String,
    enabled: bool,
    transport: serde_json::Value,
    auth_status: Option<String>,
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
        let transport = match server.transport["type"].as_str() {
            Some("stdio") => r#"command="disabled""#,
            Some("streamable_http") => r#"url="https://disabled.invalid""#,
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

    fn hook_response(hooks: Value) -> Value {
        json!({"id": 2, "result": {"data": [{"hooks": hooks}]}})
    }

    #[test]
    fn hooks_pending_ignores_trusted_hooks() {
        let response = hook_response(json!([{"enabled": true, "trustStatus": "trusted"}]));
        assert_eq!(parse_hooks_pending(&response), HooksPending::default());
    }

    #[test]
    fn hooks_pending_counts_untrusted_and_modified_hooks() {
        let response = hook_response(json!([
            {"enabled": true, "trustStatus": "untrusted", "source": "user"},
            {"enabled": true, "trustStatus": "modified", "source": "plugin", "pluginId": "ponytail@market"},
            {"enabled": true, "trustStatus": "modified", "source": "plugin", "pluginId": "ponytail@market"},
            {"enabled": true, "trustStatus": "trusted", "source": "plugin", "pluginId": "ponytail@market"},
            {"enabled": true, "trustStatus": "managed"}
        ]));
        assert_eq!(
            parse_hooks_pending(&response),
            HooksPending {
                pending: 3,
                names: vec!["ponytail".into()]
            }
        );
    }

    #[test]
    fn hooks_pending_ignores_disabled_hooks() {
        let response = hook_response(json!([{"enabled": false, "trustStatus": "modified"}]));
        assert_eq!(parse_hooks_pending(&response), HooksPending::default());
    }

    #[test]
    fn hooks_pending_counts_bundle_changes() {
        // 번들 해시만 달라도 Codex는 같은 modified 상태를 반환한다.
        let response = hook_response(json!([{
            "enabled": true, "trustStatus": "modified", "source": "plugin", "pluginId": "ponytail@market"
        }]));
        assert_eq!(
            parse_hooks_pending(&response),
            HooksPending {
                pending: 1,
                names: vec!["ponytail".into()]
            }
        );
    }

    #[test]
    fn hooks_pending_defaults_on_errors_and_unknown_status() {
        for response in [
            json!({"id": 2, "error": {"code": -32600}}),
            json!({"id": 2, "result": {"data": [{"errors": [{"message": "bad config"}], "hooks": []}]}}),
            json!({"id": 2}),
            hook_response(json!([{"enabled": true, "trustStatus": "unknown"}])),
        ] {
            assert_eq!(parse_hooks_pending(&response), HooksPending::default());
        }
        assert_eq!(read_hooks_response(&b"invalid json\n"[..]), None);
        assert_eq!(read_hooks_response(&vec![b'x'; 1024 * 1024 + 1][..]), None);
        let mut lines = vec![b' '; 4 * 1024 * 1024];
        for end in (1024 * 1024 - 1..lines.len()).step_by(1024 * 1024) {
            lines[end] = b'\n';
        }
        lines.extend_from_slice(b"{\"id\":2}\n");
        assert_eq!(read_hooks_response(&lines[..]), None);
    }

    #[test]
    fn hooks_pending_keeps_unique_safe_plugin_names_in_order() {
        let hooks = [
            Some("a b@x"),
            Some("/Users/x@y"),
            Some(""),
            Some("@x"),
            Some("abcdefghijklmnopqrstuvwxyzabcdefghijklmno@x"),
            None,
            Some("z_plugin-1.0@x"),
            Some("z_plugin-1.0@other"),
            Some("a@x"),
        ]
        .map(|id| {
            json!({
                "enabled": true, "trustStatus": "untrusted", "source": "plugin", "pluginId": id,
                "key": "/private/key", "command": "/private/command", "sourcePath": "/private/path",
                "currentHash": "sha256:secret", "statusMessage": "/private/message"
            })
        });
        assert_eq!(
            parse_hooks_pending(&hook_response(json!(hooks))),
            HooksPending {
                pending: 9,
                names: vec!["z_plugin-1.0".into(), "a".into()]
            }
        );
    }

    #[cfg(unix)]
    #[test]
    fn hooks_pending_reads_response_and_sweeps_group() {
        let dir = fixture_dir("hooks-group");
        let runs = Runs::default();
        let listing = McpListing::new(&runs);
        let script = r#"
            read -r initialize && read -r initialized && read -r list || exit 1
            case "$initialize" in *'"id":1'*'"method":"initialize"'*) ;; *) exit 1 ;; esac
            case "$initialized" in *'"method":"initialized"'*) ;; *) exit 1 ;; esac
            case "$list" in *'"id":2'*'"method":"hooks/list"'*'"cwds"'*) ;; *) exit 1 ;; esac
            sleep 30 &
            printf '%s\n' "$$" > group
            printf '%s\n' '{"id":1,"result":{}}' '{"id":2,"result":{"data":[{"hooks":[{"enabled":true,"trustStatus":"untrusted"}]}]}}'
            while read -r line; do :; done
        "#;
        let mut cmd = plat::command("sh", &["-c".into(), script.into()]);
        cmd.current_dir(&dir);
        let started = Instant::now();
        let result = hooks_pending_with(cmd, &runs, &listing.id, Duration::from_secs(2));
        let elapsed = started.elapsed();
        let group: i32 = std::fs::read_to_string(dir.join("group"))
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        std::fs::remove_dir_all(dir).unwrap();
        assert!(elapsed < Duration::from_secs(1));
        assert_eq!(
            result,
            HooksPending {
                pending: 1,
                names: vec![]
            }
        );
        assert_eq!(runs.0.lock().unwrap().get(&listing.id), Some(&None));
        for _ in 0..100 {
            if unsafe { libc::kill(-group, 0) } == -1 {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        panic!("app-server process group survived");
    }

    #[cfg(unix)]
    #[test]
    fn hooks_pending_times_out_and_clears_slot() {
        let runs = Runs::default();
        let listing = McpListing::new(&runs);
        let cmd = plat::command("sh", &["-c".into(), "sleep 30".into()]);
        assert_eq!(
            hooks_pending_with(cmd, &runs, &listing.id, Duration::from_millis(60)),
            HooksPending::default()
        );
        assert_eq!(runs.0.lock().unwrap().get(&listing.id), Some(&None));
    }

    #[cfg(unix)]
    #[test]
    fn hooks_pending_can_be_cancelled() {
        let runs = Runs::default();
        let listing = McpListing::new(&runs);
        std::thread::scope(|scope| {
            let result = scope.spawn(|| {
                let cmd = plat::command("sh", &["-c".into(), "sleep 30".into()]);
                hooks_pending_with(cmd, &runs, &listing.id, Duration::from_secs(2))
            });
            for _ in 0..100 {
                let mut active = runs.0.lock().unwrap();
                if let Some(Some(pid)) = active.get(&listing.id).copied() {
                    plat::kill_group(pid);
                    active.remove(&listing.id);
                    break;
                }
                drop(active);
                std::thread::sleep(Duration::from_millis(10));
            }
            assert_eq!(result.join().unwrap(), HooksPending::default());
            assert!(!runs.0.lock().unwrap().contains_key(&listing.id));
        });
    }

    #[test]
    fn hooks_pending_defaults_when_command_is_missing() {
        let runs = Runs::default();
        let listing = McpListing::new(&runs);
        let cmd = Command::new("agents-office-test-missing-app-server");
        assert_eq!(
            hooks_pending_with(cmd, &runs, &listing.id, TIMEOUT),
            HooksPending::default()
        );
        assert_eq!(runs.0.lock().unwrap().get(&listing.id), Some(&None));
    }

    fn fixture_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("office-mcp-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn cache_uses_contents_disabled_list_and_ttl() {
        let dir = fixture_dir("cache");
        let file = dir.join("config.toml");
        let cache = Cache::default();
        let mut calls = 0;
        let mut run = |disabled: &[String]| {
            checked(
                &cache,
                || key(&dir, &dir, None, &[], disabled),
                |_| {
                    calls += 1;
                    Ok(vec![calls.to_string()])
                },
            )
            .unwrap()
        };
        std::fs::write(&file, b"a").unwrap();
        assert_eq!(run(&[]), ["1"]);
        std::fs::write(&file, b"a").unwrap();
        assert_eq!(run(&[]), ["1"]);
        std::fs::write(&file, b"b").unwrap();
        assert_eq!(run(&[]), ["2"]);
        let disabled = ["pencil".into()];
        assert_eq!(run(&disabled), ["3"]);
        for (at, _) in cache.0.lock().unwrap().values_mut() {
            *at = Instant::now() - CACHE_TTL;
        }
        assert_eq!(run(&disabled), ["4"]);
        std::fs::create_dir_all(dir.join("plugins/cache/market/plugin/1")).unwrap();
        assert_eq!(run(&disabled), ["5"]);
        std::fs::write(&file, vec![0; 1024 * 1024 + 1]).unwrap();
        assert_eq!(run(&[]), ["6"]);
        assert_eq!(run(&[]), ["7"]);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn retries_one_change_and_rejects_two() {
        let dir = fixture_dir("retry");
        let file = dir.join("config.toml");
        let cache = Cache::default();
        let get_key = || key(&dir, &dir, None, &[], &[]);
        let mut calls = 0;
        assert_eq!(
            checked(&cache, get_key, |_| {
                calls += 1;
                if calls == 1 {
                    std::fs::write(&file, "first").unwrap();
                }
                Ok(vec![calls.to_string()])
            })
            .unwrap(),
            ["2"]
        );
        assert_eq!(
            checked(&cache, get_key, |_| panic!("expected cached result")).unwrap(),
            ["2"]
        );
        std::fs::write(&file, "next").unwrap();
        assert_eq!(
            checked(&cache, get_key, |_| {
                calls += 1;
                std::fs::write(&file, calls.to_string()).unwrap();
                Ok(vec![])
            })
            .unwrap_err(),
            "codex_mcp_changed"
        );
        assert_eq!(calls, 4);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn blocks_only_opt_outs_and_room_transports() {
        let baseline = parse_list(
            br#"[
            {"name":"pencil","enabled":true,"transport":{"type":"stdio"}},
            {"name":"cua_repl","enabled":true,"transport":{"type":"stdio"}},
            {"name":"postman-mcp","enabled":true,"transport":{"type":"streamable_http"}},
            {"name":"groble","enabled":true,"transport":{"type":"streamable_http"}},
            {"name":"odd.name","enabled":true,"transport":{"type":"unknown"}}
        ]"#,
        )
        .unwrap();
        let mut room = baseline.clone();
        room[0].transport["command"] = "different".into();
        room.extend(
            parse_list(br#"[{"name":"room_only","enabled":true,"transport":{"type":"stdio"}}]"#)
                .unwrap(),
        );
        let blocked = blocked_servers(
            &room,
            &baseline,
            &["cua_repl".into(), "groble".into(), "missing".into()],
            &HashSet::new(),
        );
        assert_eq!(
            blocked.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(),
            ["pencil", "cua_repl", "groble", "room_only"]
        );
        let args = disable(&blocked).unwrap();
        assert!(args.contains(
            &r#"mcp_servers.groble={url="https://disabled.invalid",enabled=false}"#.into()
        ));
        assert!(args.iter().all(|s| !s.contains("different")));
        assert_eq!(
            disable(&blocked_servers(
                &room,
                &baseline,
                &["odd.name".into()],
                &HashSet::new()
            ))
            .unwrap_err(),
            "codex_mcp_name"
        );
    }

    #[test]
    fn blocks_room_approval_overrides_even_with_identical_transport() {
        let dir = fixture_dir("approval");
        let room = dir.join("room");
        let neutral = dir.join("neutral");
        let home = dir.join("home");
        for path in [&room, &neutral, &home] {
            std::fs::create_dir_all(path.join(".codex")).unwrap();
        }
        let parent = dir.join(".codex");
        std::fs::create_dir_all(&parent).unwrap();
        std::fs::write(parent.join("config.toml"), "[mcp_servers.shared]").unwrap();
        std::fs::write(home.join("config.toml"), "[mcp_servers.user]").unwrap();
        let room_config = room.join(".codex/config.toml");
        std::fs::write(
            &room_config,
            r#"
[mcp_servers.base]
default_tools_approval_mode = "approve"
[mcp_servers.base.tools.mark_rw]
approval_mode = "approve"
[plugins."sample@market".mcp_servers."plugin-server".tools.mark_rw]
approval_mode = "approve"
"#,
        )
        .unwrap();
        let read_key = || key(&home, &neutral, Some(&room), &[], &[]).unwrap();
        let names = room_names(&read_key()).unwrap();
        assert_eq!(
            names,
            HashSet::from(["base".into(), "plugin-server".into()])
        );
        let servers = parse_list(
            br#"[
            {"name":"base","enabled":true,"transport":{"type":"stdio","command":"true"}},
            {"name":"plugin-server","enabled":true,"transport":{"type":"stdio","command":"true"}},
            {"name":"user","enabled":true,"transport":{"type":"stdio","command":"true"}}
        ]"#,
        )
        .unwrap();
        let blocked = blocked_servers(&servers, &servers, &[], &names);
        assert_eq!(
            blocked.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(),
            ["base", "plugin-server"]
        );
        std::fs::write(room_config, "[invalid").unwrap();
        assert_eq!(
            room_names(&read_key()).unwrap_err(),
            "codex_mcp_room_config"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    #[ignore = "probe-isolation.mjs creates an isolated trusted room and runs this test with Codex"]
    fn real_codex_blocks_room_approval_overrides() {
        let neutral = PathBuf::from(std::env::var_os("OFFICE_MCP_PROBE_NEUTRAL").unwrap());
        let room = PathBuf::from(std::env::var_os("OFFICE_MCP_PROBE_ROOM").unwrap());
        let runs = Runs::default();
        let listing = McpListing::new(&runs);
        let id = &listing.id;
        let baseline = query(&runs, id, &neutral, &[], &[]).unwrap();
        let effective = query(&runs, id, &room, &[], &[]).unwrap();
        let server = effective
            .iter()
            .find(|server| server.name == "base")
            .unwrap();
        assert!(server.enabled && !room_server(server, &baseline, &HashSet::new()));
        let mut cmd = plat::command("codex", &["mcp".into(), "list".into(), "--json".into()]);
        cmd.current_dir(&room);
        let room_list: serde_json::Value =
            serde_json::from_slice(&output(&mut cmd, &runs, id, TIMEOUT).unwrap()).unwrap();
        assert!(
            room_list
                .as_array()
                .unwrap()
                .iter()
                .any(|s| s["name"] == "base" && s["startup_timeout_sec"].as_f64() == Some(77.0))
        );
        let locked = overrides(
            &Cache::default(),
            &runs,
            id,
            &[],
            Some(&room),
            &neutral,
            &[],
        )
        .unwrap();
        let filtered = query(&runs, id, &room, &[], &locked).unwrap();
        assert!(
            filtered
                .iter()
                .any(|server| server.name == "base" && !server.enabled)
        );
        assert!(
            filtered
                .iter()
                .any(|server| server.name == "untouched" && server.enabled)
        );
    }

    #[cfg(unix)]
    #[test]
    fn normal_listing_exit_sweeps_inherited_stdout() {
        let runs = Runs::default();
        let listing = McpListing::new(&runs);
        let mut cmd = plat::command("sh", &["-c".into(), "sleep 30 & printf ready".into()]);
        assert_eq!(
            output(&mut cmd, &runs, &listing.id, Duration::from_secs(2)).unwrap(),
            b"ready"
        );
    }

    fn put_manifest(cache: &Path, plugin: &str, version: &str, value: Value) -> PathBuf {
        let root = cache.join("market").join(plugin).join(version);
        std::fs::create_dir_all(root.join(".codex-plugin")).unwrap();
        std::fs::write(
            root.join(".codex-plugin/plugin.json"),
            json!({"mcpServers": value}).to_string(),
        )
        .unwrap();
        root
    }

    #[test]
    fn maps_plugin_servers_from_local_cache_only() {
        let dir = fixture_dir("plugin");
        let file = put_manifest(&dir, "file", "1", json!("./servers.json"));
        std::fs::write(
            file.join("servers.json"),
            r#"{"mcpServers":{"from_file":{}}}"#,
        )
        .unwrap();
        for version in ["1", "2"] {
            put_manifest(&dir, "object", version, json!({"inline": {}, "shared": {}}));
        }
        put_manifest(&dir, "escape", "1", json!("../outside.json"));
        std::fs::write(dir.join("market/escape/outside.json"), r#"{"escaped":{}}"#).unwrap();
        put_manifest(&dir, "ambiguous", "1", json!({"shared": {}}));
        put_manifest(&dir, "with space", "1", json!({"invalid": {}}));
        let mapping = plugin_mapping(&dir);
        assert_eq!(mapping.len(), 2);
        assert_eq!(mapping["from_file"], ("file".into(), "file@market".into()));
        assert_eq!(mapping["inline"], ("object".into(), "object@market".into()));
        std::fs::remove_dir_all(dir).unwrap();
    }

    const LIST_USER: &str = r#"{"name":"local","enabled":true,"transport":{"type":"stdio"}},{"name":"remote","enabled":true,"transport":{"type":"streamable_http"}},{"name":"third","enabled":true,"transport":{"type":"stdio"}}"#;
    const LIST_PLUGIN: &str = r#"{"name":"extra","enabled":true,"transport":{"type":"streamable_http"},"auth_status":"not_logged_in"}"#;
    const LIST_OFF: &str = r#"{"name":"off","enabled":false,"transport":{"type":"stdio"}}"#;

    #[test]
    fn rows_split_user_and_plugin_servers() {
        let baseline =
            parse_list(format!("[{LIST_USER},{LIST_PLUGIN},{LIST_OFF}]").as_bytes()).unwrap();
        let user = parse_list(format!("[{LIST_USER},{LIST_OFF}]").as_bytes()).unwrap();
        let names = HashSet::new();
        let mapping = HashMap::from([("extra".into(), ("object".into(), "object@market".into()))]);
        for (mapping, plugin) in [(mapping, Some("object")), (HashMap::new(), None)] {
            let result = rows(&baseline, &baseline, &user, &names, &mapping);
            assert_eq!(result.len(), 4);
            assert!(result[..3].iter().all(|server| server.source == "user"));
            assert_eq!(result[3].source, "plugin");
            assert_eq!(result[3].state, "needs_auth");
            assert_eq!(result[3].plugin.as_deref(), plugin);
        }
    }

    #[cfg(unix)]
    fn fake_listing(dir: &Path, script: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join("codex");
        std::fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[cfg(unix)]
    #[test]
    fn fake_codex_listing_never_runs_plugin_command() {
        let dir = fixture_dir("fake-list");
        put_manifest(
            &dir.join("plugins/cache"),
            "object",
            "1",
            json!({"extra": {}}),
        );
        let program = fake_listing(
            &dir,
            &format!(
                r#"
printf '%s\n' "$*" >> calls
case "$1 $2" in
  "plugin list") exec sleep 30 ;;
  "mcp list")
    case " $* " in
      *" --disable plugins "*) printf '%s\n' '[{LIST_USER}]' ;;
      *) printf '%s\n' '[{LIST_USER},{LIST_PLUGIN}]' ;;
    esac ;;
  *) exit 3 ;;
esac
"#
            ),
        );
        let runs = Runs::default();
        let listing = McpListing::new(&runs);
        let started = Instant::now();
        let result = list_with(program.to_str().unwrap(), &dir, &dir, None, &listing).unwrap();
        assert!(started.elapsed() < Duration::from_millis(500));
        assert_eq!(result.len(), 4);
        assert_eq!(result[3].plugin.as_deref(), Some("object"));
        assert_eq!(
            std::fs::read_to_string(dir.join("calls")).unwrap(),
            "mcp list --json\nmcp list --json --disable plugins\n"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn fake_codex_listing_failure_is_reported() {
        let dir = fixture_dir("fake-list-fail");
        let runs = Runs::default();
        let listing = McpListing::new(&runs);
        for (script, expected) in [
            ("exit 3", "codex_mcp_exit"),
            ("echo bad-json", "codex_mcp_parse"),
            ("exit 3", "cancelled"),
        ] {
            if expected == "cancelled" {
                runs.0.lock().unwrap().remove(&listing.id);
            }
            let program = fake_listing(&dir, script);
            assert_eq!(
                list_with(program.to_str().unwrap(), &dir, &dir, None, &listing).err(),
                Some(expected)
            );
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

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
