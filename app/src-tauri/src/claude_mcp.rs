use crate::{McpListing, McpServer, codex_mcp, plat};
use serde::de::{MapAccess, Visitor, value::MapAccessDeserializer};
use serde::{Deserialize, Deserializer};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Default)]
pub struct Known {
    state: Mutex<ProbeState>,
    probing: Mutex<()>,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Probe {
    No,
    Due,
    Fresh,
}

#[derive(Default)]
struct ProbeState {
    last_probe: Option<Instant>,
    servers: BTreeMap<String, McpServer>,
}

impl ProbeState {
    fn wanted(&self, probe: Probe, asked: Instant) -> bool {
        match probe {
            Probe::No => false,
            Probe::Due => self
                .last_probe
                .is_none_or(|at| at.elapsed() >= Duration::from_secs(60)),
            Probe::Fresh => self.last_probe.is_none_or(|at| at < asked),
        }
    }

    fn record(&mut self, started: Instant, observed: Vec<McpServer>, replace: bool) {
        self.last_probe = Some(started);
        if replace {
            self.servers.clear();
        } else {
            for server in self.servers.values_mut() {
                server.state = "unknown";
            }
        }
        self.servers.extend(
            observed
                .into_iter()
                .map(|server| (server.name.clone(), server)),
        );
    }
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Option<T> {
    let metadata = path.metadata().ok()?;
    if !metadata.is_file() || metadata.len() > 4 * 1024 * 1024 {
        return None;
    }
    serde_json::from_reader(std::io::BufReader::new(std::fs::File::open(path).ok()?)).ok()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    name: Option<String>,
    mcp_servers: Option<PluginServers>,
}

enum PluginServers {
    File(String),
    Inline(BTreeMap<String, UserServer>),
}

impl<'de> Deserialize<'de> for PluginServers {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ServersVisitor;
        impl<'de> Visitor<'de> for ServersVisitor {
            type Value = PluginServers;

            fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str("an MCP server map or a relative path")
            }

            fn visit_str<E: serde::de::Error>(self, path: &str) -> Result<Self::Value, E> {
                Ok(PluginServers::File(path.into()))
            }

            fn visit_map<M: MapAccess<'de>>(self, map: M) -> Result<Self::Value, M::Error> {
                BTreeMap::deserialize(MapAccessDeserializer::new(map)).map(PluginServers::Inline)
            }
        }
        deserializer.deserialize_any(ServersVisitor)
    }
}

fn plugin_servers(root: &Path, entry: PluginServers) -> Option<BTreeMap<String, UserServer>> {
    let path = match entry {
        PluginServers::Inline(servers) => return Some(servers),
        PluginServers::File(path) => path,
    };
    let path = Path::new(&path);
    if !path.components().all(|c| {
        matches!(
            c,
            std::path::Component::Normal(_) | std::path::Component::CurDir
        )
    }) {
        return None;
    }
    let root = root.canonicalize().ok()?;
    let path = root.join(path).canonicalize().ok()?;
    if !path.starts_with(&root) {
        return None;
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Wrapped {
        mcp_servers: Option<BTreeMap<String, UserServer>>,
    }
    read_json::<Wrapped>(&path)
        .and_then(|entry| entry.mcp_servers)
        .or_else(|| read_json(&path))
}

pub fn manifest_server_names(root: &Path, manifest: &Path) -> Option<Vec<String>> {
    let root = root.canonicalize().ok()?;
    let manifest = manifest.canonicalize().ok()?;
    if !manifest.starts_with(&root) {
        return None;
    }
    let manifest: Manifest = read_json(&manifest)?;
    Some(
        plugin_servers(&root, manifest.mcp_servers?)?
            .into_keys()
            .collect(),
    )
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Settings {
    enabled_plugins: BTreeMap<String, bool>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Installed {
    plugins: BTreeMap<String, Vec<Install>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Install {
    install_path: Option<std::path::PathBuf>,
}

#[derive(Default, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct UserConfig {
    mcp_servers: BTreeMap<String, UserServer>,
    claude_ai_mcp_ever_connected: Vec<String>,
}

#[derive(serde::Deserialize)]
struct UserServer {
    #[serde(rename = "type")]
    kind: Option<String>,
    enabled: Option<bool>,
}

fn servers(root: &Path, config: &Path) -> Result<Vec<McpServer>, &'static str> {
    let config: UserConfig = match std::fs::File::open(config) {
        Ok(file) => {
            serde_json::from_reader(std::io::BufReader::new(file)).map_err(|_| "mcp_list_parse")?
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => UserConfig::default(),
        Err(_) => return Err("mcp_list_read"),
    };
    let mut result = Vec::new();
    for (name, entry) in config.mcp_servers {
        if entry.enabled == Some(false) {
            continue;
        }
        let transport = match entry.kind.as_deref() {
            None | Some("stdio") => Some("stdio"),
            Some("http" | "sse") => Some("http"),
            _ => None,
        };
        result.push(McpServer {
            transport,
            ..McpServer::new(&name, "user")
        });
    }
    for name in config.claude_ai_mcp_ever_connected {
        result.push(McpServer {
            transport: Some("http"),
            ..McpServer::new(&name, "connector")
        });
    }
    let settings: Settings = read_json(&root.join("settings.json")).unwrap_or_default();
    let installed: Installed =
        read_json(&root.join("plugins/installed_plugins.json")).unwrap_or_default();
    for (id, records) in installed.plugins {
        if settings.enabled_plugins.get(&id) != Some(&true) {
            continue;
        }
        let Some(dir) = records.first().and_then(|r| r.install_path.as_deref()) else {
            continue;
        };
        let manifest: Option<Manifest> = read_json(&dir.join(".claude-plugin/plugin.json"));
        let name = manifest
            .as_ref()
            .and_then(|m| m.name.as_deref())
            .unwrap_or_else(|| id.split('@').next().unwrap_or(&id))
            .to_owned();
        let mut entries =
            plugin_servers(dir, PluginServers::File(".mcp.json".into())).unwrap_or_default();
        if let Some(entries_from_manifest) = manifest
            .and_then(|m| m.mcp_servers)
            .and_then(|entry| plugin_servers(dir, entry))
        {
            entries.extend(entries_from_manifest);
        }
        for (server, entry) in entries {
            if entry.enabled == Some(false) {
                continue;
            }
            result.push(McpServer {
                plugin: Some(name.clone()),
                plugin_id: Some(id.clone()),
                ..McpServer::new(&format!("plugin:{name}:{server}"), "plugin")
            });
        }
    }
    Ok(result)
}

fn probe(
    neutral: &Path,
    disabled: &[String],
    listing: &McpListing,
) -> Result<Vec<McpServer>, &'static str> {
    let settings = json!({
        "disableAllHooks": true,
        "deniedMcpServers": disabled.iter().map(|name| json!({"serverName": name})).collect::<Vec<_>>()
    }).to_string();
    let mut cmd = plat::command(
        "claude",
        &[
            "-p".into(),
            "/model".into(),
            "--output-format".into(),
            "stream-json".into(),
            "--verbose".into(),
            "--setting-sources".into(),
            "user".into(),
            "--settings".into(),
            settings,
            "--permission-mode".into(),
            "manual".into(),
        ],
    );
    cmd.current_dir(neutral);
    let bytes = codex_mcp::output(&mut cmd, listing.runs, &listing.id, Duration::from_secs(10))?;
    let entries = bytes
        .split(|&b| b == b'\n')
        .filter_map(|line| serde_json::from_slice::<Value>(line).ok())
        .find(|line| line["type"] == "system" && line["subtype"] == "init")
        .and_then(|mut line| line["mcp_servers"].take().as_array().cloned())
        .ok_or("mcp_list_parse")?;
    Ok(entries
        .iter()
        .filter_map(|entry| {
            let name = entry["name"].as_str()?;
            let source = match entry["source"].as_str() {
                Some("user") => "user",
                Some("plugin") => "plugin",
                Some("claudeai") => "connector",
                _ => return None,
            };
            let plugin = name
                .strip_prefix("plugin:")
                .and_then(|s| s.split_once(':'))
                .map(|(name, _)| name.into());
            let state = match entry["status"].as_str() {
                Some("connected") => "connected",
                Some("needs-auth") => "needs_auth",
                Some("failed") => "failed",
                _ => "unknown",
            };
            Some(McpServer {
                state,
                plugin,
                ..McpServer::new(name, source)
            })
        })
        .collect())
}

pub fn list(
    known: &Known,
    neutral: &Path,
    probe: Probe,
    disabled: &[String],
    listing: &McpListing,
) -> Result<Vec<McpServer>, &'static str> {
    let home = plat::home();
    let profile = std::env::var_os("CLAUDE_CONFIG_DIR").map(std::path::PathBuf::from);
    let root = profile.clone().unwrap_or_else(|| home.join(".claude"));
    let config = profile.as_ref().unwrap_or(&home).join(".claude.json");
    let mut result = servers(&root, &config)?;
    if probe != Probe::No {
        let asked = Instant::now();
        let _guard = known.probing.lock().unwrap();
        if known.state.lock().unwrap().wanted(probe, asked) {
            let started = Instant::now();
            let observed = self::probe(neutral, disabled, listing)?;
            known
                .state
                .lock()
                .unwrap()
                .record(started, observed, probe == Probe::Fresh);
        }
    }

    let state = known.state.lock().unwrap();
    for server in state.servers.values() {
        if let Some(existing) = result.iter_mut().find(|s| s.name == server.name) {
            existing.state = server.state;
        } else {
            result.push(server.clone());
        }
    }
    // 실측이 끈 서버를 열지 않아도 저장한 이름은 다시 켤 수 있다.
    for name in disabled {
        if result.iter().any(|s| &s.name == name) {
            continue;
        }
        let mut server = McpServer::new(name, "user");
        if let Some((plugin, _)) = name.strip_prefix("plugin:").and_then(|s| s.split_once(':')) {
            server.source = "plugin";
            server.plugin = Some(plugin.into());
        } else if name.starts_with("claude.ai ") {
            server.source = "connector";
            server.transport = Some("http");
        }
        result.push(server);
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_oversized_json() {
        let path =
            std::env::temp_dir().join(format!("office-oversized-json-{}", std::process::id()));
        let mut json = b"{}".to_vec();
        json.resize(4 * 1024 * 1024, b' ');
        std::fs::write(&path, &json).unwrap();
        assert!(read_json::<Value>(&path).is_some());
        json.push(b' ');
        std::fs::write(&path, &json).unwrap();
        assert!(read_json::<Value>(&path).is_none());
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn probe_interval_does_not_discard_names_omitted_by_later_probes() {
        let mut state = ProbeState::default();
        assert!(state.wanted(Probe::Due, Instant::now()));
        state.record(
            Instant::now(),
            vec![McpServer::new("discovered", "connector")],
            false,
        );
        assert!(!state.wanted(Probe::Due, Instant::now()));
        state.last_probe = Some(Instant::now() - Duration::from_secs(60));
        assert!(state.wanted(Probe::Due, Instant::now()));
        state.record(Instant::now(), vec![], false);
        assert!(state.servers.contains_key("discovered"));
    }

    #[test]
    fn forced_probe_ignores_cooldown() {
        let asked = Instant::now();
        let mut state = ProbeState {
            last_probe: Some(asked - Duration::from_millis(1)),
            ..Default::default()
        };
        assert!(!state.wanted(Probe::Due, asked));
        assert!(state.wanted(Probe::Fresh, asked));
        state.last_probe = Some(asked + Duration::from_millis(1));
        assert!(!state.wanted(Probe::Fresh, asked));
    }

    #[test]
    fn fresh_probe_replaces_earlier_names() {
        let mut state = ProbeState::default();
        state.record(
            Instant::now(),
            vec![McpServer::new("discovered", "connector")],
            false,
        );
        state.record(Instant::now(), vec![], true);
        assert!(state.servers.is_empty());
    }

    #[test]
    fn lists_user_connectors_and_enabled_plugins_without_room_servers() {
        let root = std::env::temp_dir().join(format!("office-claude-mcp-{}", std::process::id()));
        let plugin = root.join("plugin");
        std::fs::create_dir_all(plugin.join(".claude-plugin")).unwrap();
        std::fs::create_dir_all(root.join("plugins")).unwrap();
        let put = |path: &Path, value: Value| std::fs::write(path, value.to_string()).unwrap();
        put(
            &root.join(".claude.json"),
            json!({
                "mcpServers": { "pencil": { "env": {"X": "synthetic"} }, "off": { "enabled": false } },
                "claudeAiMcpEverConnected": ["claude.ai Supabase"],
                "projects": { "/room": { "mcpServers": { "room": {} } } }
            }),
        );
        put(
            &root.join("settings.json"),
            json!({ "enabledPlugins": { "id@market": true, "off@market": false } }),
        );
        put(
            &root.join("plugins/installed_plugins.json"),
            json!({ "plugins": {
            "id@market": [{"installPath": plugin}], "off@market": [{"installPath": plugin}]
        } }),
        );
        put(
            &plugin.join(".claude-plugin/plugin.json"),
            json!({"name":"sample", "mcpServers": {"remote": {"type":"http"}}}),
        );
        put(
            &plugin.join(".mcp.json"),
            json!({"mcpServers":{"local":{}}}),
        );
        let list = servers(&root, &root.join(".claude.json")).unwrap();
        let names = list
            .iter()
            .map(|s| (s.name.as_str(), s.source))
            .collect::<Vec<_>>();
        assert_eq!(
            names,
            [
                ("pencil", "user"),
                ("claude.ai Supabase", "connector"),
                ("plugin:sample:local", "plugin"),
                ("plugin:sample:remote", "plugin")
            ]
        );
        assert!(!serde_json::to_string(&list).unwrap().contains("synthetic"));
        std::fs::remove_dir_all(root).unwrap();
    }
}
