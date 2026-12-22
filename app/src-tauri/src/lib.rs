mod agy;
mod browser;
mod codex_mcp;
mod codex_patch;
mod codex_rpc;
mod claude_mcp;
#[cfg(target_os = "macos")]
mod claude_scratch;
mod cli_update;
mod deletion;
mod plat;
mod rules;
mod state;
mod store;
mod term;
mod text;
mod update;
mod web;

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

/// 실행 중인 CLI: 실행 id -> 프로세스 그룹 id. 설정을 검사하는 동안은 None.
#[derive(Default)]
struct Runs(Mutex<HashMap<String, Option<u32>>>);

struct McpListing<'a> {
    runs: &'a Runs,
    id: String,
}

impl<'a> McpListing<'a> {
    fn new(runs: &'a Runs) -> Self {
        use std::sync::atomic::{AtomicU64, Ordering};
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let id = format!("mcp-list-{}", NEXT.fetch_add(1, Ordering::Relaxed));
        runs.0.lock().unwrap().insert(id.clone(), None);
        Self { runs, id }
    }
}

impl Drop for McpListing<'_> {
    fn drop(&mut self) {
        self.runs.0.lock().unwrap().remove(&self.id);
    }
}

/// 입력을 열어 둔 실행: 실행 id -> 표준 입력. 로그인 명령처럼 실행 중에 사용자의 입력을 받아야 하는 경우에 쓴다.
#[derive(Default)]
struct Inputs(Mutex<HashMap<String, std::process::ChildStdin>>);

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Line {
    run_id: String,
    line: String,
}

/// 시험 창의 자리를 적어 두는 파일(app/e2e/.window). 시험용 빌드를 시험 자료 폴더로 띄웠을 때만 쓴다.
#[cfg(feature = "e2e")]
fn e2e_window_file() -> Option<std::path::PathBuf> {
    std::env::var("OFFICE_DATA_DIR").ok().map(|d| std::path::Path::new(&d).with_file_name(".window"))
}

#[cfg(all(feature = "e2e", target_os = "macos"))]
fn keep_e2e_webview_rendering(window: &tauri::WebviewWindow) {
    use objc2::{msg_send, runtime::{AnyObject, Bool}, sel};

    if let Err(error) = window.with_webview(|webview| {
        let setter = sel!(_setWindowOcclusionDetectionEnabled:);
        // with_webview supplies a live WKWebView on the main thread.
        unsafe {
            let view = &*webview.inner().cast::<AnyObject>();
            let supported: Bool = msg_send![view, respondsToSelector: setter];
            if supported.as_bool() {
                let _: () = msg_send![view, _setWindowOcclusionDetectionEnabled: Bool::NO];
            } else {
                eprintln!("e2e: WKWebView does not support window occlusion configuration");
            }
        }
    }) {
        eprintln!("e2e: could not configure window occlusion: {error}");
    }
}

/// 앱이 자료를 두는 폴더. 시험용 빌드에서는 OFFICE_DATA_DIR로 바꿔 실제 자료와 섞이지 않게 한다.
fn data_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    #[cfg(feature = "e2e")]
    let over = std::env::var("OFFICE_DATA_DIR").ok();
    #[cfg(not(feature = "e2e"))]
    let over: Option<String> = None;
    let dir = match over {
        Some(d) => d.into(),
        None => app.path().app_data_dir().map_err(|e| e.to_string())?,
    };
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// 방의 기본 위치는 문서 폴더 아래 `agent_office`다. 시험용 자료 경로가 지정되면 그 아래 `rooms`를 쓴다.
#[tauri::command]
fn base_folder_default(app: AppHandle) -> Result<String, String> {
    let dir = if cfg!(feature = "e2e") && std::env::var("OFFICE_DATA_DIR").is_ok() {
        data_dir(&app)?.join("rooms")
    } else {
        app.path().document_dir().map_err(|e| e.to_string())?.join("agent_office")
    };
    Ok(dir.display().to_string())
}

#[tauri::command]
fn base_folder(app: AppHandle, db: State<store::Db>) -> Result<String, String> {
    match store::setting_get(&db.0.lock().unwrap(), "base_folder")? {
        Some(path) => Ok(path),
        None => base_folder_default(app),
    }
}

fn save_base_folder(c: &rusqlite::Connection, path: Option<&str>) -> Result<(), String> {
    if let Some(value) = path {
        let path = std::path::Path::new(value);
        if !path.is_absolute() {
            return Err("not_absolute".into());
        }
        if !path.is_dir() {
            return Err("not_a_folder".into());
        }
    }
    store::setting_set(c, "base_folder", path)
}

#[tauri::command]
fn base_folder_set(app: AppHandle, db: State<store::Db>, path: Option<String>) -> Result<String, String> {
    let folder = match &path {
        Some(path) => path.clone(),
        None => base_folder_default(app)?,
    };
    save_base_folder(&db.0.lock().unwrap(), path.as_deref())?;
    Ok(folder)
}

#[cfg(test)]
#[test]
fn base_folder_setting_validates_and_preserves_path() {
    let c = store::open(std::path::Path::new(":memory:")).unwrap();
    let dir = std::env::current_dir().unwrap();
    let path = dir.join(".");
    let file = dir.join("Cargo.toml");
    let missing = file.join("missing");
    save_base_folder(&c, path.to_str()).unwrap();
    assert_eq!(save_base_folder(&c, Some("relative")), Err("not_absolute".into()));
    for bad in [file, missing] {
        assert_eq!(save_base_folder(&c, bad.to_str()), Err("not_a_folder".into()));
    }
    assert_eq!(store::setting_get(&c, "base_folder").unwrap().as_deref(), path.to_str());
    save_base_folder(&c, None).unwrap();
    assert_eq!(store::setting_get(&c, "base_folder").unwrap(), None);
}

/// 돌고 있는 CLI를 파일에 적어 둔다. 앱이 강제로 죽으면 다음 실행 때 이 목록으로 남은 것을 치운다.
fn pid_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    Some(data_dir(app).ok()?.join("running.pids"))
}

fn write_pids(app: &AppHandle, rows: &[(u32, String)]) {
    if let Some(f) = pid_file(app) {
        let _ = std::fs::write(f, rows.iter().map(|(p, c)| format!("{p}\t{c}\n")).collect::<String>());
    }
}

fn read_pids(app: &AppHandle) -> Vec<(u32, String)> {
    pid_file(app)
        .and_then(|f| std::fs::read_to_string(f).ok())
        .unwrap_or_default()
        .lines()
        .filter_map(|l| l.split_once('\t').and_then(|(p, c)| Some((p.parse().ok()?, c.to_string()))))
        .collect()
}

fn track(app: &AppHandle, pid: u32, cmd: &str) {
    let mut rows = read_pids(app);
    rows.push((pid, cmd.to_string()));
    write_pids(app, &rows);
}

fn untrack(app: &AppHandle, pid: u32) {
    let rows: Vec<_> = read_pids(app).into_iter().filter(|(p, _)| *p != pid).collect();
    write_pids(app, &rows);
}

/// 목록에 적을 이름: 띄운 직후 그 pid가 실제로 돌리는 프로그램의 이름. 띄운 명령의 이름과 다를 수 있다.
/// 윈도우에서 npm으로 깐 CLI(`codex.cmd`)는 `cmd.exe`가 돌리고, 맥에서 스크립트로 된 CLI는 `node`가 돌린다.
/// 이름을 읽지 못하면 명령의 이름을 적는다.
fn tracked_name(pid: u32, cmd: &str) -> String {
    let comm = plat::process_name(pid);
    if comm.is_empty() { plat::base_name(cmd) } else { comm }
}

/// 지난 실행이 남긴 CLI를 끝낸다. pid가 다른 프로그램에 다시 쓰였을 수 있으므로 이름이 같을 때만 끝낸다.
fn sweep_orphans(app: &AppHandle) -> usize {
    let mut n = 0;
    for (pid, name) in read_pids(app) {
        let comm = plat::process_name(pid);
        if !comm.is_empty() && comm == plat::base_name(&name) {
            plat::kill_group(pid);
            n += 1;
        }
    }
    write_pids(app, &[]);
    n
}

/// 이 앱을 AI 도구의 터미널에서 띄우면 그 도구의 세션 변수가 딸려 온다. 아이콘으로 띄운 것과 같게 지운다.
/// 로그인 자리(`CLAUDE_CONFIG_DIR`)는 사용자가 정한 것이므로 남긴다.
fn scrub_env() {
    let drop: Vec<String> = std::env::vars()
        .map(|(k, _)| k)
        .filter(|k| k != "CLAUDE_CONFIG_DIR" && (k.starts_with("CLAUDE_") || k == "CLAUDECODE" || k.starts_with("ORCA_")))
        .collect();
    for k in drop {
        unsafe { std::env::remove_var(k) };
    }
}

fn absolute_folder(folder: &str) -> Result<&std::path::Path, String> {
    let path = std::path::Path::new(folder);
    if path.is_absolute() { Ok(path) } else { Err("no_folder".into()) }
}

#[tauri::command]
fn tour_auto() -> bool {
    #[cfg(feature = "e2e")]
    if std::env::var_os("OFFICE_DATA_DIR").is_some() && std::env::var_os("OFFICE_E2E_TOUR_AUTO").as_deref() != Some(std::ffi::OsStr::new("1")) {
        return false;
    }
    true
}

/// CLI 하나를 띄운다. 프롬프트는 stdin, 출력은 줄 단위 이벤트(`cli-line`)로 흘린다.
#[tauri::command]
async fn run_cli(
    app: AppHandle,
    run_id: String,
    cmd: String,
    args: Vec<String>,
    prompt: String,
    cwd: Option<String>,
    keep_stdin: Option<bool>,
    stream_stderr: Option<bool>,
    codex_turn: Option<codex_rpc::Turn>,
) -> Result<i32, String> {
    let cwd = if run_id.starts_with("cli-update-") || run_id.starts_with("status-cli-") {
        Some(data_dir(&app).map_err(|e| format!("folder_failed:{e}"))?.to_string_lossy().into_owned())
    } else {
        cwd
    };
    cwd.as_deref().map(absolute_folder).transpose()?;
    if codex_turn.is_some() && (cmd != "codex" || args.first().map(String::as_str) != Some("app-server")
        || cwd.is_none() || keep_stdin.unwrap_or(false) || stream_stderr.unwrap_or(false)) {
        return Err("codex_invalid_turn".into());
    }
    let profile = args.iter().find_map(|v| v.strip_prefix("default_permissions=").map(str::to_owned))
        .map(|v| serde_json::from_str::<String>(&v).map_err(|_| "codex_profile")).transpose()?;
    app.state::<Runs>().0.lock().unwrap().insert(run_id.clone(), None);
    tauri::async_runtime::spawn_blocking(move || {
        let runs_state = app.state::<Runs>();
        let mut args = args;
        if let ("agy", Some(folder)) = (cmd.as_str(), cwd.as_deref()) {
            agy::allow_cache(&mut args, std::path::Path::new(folder));
        }
        let mut c = plat::command(&cmd, &args);
        let overrides = if codex_turn.is_some() || codex_mcp::needs_check(&cmd, &args) {
            (|| {
                let disabled = mcp_disabled(&app.state::<store::Db>(), "codex")?;
                codex_mcp::overrides(
                    &app.state::<codex_mcp::Cache>(), &runs_state, &run_id, &args,
                    cwd.as_deref().map(std::path::Path::new), &data_dir(&app)?, &disabled,
                ).map_err(String::from)
            })()
        } else {
            Ok(vec![])
        };
        c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        if let Some(d) = &cwd {
            c.current_dir(d);
        }
        #[cfg(target_os = "macos")]
        let scratch = claude_scratch::before(&cmd, &args, cwd.as_deref());
        let mut runs = runs_state.0.lock().unwrap();
        if !runs.contains_key(&run_id) { return Err("cancelled".into()); }
        let started = (|| {
            c.args(overrides?);
            let child = c.spawn().map_err(|e| format!("spawn_failed:{:?}:{e}", e.kind()))?;
            Ok::<_, String>(child)
        })();
        let mut child = started.inspect_err(|_| { runs.remove(&run_id); })?;
        let pid = child.id();
        runs.insert(run_id.clone(), Some(pid));
        drop(runs);
        track(&app, pid, &tracked_name(pid, &cmd));

        // stdin, stderr를 따로 돌려야 큰 입력·큰 오류 출력에서 서로 막히지 않는다.
        let mut stdin = child.stdin.take().unwrap();
        let keep = keep_stdin.unwrap_or(false);
        let mut rpc = None;
        let writer = if let Some(turn) = codex_turn {
            rpc = Some((turn, cwd.unwrap(), prompt, stdin));
            None
        } else if keep {
            // 입력을 닫지 않고 둔다. 나중에 cli_input이 한 번 쓰고 닫는다.
            let _ = stdin.write_all(prompt.as_bytes());
            app.state::<Inputs>().0.lock().unwrap().insert(run_id.clone(), stdin);
            None
        } else {
            Some(std::thread::spawn(move || {
                let _ = stdin.write_all(prompt.as_bytes());
            }))
        };
        let mut stderr = child.stderr.take().unwrap();
        let err_app = app.clone();
        let err_run = run_id.clone();
        let err_reader = std::thread::spawn(move || {
            let mut buf = Vec::new();
            if stream_stderr.unwrap_or(false) {
                let mut reader = BufReader::new(stderr);
                let mut line = Vec::new();
                while let Ok(n) = reader.read_until(b'\n', &mut line) {
                    if n == 0 {
                        break;
                    }
                    let text = String::from_utf8_lossy(&line).trim_end_matches(['\n', '\r']).to_string();
                    let _ = err_app.emit("cli-line", Line { run_id: err_run.clone(), line: text });
                    buf.extend_from_slice(&line);
                    line.clear();
                }
            } else {
                let _ = stderr.read_to_end(&mut buf);
            }
            let s = String::from_utf8_lossy(&buf).into_owned();
            let start = s.len().saturating_sub(2000);
            s[s.char_indices().map(|(i, _)| i).find(|&i| i >= start).unwrap_or(0)..].to_string()
        });

        let stdout = child.stdout.take().unwrap();
        let out_app = app.clone();
        let out_run = run_id.clone();
        let out_reader = std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            if let Some((turn, folder, text, stdin)) = rpc {
                return turn.run(std::path::Path::new(&folder), profile, text, reader, stdin, |msg| {
                    let _ = out_app.emit("cli-line", Line { run_id: out_run.clone(), line: msg.to_string() });
                });
            }
            let mut buf = Vec::new();
            loop {
                buf.clear();
                match reader.read_until(b'\n', &mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {
                        let line = String::from_utf8_lossy(&buf).trim_end_matches(['\n', '\r']).to_string();
                        let _ = out_app.emit("cli-line", Line { run_id: out_run.clone(), line });
                    }
                }
            }
            Ok(())
        });
        // 파이프를 물려받은 프로세스가 EOF를 늦출 수 있어 먼저 CLI의 종료를 기다린다.
        plat::sweep_group(pid);
        let status = {
            #[cfg(windows)]
            let status = child.wait();
            let runs_state = app.state::<Runs>();
            let mut runs = runs_state.0.lock().unwrap();
            #[cfg(unix)]
            let status = child.wait();
            let cancelled = runs.remove(&run_id).is_none();
            (status, cancelled)
        };
        app.state::<Inputs>().0.lock().unwrap().remove(&run_id);
        if let Some(writer) = writer { let _ = writer.join(); }
        let protocol = out_reader.join().map_err(|_| "cli_reader".to_string()).and_then(|v| v);
        let err = err_reader.join().unwrap_or_default();
        untrack(&app, pid);
        let (status, cancelled) = status;
        let status = status.map_err(|e| e.to_string())?;
        #[cfg(target_os = "macos")]
        if let Some(room) = scratch {
            claude_scratch::finish(room);
        }
        if cancelled {
            return Err("cancelled".into());
        }
        match status.code() {
            Some(0) => protocol.map(|_| 0),
            Some(code) => Err(format!("exit:{code}:{}", err.trim())),
            None => Err("killed".into()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 입력을 열어 둔 실행에 한 줄을 넣고 입력을 닫는다. 로그인 명령에 인증 코드를 넘길 때 쓴다. 넣은 글은 어디에도 남기지 않는다.
#[tauri::command]
fn cli_input(inputs: State<Inputs>, run_id: String, text: String) -> Result<(), String> {
    let mut stdin = inputs.0.lock().unwrap().remove(&run_id).ok_or("no_input")?;
    stdin.write_all(text.trim().as_bytes()).and_then(|_| stdin.write_all(b"\n")).map_err(|e| e.to_string())
}

/// 로그인 주소를 브라우저로 연다. 공식 로그인 호스트만 허용한다.
/// 시험용 빌드에서 자료 폴더를 따로 준 경우에는 창을 띄우지 않는다.
#[tauri::command]
fn open_login_url(url: String) -> Result<(), String> {
    if !login_url_ok(&url) {
        return Err("bad_url".into());
    }
    if cfg!(feature = "e2e") && std::env::var("OFFICE_DATA_DIR").is_ok() {
        return Ok(());
    }
    plat::open(&url)
}

fn login_url_ok(url: &str) -> bool {
    web_url_ok(url)
        && !url.contains('\\')
        && matches!(
            url.strip_prefix("https://").and_then(|rest| rest.split_once('/')),
            Some(("accounts.google.com" | "claude.ai" | "claude.com" | "console.anthropic.com" | "platform.claude.com" | "auth.openai.com" | "chatgpt.com", _))
        )
}

/// 답에 적힌 웹 링크인지. http, https만 받고 빈칸이나 제어 문자가 든 것은 받지 않는다.
fn web_url_ok(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    (lower.starts_with("https://") || lower.starts_with("http://")) && url.len() > 8 && url.len() <= 4096 && !url.chars().any(|c| c.is_whitespace() || c.is_control())
}

/// 답에 적힌 웹 링크를 기본 브라우저로 연다. 시험용 빌드를 시험 자료 폴더로 띄웠으면 열지 않고 opened.txt에 적는다.
#[tauri::command]
fn open_web_url(url: String) -> Result<(), String> {
    if !web_url_ok(&url) {
        return Err("bad_url".into());
    }
    #[cfg(feature = "e2e")]
    if let Ok(d) = std::env::var("OFFICE_DATA_DIR") {
        use std::io::Write;
        let mut f = std::fs::OpenOptions::new().create(true).append(true).open(std::path::Path::new(&d).join("opened.txt")).map_err(|e| e.to_string())?;
        return writeln!(f, "{url}").map_err(|e| e.to_string());
    }
    plat::open(&url)
}

#[derive(serde::Serialize, PartialEq, Debug)]
struct Skill {
    name: String,
    description: String,
}

/// SKILL.md 머리말에서 이름과 설명을 읽는다. 설명이 여러 줄(`>`, `|`)이면 한 줄로 잇는다.
fn read_skill(path: &std::path::Path, fallback: &str) -> Option<Skill> {
    let text = std::fs::read_to_string(path).ok()?;
    let mut lines = text.lines();
    if lines.next()?.trim() != "---" {
        return Some(Skill { name: fallback.into(), description: String::new() });
    }
    let head: Vec<&str> = lines.take_while(|l| l.trim() != "---").collect();
    let unquote = |v: &str| v.trim().trim_matches('"').trim_matches('\'').to_string();
    let mut name = fallback.to_string();
    let mut description = String::new();
    let mut i = 0;
    while i < head.len() {
        let line = head[i];
        if let Some(v) = line.strip_prefix("name:") {
            name = unquote(v);
        } else if let Some(v) = line.strip_prefix("description:") {
            let v = v.trim();
            if v.is_empty() || v.starts_with('>') || v.starts_with('|') {
                let mut parts = vec![];
                while i + 1 < head.len() && (head[i + 1].starts_with(' ') || head[i + 1].starts_with('\t')) {
                    i += 1;
                    parts.push(head[i].trim());
                }
                description = parts.join(" ");
            } else {
                description = unquote(v);
            }
        }
        i += 1;
    }
    Some(Skill { name, description })
}

/// 폴더 아래의 `<스킬>/SKILL.md`를 모두 읽는다. prefix가 있으면 이름 앞에 붙인다(플러그인 스킬).
fn skills_in(dir: &std::path::Path, prefix: &str, out: &mut Vec<Skill>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let fallback = e.file_name().to_string_lossy().to_string();
        if let Some(mut s) = read_skill(&e.path().join("SKILL.md"), &fallback) {
            if !prefix.is_empty() {
                s.name = format!("{prefix}:{}", s.name);
            }
            out.push(s);
        }
    }
}

/// 클로드에 켜 둔 플러그인의 스킬. 설정의 enabledPlugins와 설치 목록의 설치 위치를 본다.
fn claude_plugin_skills(cfg: &std::path::Path, out: &mut Vec<Skill>) {
    let read = |p: std::path::PathBuf| std::fs::read_to_string(p).ok().and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok());
    let Some(settings) = read(cfg.join("settings.json")) else { return };
    let Some(installed) = read(cfg.join("plugins/installed_plugins.json")) else { return };
    let Some(enabled) = settings.get("enabledPlugins").and_then(|v| v.as_object()) else { return };
    for (key, on) in enabled {
        if on.as_bool() != Some(true) {
            continue;
        }
        let plugin = key.split('@').next().unwrap_or(key);
        for inst in installed.pointer(&format!("/plugins/{}", key.replace('~', "~0").replace('/', "~1"))).and_then(|v| v.as_array()).into_iter().flatten() {
            if let Some(path) = inst.get("installPath").and_then(|v| v.as_str()) {
                skills_in(&std::path::Path::new(path).join("skills"), plugin, out);
            }
        }
    }
}

/// AI 하나가 이 방에서 읽는 사용자 스킬. 각 AI의 CLI가 원래 읽는 자리만 본다(docs/기술명세.md 4장 표). 기본 스킬은 넣지 않는다.
#[tauri::command]
fn list_skills(ai: String, folder: String) -> Vec<Skill> {
    let Ok(room) = absolute_folder(&folder) else { return vec![] };
    let home = plat::home();
    let mut out = vec![];
    match ai.as_str() {
        "claude" => {
            let cfg = std::env::var("CLAUDE_CONFIG_DIR").map(std::path::PathBuf::from).unwrap_or_else(|_| home.join(".claude"));
            skills_in(&room.join(".claude/skills"), "", &mut out);
            skills_in(&cfg.join("skills"), "", &mut out);
            claude_plugin_skills(&cfg, &mut out);
        }
        "codex" => {
            let codex = std::env::var("CODEX_HOME").map(std::path::PathBuf::from).unwrap_or_else(|_| home.join(".codex"));
            for d in [room.join(".agents/skills"), room.join(".codex/skills"), codex.join("skills"), home.join(".agents/skills")] {
                skills_in(&d, "", &mut out);
            }
        }
        "gemini" => {
            for d in [room.join(".agents/skills"), room.join(".agent/skills"), home.join(".agents/skills"), home.join(".gemini/antigravity-cli/skills")] {
                skills_in(&d, "", &mut out);
            }
        }
        _ => {}
    }
    // 같은 이름은 먼저 찾은 것(방 폴더)을 남긴다.
    let mut seen = std::collections::HashSet::new();
    out.retain(|s| seen.insert(s.name.clone()));
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

#[tauri::command]
fn cancel(runs: State<Runs>, run_id: String) -> bool {
    match runs.0.lock().unwrap().remove(&run_id) {
        Some(Some(pid)) => {
            plat::kill_group(pid);
            true
        }
        Some(None) => true,
        None => false,
    }
}

#[tauri::command]
fn which(cmd: String, resolve: Option<bool>) -> Option<String> {
    let path = plat::which(&cmd)?;
    let path = if resolve == Some(true) { path.canonicalize().ok()? } else { path };
    Some(path.display().to_string())
}

/// AI가 셸로 닿는 범위를 정하는 데 쓰는 경로: 홈 폴더와 맥의 사용자 캐시 폴더(`/var/folders/…/C`, Xcode와 clang이 쓴다).
/// 범위 자체는 화면 쪽(`app/src/ai/reach.ts`)이 정한다.
/// 방의 폴더에 지침 파일이 하나라도 있으면, 켜진 AI가 읽는 이름으로 없는 것을 채운다. 만든 것을 돌려준다.
#[tauri::command]
fn rules_sync(folder: String, ais: Vec<String>) -> Result<Vec<rules::Made>, String> {
    let dir = absolute_folder(&folder)?;
    Ok(if dir.is_dir() { rules::sync(dir, &ais) } else { vec![] })
}

fn hooks_key(ai: &str) -> Result<&'static str, String> {
    match ai {
        "claude" => Ok("hooks.claude"),
        "codex" => Ok("hooks.codex"),
        _ => Err("bad_ai".into()),
    }
}

#[tauri::command]
fn hooks_get(db: State<store::Db>, ai: String) -> Result<bool, String> {
    Ok(store::setting_get(&db.0.lock().unwrap(), hooks_key(&ai)?)?.as_deref() != Some("false"))
}

#[tauri::command]
fn hooks_set(db: State<store::Db>, ai: String, on: bool) -> Result<(), String> {
    store::setting_set(&db.0.lock().unwrap(), hooks_key(&ai)?, Some(if on { "true" } else { "false" }))
}

fn skip_codex_hooks_pending() -> bool {
    #[cfg(feature = "e2e")]
    if std::env::var_os("OFFICE_DATA_DIR").is_some() && std::env::var_os("OFFICE_E2E_CODEX_HOME").is_none() {
        return true;
    }
    false
}

#[tauri::command]
async fn codex_hooks_pending(app: AppHandle) -> Result<codex_mcp::HooksPending, String> {
    if skip_codex_hooks_pending() {
        return Ok(Default::default());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<store::Db>();
        if !hooks_get(db, "codex".into())? {
            return Ok(Default::default());
        }
        let neutral = data_dir(&app)?;
        let runs = app.state::<Runs>();
        let listing = McpListing::new(&runs);
        Ok(codex_mcp::hooks_pending(&neutral, &listing))
    }).await.map_err(|_| "hooks_pending_wait".to_owned())?
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct McpServer {
    name: String,
    source: &'static str,
    plugin: Option<String>,
    plugin_id: Option<String>,
    transport: Option<&'static str>,
    state: &'static str,
    on: bool,
}

impl McpServer {
    fn new(name: &str, source: &'static str) -> Self {
        Self { name: name.into(), source, plugin: None, plugin_id: None, transport: None, state: "unknown", on: true }
    }
}

fn mcp_key(ai: &str) -> Result<&'static str, String> {
    match ai {
        "claude" => Ok("mcp.disabled.claude"),
        "codex" => Ok("mcp.disabled.codex"),
        _ => Err("bad_ai".into()),
    }
}

fn read_mcp_disabled(conn: &rusqlite::Connection, key: &str) -> Result<Vec<String>, String> {
    let mut names: Vec<String> = match store::setting_get(conn, key)? {
        Some(value) => serde_json::from_str(&value).map_err(|_| "mcp_disabled_parse")?,
        None => Vec::new(),
    };
    names.sort();
    names.dedup();
    Ok(names)
}

fn mcp_disabled(db: &store::Db, ai: &str) -> Result<Vec<String>, String> {
    read_mcp_disabled(&db.0.lock().unwrap(), mcp_key(ai)?)
}

#[tauri::command]
fn mcp_disabled_get(db: State<store::Db>, ai: String) -> Result<Vec<String>, String> {
    mcp_disabled(&db, &ai)
}

fn update_mcp_disabled(db: &store::Db, ai: &str, name: String, on: bool) -> Result<(Vec<String>, bool), String> {
    let key = mcp_key(ai)?;
    if name.is_empty() || name.len() > 200 || name.chars().any(char::is_control) {
        return Err("bad_name".into());
    }
    let conn = db.0.lock().unwrap();
    let mut names = read_mcp_disabled(&conn, key)?;
    match (names.binary_search(&name), on) {
        (Ok(index), true) => { names.remove(index); }
        (Err(index), false) => names.insert(index, name),
        _ => return Ok((names, false)),
    }
    let value = serde_json::to_string(&names).map_err(|_| "mcp_disabled_serialize")?;
    store::setting_set(&conn, key, Some(&value))?;
    Ok((names, true))
}

#[cfg(test)]
#[test]
fn mcp_disabled_updates_preserve_concurrent_changes() {
    let db = store::Db(Mutex::new(store::open(std::path::Path::new(":memory:")).unwrap()));
    assert!(mcp_disabled(&db, "codex").unwrap().is_empty());
    std::thread::scope(|scope| {
        for name in ["zeta", "alpha"] {
            let db = &db;
            scope.spawn(move || update_mcp_disabled(db, "codex", name.into(), false).unwrap());
        }
    });
    assert_eq!(mcp_disabled(&db, "codex").unwrap(), ["alpha", "zeta"]);
    assert!(mcp_disabled(&db, "claude").unwrap().is_empty());
    assert_eq!(update_mcp_disabled(&db, "codex", "alpha".into(), true).unwrap().0, ["zeta"]);
    assert_eq!(update_mcp_disabled(&db, "codex", "a\n".into(), false).unwrap_err(), "bad_name");
    assert_eq!(mcp_disabled(&db, "gemini").unwrap_err(), "bad_ai");
}

#[tauri::command]
fn mcp_set(db: State<store::Db>, cache: State<codex_mcp::Cache>, ai: String, name: String, on: bool) -> Result<Vec<String>, String> {
    let (names, changed) = update_mcp_disabled(&db, &ai, name, on)?;
    if changed && ai == "codex" { cache.clear(); }
    Ok(names)
}

fn skip_mcp_watch(ai: &str) -> bool {
    #[cfg(feature = "e2e")]
    if std::env::var_os("OFFICE_DATA_DIR").is_some() {
        let home = if ai == "claude" { "OFFICE_E2E_CLAUDE_HOME" } else { "OFFICE_E2E_CODEX_HOME" };
        return std::env::var_os(home).is_none();
    }
    let _ = ai;
    false
}

#[tauri::command]
async fn mcp_list(app: AppHandle, ai: String, folder: Option<String>, probe: Option<bool>, fresh: Option<bool>, watch: Option<bool>) -> Result<Vec<McpServer>, String> {
    use claude_mcp::Probe;
    let fresh = fresh == Some(true);
    mcp_key(&ai)?;
    if watch == Some(true) && skip_mcp_watch(&ai) { return Ok(Vec::new()); }
    tauri::async_runtime::spawn_blocking(move || {
        let folder = folder.as_deref().map(absolute_folder).transpose()?;
        let neutral = data_dir(&app)?;
        let db = app.state::<store::Db>();
        let hooks = store::setting_get(&db.0.lock().unwrap(), hooks_key(&ai)?)?.as_deref() != Some("false");
        let runs = app.state::<Runs>();
        let listing = McpListing::new(&runs);
        let mut servers = if ai == "claude" {
            let disabled = mcp_disabled(&db, &ai)?;
            let probe = if !hooks { Probe::No } else if fresh { Probe::Fresh }
                else if probe == Some(true) { Probe::Due } else { Probe::No };
            claude_mcp::list(&app.state::<claude_mcp::Known>(), &neutral, probe, &disabled, &listing)
        } else {
            if fresh { app.state::<codex_mcp::Cache>().clear(); }
            codex_mcp::list(&neutral, folder, &listing)
        }.map_err(|error| error.replace("codex_mcp_", "mcp_list_"))?;
        let disabled = mcp_disabled(&db, &ai)?;
        for server in &mut servers { server.on = !disabled.contains(&server.name); }
        servers.sort_by_key(|s| (match s.source { "user" => 0, "plugin" => 1, _ => 2 }, s.name.clone()));
        servers.dedup_by(|a, b| a.name == b.name && a.source == b.source);
        Ok(servers)
    }).await.map_err(|_| "mcp_list_wait".to_owned())?
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ReachPaths {
    home: Option<String>,
    user_cache: Option<String>,
}

#[tauri::command]
fn reach_paths() -> ReachPaths {
    let home = std::env::var("HOME").ok().filter(|h| !h.is_empty());
    #[cfg(target_os = "macos")]
    let user_cache = std::process::Command::new("/usr/bin/getconf")
        .arg("DARWIN_USER_CACHE_DIR")
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().trim_end_matches('/').to_string())
        .filter(|s| s.starts_with('/'));
    #[cfg(not(target_os = "macos"))]
    let user_cache = None;
    ReachPaths { home, user_cache }
}

#[derive(serde::Serialize)]
struct Context {
    used: i64,
    window: Option<i64>,
}

/// 코덱스가 남기는 대화 기록 파일(`$CODEX_HOME/sessions/YYYY/MM/DD/rollout-<시각>-<대화 id>.jsonl`, 기본 `~/.codex`).
/// 대화를 연 날짜의 폴더에 있으므로 최근 폴더부터 찾는다.
fn codex_rollout(thread_id: &str) -> Option<std::path::PathBuf> {
    if thread_id.is_empty() || thread_id.contains(['/', '\\', '.']) {
        return None;
    }
    let base = std::env::var_os("CODEX_HOME").map(std::path::PathBuf::from).unwrap_or_else(|| plat::home().join(".codex")).join("sessions");
    let sorted = |dir: &std::path::Path| -> Vec<std::path::PathBuf> {
        let mut v: Vec<_> = std::fs::read_dir(dir).map(|r| r.flatten().map(|e| e.path()).collect()).unwrap_or_default();
        v.sort();
        v.reverse();
        v
    };
    let tail = format!("-{thread_id}.jsonl");
    sorted(&base).iter().flat_map(|y| sorted(y)).flat_map(|m| sorted(&m)).find_map(|d| sorted(&d).into_iter().find(|f| f.to_string_lossy().ends_with(&tail)))
}

/// 코드로 도구를 부르는 글(`tools.exec_command({cmd:"…"})`)에서 `cmd`의 문자열들을 꺼낸다.
fn js_cmds(input: &str) -> Vec<String> {
    let mut out = vec![];
    let mut rest = input;
    while let Some(i) = rest.find("cmd") {
        rest = &rest[i + 3..];
        let t = rest.trim_start();
        let Some(t) = t.strip_prefix(':') else { continue };
        let t = t.trim_start();
        let Some(q) = t.chars().next().filter(|c| *c == '"' || *c == '\'' || *c == '`') else { continue };
        let body = &t[1..];
        let mut end = None;
        let mut esc = false;
        for (k, c) in body.char_indices() {
            if esc { esc = false; continue; }
            if c == '\\' { esc = true; continue; }
            if c == q { end = Some(k); break; }
        }
        let Some(end) = end else { break };
        let raw = &body[..end];
        out.push(if q == '"' { serde_json::from_str::<String>(&format!("\"{raw}\"")).unwrap_or_else(|_| raw.to_string()) } else { raw.replace("\\'", "'") });
        rest = &body[end..];
    }
    out
}

#[derive(serde::Serialize)]
struct CodexCall {
    /// 돌린 명령. 코드로 도구를 부르는 방식(`exec`)이면 그 안의 `cmd`들을 줄마다 하나씩.
    command: String,
    /// 결과 글. 길면 끝 2,000자.
    output: String,
}

/// 코덱스가 `since`(ISO 시각) 뒤에 돌린 명령과 결과. `codex exec --json`은 코드로 도구를 부르는 방식(0.172)에서
/// 명령을 알려 주지 않아, 기록 파일의 `custom_tool_call`/`function_call`과 그 결과를 짝지어 읽는다. (docs/CLI_FLAGS.md 18번)
#[tauri::command]
fn codex_calls(thread_id: String, since: String) -> Vec<CodexCall> {
    let Some(text) = codex_rollout(&thread_id).and_then(|f| std::fs::read_to_string(f).ok()) else { return vec![] };
    let mut calls: Vec<(String, String)> = vec![];
    let mut outputs: std::collections::HashMap<String, String> = Default::default();
    for line in text.lines() {
        let Ok(j) = serde_json::from_str::<serde_json::Value>(line) else { continue };
        if j.get("timestamp").and_then(|t| t.as_str()).is_some_and(|t| t < since.as_str()) {
            continue;
        }
        let Some(p) = j.get("payload") else { continue };
        let id = p.get("call_id").and_then(|v| v.as_str()).unwrap_or_default().to_string();
        match p.get("type").and_then(|v| v.as_str()) {
            Some("custom_tool_call") => {
                let input = p.get("input").and_then(|v| v.as_str()).unwrap_or_default();
                let cmds = js_cmds(input);
                calls.push((id, if cmds.is_empty() { input.chars().take(300).collect() } else { cmds.join("\n") }));
            }
            Some("function_call") => {
                let args: serde_json::Value = p.get("arguments").and_then(|v| v.as_str()).and_then(|a| serde_json::from_str(a).ok()).unwrap_or_default();
                let cmd = match args.get("cmd").or_else(|| args.get("command")) {
                    Some(serde_json::Value::String(s)) => s.clone(),
                    Some(serde_json::Value::Array(a)) => a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(" "),
                    _ => continue,
                };
                calls.push((id, cmd));
            }
            Some("custom_tool_call_output") | Some("function_call_output") => {
                let out = match p.get("output") {
                    Some(serde_json::Value::String(s)) => s.clone(),
                    Some(serde_json::Value::Array(a)) => a.iter().filter_map(|x| x.get("text").and_then(|t| t.as_str())).collect::<Vec<_>>().join(""),
                    Some(serde_json::Value::Object(o)) => o.get("output").and_then(|t| t.as_str()).unwrap_or_default().to_string(),
                    _ => String::new(),
                };
                outputs.insert(id, out);
            }
            _ => {}
        }
    }
    calls
        .into_iter()
        .map(|(id, command)| {
            let output = outputs.remove(&id).unwrap_or_default();
            let n = output.chars().count();
            CodexCall { command, output: if n > 2000 { output.chars().skip(n - 2000).collect() } else { output } }
        })
        .collect()
}

/// 코덱스 대화의 크기. `codex exec --json`은 알려 주지 않아, 코덱스가 남기는 기록 파일
/// (`$CODEX_HOME/sessions/YYYY/MM/DD/rollout-<시각>-<대화 id>.jsonl`, 기본 `~/.codex`)의 마지막 `token_count`를 읽는다.
/// 대화를 연 날짜의 폴더에 있으므로 최근 폴더부터 찾는다. 못 찾으면 `None`. (docs/CLI_FLAGS.md 17번)
#[tauri::command]
fn codex_context(thread_id: String) -> Option<Context> {
    let text = std::fs::read_to_string(codex_rollout(&thread_id)?).ok()?;
    text.lines().rev().find_map(|line| {
        if !line.contains("\"token_count\"") {
            return None;
        }
        let j: serde_json::Value = serde_json::from_str(line).ok()?;
        let info = j.pointer("/payload/info")?;
        Some(Context { used: info.pointer("/last_token_usage/input_tokens")?.as_i64()?, window: info.get("model_context_window").and_then(|w| w.as_i64()) })
    })
}

#[tauri::command]
fn env_path() -> String {
    std::env::var("PATH").unwrap_or_default()
}

#[tauri::command]
fn list_files(dir: String) -> Result<Vec<String>, String> {
    let mut v: Vec<String> = std::fs::read_dir(absolute_folder(&dir)?)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_file())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    v.sort();
    Ok(v)
}

/// 붙인 파일을 두는 자리. 방의 폴더 안이라야 어느 AI든 읽을 수 있다.
const ATTACH_DIR: &str = "첨부";

/// `dir/name`이 이미 있으면 이름 뒤에 2, 3…을 붙인다.
fn free_name(dir: &std::path::Path, name: &str) -> String {
    let p = std::path::Path::new(name);
    let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "파일".into());
    let ext = p.extension().map(|s| format!(".{}", s.to_string_lossy())).unwrap_or_default();
    let mut out = format!("{stem}{ext}");
    let mut n = 2;
    // 휴지통으로 옮긴 상대 링크는 끊겨 있어도 이미 그 이름을 쓴다.
    while std::fs::symlink_metadata(dir.join(&out)).is_ok() {
        out = format!("{stem} {n}{ext}");
        n += 1;
    }
    out
}

/// 파일 하나를 방에 붙인다. 방의 폴더 안에 있는 파일은 그대로 쓰고, 밖의 파일은 `첨부` 아래로 복사한다.
/// 방의 폴더에서 본 경로를 돌려준다.
#[tauri::command]
fn attach_copy(folder: String, source: String) -> Result<String, String> {
    let folder = std::fs::canonicalize(absolute_folder(&folder)?).map_err(|e| format!("folder_failed:{e}"))?;
    let src = std::fs::canonicalize(&source).map_err(|_| "not_found".to_string())?;
    if !src.is_file() {
        return Err("not_a_file".into());
    }
    if let Ok(rel) = src.strip_prefix(&folder) {
        return Ok(rel.to_string_lossy().into_owned());
    }
    let dir = folder.join(ATTACH_DIR);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let name = free_name(&dir, &src.file_name().unwrap_or_default().to_string_lossy());
    std::fs::copy(&src, dir.join(&name)).map_err(|e| e.to_string())?;
    Ok(format!("{ATTACH_DIR}/{name}"))
}

/// AI가 파일을 쓸 수 있는 턴이 끝난 뒤, 그 턴에 바뀐 방 폴더의 글 파일을 BOM 없는 UTF-8로 맞춘다(윈도우만, text.rs).
/// 바꾼 파일의 경로(폴더에서 본)를 돌려준다.
#[tauri::command]
fn utf8_fix(folder: String, since_ms: u64) -> Result<Vec<String>, String> {
    let path = absolute_folder(&folder)?;
    Ok(if cfg!(windows) { text::fix_folder(path, since_ms) } else { vec![] })
}

/// 방 폴더의 파일 목록(경로, 크기, 고친 시각). 만들기 전후를 비교해 검토에게 바뀐 파일을 알린다(state.rs).
#[tauri::command]
async fn folder_state(folder: String) -> Vec<(String, u64, u64)> {
    // 큰 폴더는 오래 걸린다. 화면이 멈추지 않게 따로 돈다.
    tauri::async_runtime::spawn_blocking(move || absolute_folder(&folder).map(state::folder_state).unwrap_or_default()).await.unwrap_or_default()
}

/// 방 안의 글 파일 하나의 글자 수(공백 포함, 양 끝 공백 제외). 내용은 돌려주지 않는다.
/// 폴더가 아니라 방 id를 받고, 셀 수 없는 파일(설정, 링크, 방 밖, 1MiB 초과, UTF-8 아님)은 null이다.
#[tauri::command]
async fn text_length(db: State<'_, store::Db>, room_id: String, path: String) -> Result<Option<usize>, String> {
    let folder = store::room_folder(&db.0.lock().unwrap(), &room_id)?;
    tauri::async_runtime::spawn_blocking(move || codex_patch::length(std::path::Path::new(&folder), &path))
        .await.map_err(|e| e.to_string())
}

/// 붙여넣은 내용(경로가 없는 이미지 등)을 `첨부` 아래에 파일로 만든다.
#[tauri::command]
fn attach_save(folder: String, name: String, bytes: Vec<u8>) -> Result<String, String> {
    let dir = absolute_folder(&folder)?.join(ATTACH_DIR);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // 이름에 경로가 섞여 와도 마지막 이름만 쓴다.
    let base = std::path::Path::new(&name).file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "붙여넣기".into());
    let name = free_name(&dir, &base);
    std::fs::write(dir.join(&name), bytes).map_err(|e| e.to_string())?;
    Ok(format!("{ATTACH_DIR}/{name}"))
}

/// 카드에 적힌 파일들. 방의 폴더 안에 실제로 있는 파일만 받는다. 폴더 밖을 가리키면 전부 거절한다.
fn confirm_files(folder: &str, detail: &str) -> Result<Vec<std::path::PathBuf>, String> {
    let root = std::fs::canonicalize(folder).map_err(|e| format!("folder_failed:{e}"))?;
    let mut out = vec![];
    for line in detail.lines().map(str::trim).filter(|l| !l.is_empty()) {
        let p = std::fs::canonicalize(root.join(line)).map_err(|_| format!("not_found:{line}"))?;
        if !p.starts_with(&root) || p == root {
            return Err(format!("outside:{line}"));
        }
        out.push(p);
    }
    if out.is_empty() { Err("empty_confirm".into()) } else { Ok(out) }
}

#[tauri::command]
async fn delete_preview(db: State<'_, store::Db>, id: String) -> Result<deletion::Preview, String> {
    let (folder, detail) = {
        let c = db.0.lock().unwrap();
        let card = store::confirm_get(&c, &id)?;
        if card.kind != "delete" || !matches!(card.status.as_str(), "pending" | "later") {
            return Err("not_pending".into());
        }
        (store::room_folder(&c, &card.room_id)?, card.detail)
    };
    tauri::async_runtime::spawn_blocking(move || deletion::preview(&folder, &detail))
        .await.map_err(|e| e.to_string())?
}

/// 승인된 카드를 실행한다. 승인되지 않은 카드는 `not_approved`로 거절한다.
/// - delete: 적힌 파일을 휴지통으로 옮긴다(되살릴 수 있다).
/// - export: 적힌 파일을 `dest`(사용자가 고른 폴더)로 복사한다.
/// - install, uninstall, publish, pay, run: 여기서 실행하지 않는다. 실행할 명령을 돌려주고, 부른 쪽이 방의 폴더에서 돌린다.
/// - plan: 실행할 것이 없다. 합의안을 돌려주고, 부른 쪽이 설계에게 넘긴다(명령으로 돌리지 않는다).
/// 돌려주는 값은 한 일의 요약이거나 실행할 명령이다. delete와 export는 여기서 끝남(done/failed)까지 적는다.
#[tauri::command]
async fn confirm_run(db: State<'_, store::Db>, id: String, dest: Option<String>, delete_stamp: Option<String>) -> Result<String, String> {
    let (card, folder) = {
        let c = db.0.lock().unwrap();
        let card = store::confirm_begin(&c, &id)?;
        let folder = store::room_folder(&c, &card.room_id)?;
        (card, folder)
    };
    if !matches!(card.kind.as_str(), "delete" | "export") {
        return Ok(card.detail);
    }
    let done = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        if card.kind == "delete" {
            return deletion::execute(&folder, &card.detail, delete_stamp.as_deref(), |path| plat::trash(path, free_name));
        }
        let files = confirm_files(&folder, &card.detail)?;
        let target = std::path::PathBuf::from(dest.clone().ok_or("no_dest")?);
        if !target.is_dir() {
            return Err("no_dest".into());
        }
        for f in &files {
            let name = free_name(&target, &f.file_name().unwrap_or_default().to_string_lossy());
            if f.is_file() {
                std::fs::copy(f, target.join(name)).map_err(|e| e.to_string())?;
            } else {
                return Err(format!("not_a_file:{}", f.display()));
            }
        }
        Ok(files.len().to_string())
    }).await.unwrap_or_else(|e| Err(e.to_string()));
    let c = db.0.lock().unwrap();
    if matches!(&done, Err(e) if e == "delete_changed") {
        c.execute("update confirms set status = 'pending', result = 'delete_changed' where id = ?1 and status = 'running'", [&id]).map_err(|e| e.to_string())?;
        return done;
    }
    let (status, text) = match &done {
        Ok(n) => ("done", n.clone()),
        Err(e) => ("failed", e.clone()),
    };
    c.execute("update confirms set status = ?2, result = ?3 where id = ?1", rusqlite::params![id, status, text]).map_err(|e| e.to_string())?;
    done
}

/// 방의 폴더를 파인더로 연다. 경로를 받지 않고 방 id로 찾는다(아무 경로나 열게 하지 않는다). 연 폴더의 경로를 돌려준다.
/// 시험용 빌드에서 자료 폴더를 따로 준 경우에는 창을 띄우지 않고 경로만 돌려준다.
#[tauri::command]
fn room_open_folder(db: State<store::Db>, id: String) -> Result<String, String> {
    let folder = store::room_folder(&db.0.lock().unwrap(), &id)?;
    std::fs::create_dir_all(&folder).map_err(|e| format!("folder_failed:{e}"))?;
    if !(cfg!(feature = "e2e") && std::env::var("OFFICE_DATA_DIR").is_ok()) {
        plat::open(&folder)?;
    }
    Ok(folder)
}

/// 글을 클립보드에 넣는다. 화면 쪽의 클립보드는 사용자가 직접 누른 때에만 듣기 때문에 뒤쪽에서 한다.
/// 시험용 빌드에서 자료 폴더를 따로 준 경우에는 쓰던 클립보드를 건드리지 않게 다른 보드(ruler)에 넣는다.
#[tauri::command]
fn copy_text(text: String) -> Result<(), String> {
    plat::copy_text(&text, cfg!(feature = "e2e") && std::env::var("OFFICE_DATA_DIR").is_ok())
}

/// 작업 표시줄(맥은 Dock)의 아이콘으로 돌아올 곳을 알린다. 창이 앞에 있으면 아무 일도 없다.
#[tauri::command]
fn request_attention(window: tauri::WebviewWindow) {
    let _ = window.request_user_attention(Some(tauri::UserAttentionType::Informational));
}

/// 창의 제목줄을 화면의 테마에 맞춘다. 고른 것이 없으면(None) 시스템을 따른다.
#[tauri::command]
fn window_theme(window: tauri::WebviewWindow, theme: Option<String>) {
    let theme = match theme.as_deref() {
        Some("dark") => Some(tauri::Theme::Dark),
        Some("light") => Some(tauri::Theme::Light),
        _ => None,
    };
    let _ = window.set_theme(theme);
}

/// 화면 전체의 배율을 바꾼다(글자 크기). 브라우저의 확대와 같아서 글자와 칸이 함께 커진다. 1이 원래 크기다.
#[tauri::command]
fn window_zoom(window: tauri::WebviewWindow, scale: f64) {
    let _ = window.set_zoom(scale.clamp(0.5, 2.0));
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

/// 창을 다시 보이고 앞으로 가져온다. 맥에서 창을 닫으면 숨기만 하므로, Dock 아이콘을 누르면 이것으로 돌아온다.
pub(crate) fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Notice {
    title: String,
    body: String,
    room_id: Option<String>,
}

#[cfg(feature = "e2e")]
#[derive(Default)]
struct Notices(Mutex<Vec<Notice>>);

fn notice_tapped(app: &AppHandle, room: Option<String>) {
    #[cfg(not(feature = "e2e"))]
    show_main(app);
    let _ = app.emit("notice-open", room);
}

#[cfg(any(not(feature = "e2e"), test))]
fn notice_room(extra: &HashMap<String, serde_json::Value>) -> Option<String> {
    extra.get("roomId")?.as_str().map(str::to_owned)
}

#[tauri::command]
fn notify_send(app: AppHandle, window: tauri::WebviewWindow, title: String, body: String, room_id: Option<String>) -> Result<(), String> {
    #[cfg(feature = "e2e")]
    {
        let _ = window;
        app.state::<Notices>().0.lock().unwrap().push(Notice { title, body, room_id });
        Ok(())
    }
    #[cfg(not(feature = "e2e"))]
    {
        use tauri_plugin_notification::NotificationExt;
        request_attention(window);
        let mut notice = app.notification().builder().title(title).body(body);
        if let Some(id) = room_id {
            notice = notice.extra("roomId", id);
        }
        notice.show().map_err(|e| e.to_string())
    }
}

#[cfg(any(all(target_os = "macos", not(feature = "e2e")), test))]
const MAC_NOTIFY_SETTINGS: &str = "x-apple.systempreferences:com.apple.Notifications-Settings.extension";
#[cfg(any(all(windows, not(feature = "e2e")), test))]
const WINDOWS_NOTIFY_SETTINGS: &str = "ms-settings:notifications";

#[tauri::command]
fn notify_settings_open() -> Result<(), String> {
    #[cfg(feature = "e2e")]
    return Ok(());
    #[cfg(all(not(feature = "e2e"), target_os = "macos"))]
    return plat::open(MAC_NOTIFY_SETTINGS);
    #[cfg(all(not(feature = "e2e"), windows))]
    return plat::open(WINDOWS_NOTIFY_SETTINGS);
}

#[tauri::command]
fn e2e_notices(app: AppHandle) -> Result<Vec<Notice>, String> {
    #[cfg(feature = "e2e")]
    return Ok(std::mem::take(&mut *app.state::<Notices>().0.lock().unwrap()));
    #[cfg(not(feature = "e2e"))]
    {
        let _ = app;
        Err("not_available".into())
    }
}

#[tauri::command]
fn e2e_notice_tap(app: AppHandle, room_id: Option<String>) -> Result<(), String> {
    #[cfg(feature = "e2e")]
    {
        notice_tapped(&app, room_id);
        Ok(())
    }
    #[cfg(not(feature = "e2e"))]
    {
        let _ = (app, room_id);
        Err("not_available".into())
    }
}

#[cfg(test)]
mod notification_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn notice_room_reads_only_a_string_room_id() {
        assert_eq!(notice_room(&HashMap::new()), None);
        for value in [json!(42), json!(null)] {
            assert_eq!(notice_room(&HashMap::from([("roomId".into(), value)])), None);
        }
        assert_eq!(notice_room(&HashMap::from([("roomId".into(), json!("room-1"))])).as_deref(), Some("room-1"));
    }

    #[test]
    fn notification_settings_addresses_are_fixed() {
        assert_eq!(MAC_NOTIFY_SETTINGS, "x-apple.systempreferences:com.apple.Notifications-Settings.extension");
        assert_eq!(WINDOWS_NOTIFY_SETTINGS, "ms-settings:notifications");
    }
}

/// 시험용 빌드에서만: 창 닫기(사용자가 닫은 것과 같은 길), 다시 보이기(Dock 아이콘을 누른 것과 같은 일), 크기 바꾸기, 보이는지.
#[tauri::command]
fn e2e_window(app: AppHandle, action: String, width: Option<f64>, height: Option<f64>) -> Result<bool, String> {
    if !cfg!(feature = "e2e") {
        return Err("not_available".into());
    }
    #[cfg(not(feature = "e2e"))]
    let _ = (width, height);
    let w = app.get_webview_window("main").ok_or("no_window")?;
    match action.as_str() {
        "close" => w.close().map_err(|e| e.to_string())?,
        "show" => show_main(&app),
        #[cfg(feature = "e2e")]
        "size" => w
            .set_size(tauri::LogicalSize::new(width.ok_or("no_width")?, height.unwrap_or(900.0)))
            .map_err(|e| e.to_string())?,
        #[cfg(all(feature = "e2e", target_os = "macos"))]
        "occluded" => {
            use objc2::{msg_send, runtime::AnyObject, MainThreadMarker};

            let _main = MainThreadMarker::new().ok_or("not_main_thread")?;
            let native = w.ns_window().map_err(|e| e.to_string())?;
            // This synchronous command runs on the main thread and w owns the window.
            let window = unsafe { &*native.cast::<AnyObject>() };
            let state: usize = unsafe { msg_send![window, occlusionState] };
            const NS_WINDOW_OCCLUSION_STATE_VISIBLE: usize = 1 << 1;
            return Ok(state & NS_WINDOW_OCCLUSION_STATE_VISIBLE == 0);
        }
        _ => {}
    }
    w.is_visible().map_err(|e| e.to_string())
}

/// 상태, 사용량, MCP 목록 확인은 AI 작업에서 제외한다.
pub(crate) fn working(app: &AppHandle) -> bool {
    browser::working(app)
        || app.state::<Runs>().0.lock().unwrap().keys().any(|k| !k.starts_with("status-") && !k.starts_with("usage-") && !k.starts_with("mcp-list-"))
}

/// 앱 종료와 업데이트 때 돌던 CLI, 방의 터미널, 전용 브라우저를 끝낸다.
pub(crate) fn stop_children(app: &AppHandle) {
    browser::stop(app);
    for (_, pid) in app.state::<Runs>().0.lock().unwrap().drain() {
        if let Some(pid) = pid { plat::kill_group(pid); }
    }
    if let Some(terms) = app.try_state::<term::Terms>() {
        term::close_where(&terms, |_| false);
    }
}

#[derive(Default)]
struct UiLanguage(AtomicBool);

impl UiLanguage {
    fn set(&self, lang: &str) -> Result<(), &'static str> {
        let english = match lang {
            "ko" => false,
            "en" => true,
            _ => return Err("bad_lang"),
        };
        self.0.store(english, Ordering::Relaxed);
        Ok(())
    }
}

#[tauri::command]
fn set_lang(lang: String, ui_language: State<'_, UiLanguage>) -> Result<(), &'static str> {
    ui_language.set(&lang)
}

fn quit_words(english: bool) -> (&'static str, &'static str, &'static str, &'static str) {
    if english {
        ("AI is working", "Quitting will stop running tasks.", "Quit", "Cancel")
    } else {
        ("AI가 작업 중입니다.", "종료하면 작업이 멈춥니다.", "종료", "취소")
    }
}

#[cfg(test)]
mod ui_language_tests {
    use super::{quit_words, UiLanguage};
    use std::sync::atomic::Ordering;

    #[test]
    fn validates_language_and_preserves_the_current_value_on_error() {
        let language = UiLanguage::default();
        assert!(!language.0.load(Ordering::Relaxed));
        assert_eq!(language.set("en"), Ok(()));
        assert_eq!(language.set("fr"), Err("bad_lang"));
        assert!(language.0.load(Ordering::Relaxed));
        assert_eq!(language.set("ko"), Ok(()));
        assert!(!language.0.load(Ordering::Relaxed));
    }

    #[test]
    fn quit_dialog_uses_the_selected_language() {
        assert_eq!(quit_words(false), ("AI가 작업 중입니다.", "종료하면 작업이 멈춥니다.", "종료", "취소"));
        assert_eq!(quit_words(true), ("AI is working", "Quitting will stop running tasks.", "Quit", "Cancel"));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    plat::fix_path();
    plat::add_bundled_path();
    scrub_env();
    let builder = tauri::Builder::default()
        .manage(UiLanguage::default())
        .manage(Runs::default())
        .manage(codex_mcp::Cache::default())
        .manage(claude_mcp::Known::default())
        .manage(Inputs::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build());
    #[cfg(not(feature = "e2e"))]
    let builder = builder.plugin(tauri_plugin_notification::init());
    #[cfg(feature = "e2e")]
    let builder = builder.manage(Notices::default()).plugin(tauri_plugin_playwright::init()).plugin(tauri_plugin_mcp_bridge::init());
    // 시험 중에는 사용자가 쓰던 창의 포커스를 뺏지 않는다.
    #[cfg(all(feature = "e2e", target_os = "macos"))]
    let builder = builder.activate_ignoring_other_apps(e2e_window_file().is_none());
    builder
        // 맥: 창을 닫아도 앱은 남아 하던 일을 계속한다. 끄는 것은 Cmd+Q다. 윈도우는 닫으면 끈다(작업 중이면 묻는다).
        .on_window_event(|window, event| {
            // 시험 창은 사용자가 옮겨 둔 자리를 기억한다. 다음 시험도 그 자리에 뜬다.
            #[cfg(feature = "e2e")]
            // 화면마다 배율이 달라도 같은 자리에 오도록 논리 좌표로 적는다.
            if let (tauri::WindowEvent::Moved(at), Some(f), Ok(k)) = (event, e2e_window_file(), window.scale_factor()) {
                let at = at.to_logical::<f64>(k);
                let _ = std::fs::write(f, format!("{} {}", at.x, at.y));
            }
            #[cfg(target_os = "macos")]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (window, event);
        })
        .setup(|app| {
            #[cfg(not(feature = "e2e"))]
            {
                use tauri_plugin_notification::NotificationExt;
                let handle = app.handle().clone();
                app.notification().on_action(move |action| {
                    if action.action_id() == "tap" {
                        notice_tapped(&handle, action.notification().and_then(|n| notice_room(n.extra())));
                    }
                })?;
            }
            let n = sweep_orphans(app.handle());
            println!("orphans_swept={n}");
            let conn = store::open(&data_dir(app.handle())?.join("office.db"))?;
            app.manage(store::Db(Mutex::new(conn)));
            app.manage(browser::BrowserManager::start(app.handle()).map_err(std::io::Error::other)?);
            app.manage(term::Terms::default());
            app.manage(update::Pending::default());
            // 시험 창은 숨긴 채 만들어(tauri.e2e.conf.json) 기억한 자리로 옮긴 뒤 보인다.
            #[cfg(feature = "e2e")]
            if let Some(w) = app.get_webview_window("main") {
                #[cfg(all(feature = "e2e", target_os = "macos"))]
                keep_e2e_webview_rendering(&w);
                let at = e2e_window_file().and_then(|f| std::fs::read_to_string(f).ok());
                if let Some((x, y)) = at.as_deref().and_then(|s| s.trim().split_once(' ')).and_then(|(x, y)| Some((x.parse::<f64>().ok()?, y.parse::<f64>().ok()?))) {
                    let _ = w.set_position(tauri::LogicalPosition::new(x, y));
                }
                let _ = w.show();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            set_lang,
            run_cli,
            cli_input,
            open_login_url,
            open_web_url,
            browser::browser_status,
            browser::browser_set,
            browser::browser_open,
            browser::browser_do,
            browser::browser_look,
            browser::browser_close_room,
            browser::browser_clear,
            browser::browser_download_open,
            web::fetch_page,
            list_skills,
            cancel,
            which,
            cli_update::latest_cli_version,
            reach_paths,
            hooks_get,
            hooks_set,
            codex_hooks_pending,
            mcp_list,
            mcp_disabled_get,
            mcp_set,
            rules_sync,
            codex_context,
            codex_calls,
            env_path,
            list_files,
            attach_copy,
            attach_save,
            utf8_fix,
            folder_state,
            text_length,
            quit,
            e2e_window,
            base_folder,
            base_folder_default,
            base_folder_set,
            store::room_list,
            store::sample_room_seed,
            tour_auto,
            store::room_create,
            store::room_set_topic,
            store::room_to_team,
            store::room_delete,
            room_open_folder,
            copy_text,
            request_attention,
            notify_send,
            notify_settings_open,
            e2e_notices,
            e2e_notice_tap,
            window_theme,
            window_zoom,
            store::room_role_set,
            store::room_team_set,
            store::session_get,
            store::session_set,
            store::session_rules,
            store::allow_list,
            store::allow_add,
            store::allow_list_all,
            store::allow_remove,
            store::allow_clear,
            store::session_usage_set,
            store::session_usage_list,
            store::handover_get,
            store::handover_set,
            store::message_list,
            store::message_add,
            store::message_find,
            store::confirm_add,
            store::confirm_list,
            store::confirm_decide,
            delete_preview,
            store::confirm_dismiss,
            store::confirm_finish,
            confirm_run,
            term::term_open,
            term::term_list,
            term::term_buffer,
            term::term_write,
            term::term_resize,
            term::term_close,
            term::term_close_room,
            update::update_check,
            update::update_blockers,
            update::update_install
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // 맥: 창을 닫아 둔 채로 Dock 아이콘을 누르면 창을 다시 보인다.
            #[cfg(target_os = "macos")]
            if let RunEvent::Reopen { .. } = event {
                show_main(app);
            }
            // 사용자가 끄려는데(Cmd+Q, 윈도우의 창 닫기) AI가 돌고 있으면 묻는다. app.exit()로 끄는 것(code가 있다)은 묻지 않는다.
            if let RunEvent::ExitRequested { code: None, api, .. } = &event {
                if working(app) {
                    api.prevent_exit();
                    show_main(app);
                    let h = app.clone();
                    let (title, message, quit, cancel) =
                        quit_words(app.state::<UiLanguage>().0.load(Ordering::Relaxed));
                    app.dialog()
                        .message(message)
                        .title(title)
                        .buttons(MessageDialogButtons::OkCancelCustom(quit.into(), cancel.into()))
                        .show(move |ok| {
                            if ok {
                                h.exit(0);
                            }
                        });
                }
            }
            // 앱이 끝날 때 돌던 CLI를 남기지 않는다.
            if let RunEvent::Exit = event {
                stop_children(app);
            }
        });
}

#[cfg(test)]
mod codex_trace_tests {
    #[test]
    fn folder_commands_reject_empty_and_relative_paths() {
        use super::*;
        for path in ["", ".", "relative/folder"] {
            let folder = path.to_string();
            // run_cli와 term_open도 작업을 시작하기 전에 이 검사를 거친다.
            assert_eq!(absolute_folder(path), Err("no_folder".into()));
            assert_eq!(rules_sync(folder.clone(), vec![]).err().as_deref(), Some("no_folder"));
            assert_eq!(list_files(folder.clone()), Err("no_folder".into()));
            assert_eq!(attach_copy(folder.clone(), "missing".into()), Err("no_folder".into()));
            assert_eq!(attach_save(folder.clone(), "sample".into(), vec![]), Err("no_folder".into()));
            assert_eq!(utf8_fix(folder.clone(), 0), Err("no_folder".into()));
            assert!(list_skills("claude".into(), folder.clone()).is_empty());
            assert!(tauri::async_runtime::block_on(folder_state(folder)).is_empty());
        }
    }

    #[test]
    fn tour_auto_respects_test_data_only_in_e2e_builds() {
        use std::process::Command;
        const EXPECT: &str = "OFFICE_TEST_EXPECT_TOUR_AUTO";
        if let Ok(expected) = std::env::var(EXPECT) {
            assert_eq!(super::tour_auto().to_string(), expected);
            return;
        }
        let exe = std::env::current_exe().unwrap();
        for (data_dir, auto, expected) in [
            (None, "0", true),
            (Some("test-data"), "0", !cfg!(feature = "e2e")),
            (Some("test-data"), "1", true),
        ] {
            let mut child = Command::new(&exe);
            child.args(["--exact", "codex_trace_tests::tour_auto_respects_test_data_only_in_e2e_builds"])
                .env(EXPECT, expected.to_string())
                .env("OFFICE_E2E_TOUR_AUTO", auto);
            if let Some(dir) = data_dir {
                child.env("OFFICE_DATA_DIR", dir);
            } else {
                child.env_remove("OFFICE_DATA_DIR");
            }
            let output = child.output().unwrap();
            assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stdout));
        }
    }

    #[test]
    fn codex_hooks_pending_respects_test_home_only_in_e2e_builds() {
        use std::process::Command;
        const EXPECT: &str = "OFFICE_TEST_EXPECT_SKIP_CODEX_HOOKS";
        if let Ok(expected) = std::env::var(EXPECT) {
            assert_eq!(super::skip_codex_hooks_pending().to_string(), expected);
            return;
        }
        let exe = std::env::current_exe().unwrap();
        for (data_dir, codex_home) in [(false, false), (true, false), (true, true)] {
            let expected = cfg!(feature = "e2e") && data_dir && !codex_home;
            let mut child = Command::new(&exe);
            child.args(["--exact", "codex_trace_tests::codex_hooks_pending_respects_test_home_only_in_e2e_builds"])
                .env(EXPECT, expected.to_string());
            for (name, present) in [("OFFICE_DATA_DIR", data_dir), ("OFFICE_E2E_CODEX_HOME", codex_home)] {
                if present { child.env(name, "fixture"); } else { child.env_remove(name); }
            }
            let output = child.output().unwrap();
            assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stdout));
        }
    }

    #[test]
    fn mcp_watch_respects_test_home_only_in_e2e_builds() {
        use std::process::Command;
        const EXPECT: &str = "OFFICE_TEST_EXPECT_SKIP_MCP_WATCH";
        if let Ok(expected) = std::env::var(EXPECT) {
            let [claude, codex] = ["claude", "codex"].map(super::skip_mcp_watch);
            assert_eq!(format!("{}{}", u8::from(claude), u8::from(codex)), expected);
            return;
        }
        let exe = std::env::current_exe().unwrap();
        for (data_dir, claude_home, codex_home) in [(false, false, false), (true, false, false), (true, true, false), (true, false, true), (true, true, true)] {
            let e2e = cfg!(feature = "e2e") && data_dir;
            let expected = format!("{}{}", u8::from(e2e && !claude_home), u8::from(e2e && !codex_home));
            let mut child = Command::new(&exe);
            child.args(["--exact", "codex_trace_tests::mcp_watch_respects_test_home_only_in_e2e_builds"])
                .env(EXPECT, expected);
            for (name, present) in [("OFFICE_DATA_DIR", data_dir), ("OFFICE_E2E_CLAUDE_HOME", claude_home), ("OFFICE_E2E_CODEX_HOME", codex_home)] {
                if present { child.env(name, "fixture"); } else { child.env_remove(name); }
            }
            let output = child.output().unwrap();
            assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stdout));
        }
    }

    #[test]
    fn login_url_ok_requires_an_official_https_host() {
        assert!(super::login_url_ok("https://claude.com/cai/oauth/authorize?code=true&state=fake"));
        for host in ["accounts.google.com", "claude.ai", "console.anthropic.com", "platform.claude.com", "auth.openai.com", "chatgpt.com"] {
            assert!(super::login_url_ok(&format!("https://{host}/oauth/authorize?state=fake")));
        }
        for bad in [
            "https://claude.com.evil.com/cai/oauth/authorize?code=true&state=fake",
            "https://claude.ai.evil.com/oauth", "https://evil.com/claude.ai/oauth",
            "https://claude.ai@evil.com/oauth", "https://claude.ai:444/oauth",
            "http://claude.ai/oauth", "javascript:alert(1)", "file:///tmp/login",
            "https://claude.ai/\n", "https://claude.ai\\@evil.com/oauth",
        ] {
            assert!(!super::login_url_ok(bad), "{bad}");
        }
    }

    #[test]
    fn web_url_ok_takes_only_web_links() {
        assert!(super::web_url_ok("https://example.com/a?b=1&c=2"));
        assert!(super::web_url_ok("HTTP://example.com"));
        for bad in ["file:///etc/passwd", "javascript:alert(1)", "https://", "https://a b", "https://a\nb", "mailto:a@b.c", "/Users/x", "https:/x"] {
            assert!(!super::web_url_ok(bad), "{bad}");
        }
    }

    #[test]
    fn js_cmds_reads_commands_from_code_mode_calls() {
        let input = "const r = await tools.exec_command({cmd:\"echo x > ~/Documents/a \\\"q\\\"\", max_output_tokens:1000});\nawait tools.exec_command({ cmd: 'ls -la' });";
        assert_eq!(super::js_cmds(input), vec!["echo x > ~/Documents/a \"q\"".to_string(), "ls -la".to_string()]);
        assert!(super::js_cmds("text('no commands')").is_empty());
    }
}
