//! CDP for the browser profile owned by Agent Office.
use crate::{data_dir, plat, store};
use base64::Engine;
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, mpsc};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Url};

#[cfg(any(windows, test))]
use {
    std::net::TcpStream,
    tungstenite::{Message, WebSocket},
};

type Result<T> = std::result::Result<T, String>;
const TICK: Duration = Duration::from_millis(50);
const STEP: Duration = Duration::from_secs(15);
const IDLE: Duration = Duration::from_secs(30 * 60);
const EMPTY: Duration = Duration::from_secs(60);

fn io_error(error: std::io::Error) -> String {
    error.to_string()
}

fn network_url(address: &str) -> Result<(Url, String, bool)> {
    let invalid = || String::from("bad_url");
    if address.len() > 4096
        || address
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '\\')
    {
        return Err(invalid());
    }
    let (scheme, rest) = address.split_once("://").ok_or_else(invalid)?;
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return Err(invalid());
    }
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if authority.is_empty() || authority.contains(['@', '%']) {
        return Err(invalid());
    }
    let url = Url::parse(address).map_err(|_| invalid())?;
    let host = url
        .host_str()
        .ok_or_else(invalid)?
        .trim_end_matches('.')
        .to_owned();
    if host.is_empty() {
        return Err(invalid());
    }
    let local = if let Ok(ip) = host.parse::<std::net::Ipv4Addr>() {
        // The URL parser accepts abbreviated, octal and integer IP addresses.
        if authority.split(':').next() != Some(host.as_str()) {
            return Err(invalid());
        }
        ip.is_loopback()
    } else {
        host == "localhost" || host.ends_with(".localhost") || host == "[::1]"
    };
    Ok((url, host, local))
}

fn room_html(folder: &Path, address: &str) -> Result<Url> {
    let path = Path::new(address);
    if path.is_absolute()
        || path
            .components()
            .any(|c| matches!(c, Component::Prefix(_) | Component::RootDir))
    {
        return Err(format!("outside:{address}"));
    }
    if address.len() > 4096
        || address.chars().any(|c| c.is_control() || c == ':')
        || !path
            .extension()
            .and_then(|x| x.to_str())
            .is_some_and(|x| x.eq_ignore_ascii_case("html"))
    {
        return Err("bad_url".into());
    }
    let root = folder.canonicalize().map_err(io_error)?;
    let file = root.join(path).canonicalize().map_err(io_error)?;
    if !file.starts_with(&root) {
        return Err(format!("outside:{address}"));
    }
    if !file.is_file()
        || !file
            .extension()
            .and_then(|x| x.to_str())
            .is_some_and(|x| x.eq_ignore_ascii_case("html"))
    {
        return Err("bad_url".into());
    }
    Url::from_file_path(&file).map_err(|_| "bad_url".into())
}

#[cfg(any(windows, test))]
fn active_port(contents: &str) -> Option<(u16, &str)> {
    let mut lines = contents.lines();
    let port = lines.next()?.parse().ok()?;
    let path = lines.next()?;
    let id = path.strip_prefix("/devtools/browser/")?;
    (port != 0
        && !id.is_empty()
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        && lines.all(str::is_empty))
    .then_some((port, path))
}

enum Transport {
    #[cfg(target_os = "macos")]
    Pipe(Pipe),
    #[cfg(any(windows, test))]
    Socket(Box<WebSocket<TcpStream>>),
}

impl Transport {
    fn send(&mut self, text: String) -> Result<()> {
        match self {
            #[cfg(target_os = "macos")]
            Self::Pipe(pipe) => pipe.send(text),
            #[cfg(any(windows, test))]
            Self::Socket(ws) => ws
                .send(Message::Text(text.into()))
                .map_err(|_| "disconnected".into()),
        }
    }

    fn recv(&mut self) -> Result<Option<Value>> {
        let text = match self {
            #[cfg(target_os = "macos")]
            Self::Pipe(pipe) => pipe.recv()?,
            #[cfg(any(windows, test))]
            Self::Socket(ws) => match ws.read() {
                Ok(Message::Text(text)) => Some(text.to_string().into_bytes()),
                Ok(Message::Close(_)) => return Err("disconnected".into()),
                Ok(_) => {
                    ws.flush().map_err(|_| "disconnected")?;
                    None
                }
                Err(tungstenite::Error::Io(e))
                    if matches!(
                        e.kind(),
                        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                    ) =>
                {
                    None
                }
                Err(_) => return Err("disconnected".into()),
            },
        };
        text.map(|text| serde_json::from_slice(&text).map_err(|_| "disconnected".into()))
            .transpose()
    }
}

#[cfg(any(windows, test))]
fn websocket(port: u16, path: &str) -> Result<Transport> {
    use std::net::{Ipv4Addr, SocketAddr};
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let stream = TcpStream::connect_timeout(&addr, Duration::from_millis(200)).map_err(io_error)?;
    stream
        .set_read_timeout(Some(Duration::from_millis(200)))
        .map_err(io_error)?;
    stream
        .set_write_timeout(Some(Duration::from_millis(200)))
        .map_err(io_error)?;
    let (socket, _) =
        tungstenite::client(format!("ws://{addr}{path}"), stream).map_err(|e| e.to_string())?;
    socket
        .get_ref()
        .set_read_timeout(Some(TICK))
        .map_err(io_error)?;
    Ok(Transport::Socket(Box::new(socket)))
}

#[cfg(target_os = "macos")]
struct Pipe {
    input: std::io::PipeWriter,
    output: std::io::PipeReader,
    pending: Vec<u8>,
    scanned: usize,
}

#[cfg(target_os = "macos")]
impl Pipe {
    fn spawn(command: &mut Command) -> Result<(Child, Transport)> {
        use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
        use std::os::unix::process::CommandExt;

        let dup = |fd| {
            // Keep the source descriptors away from Chrome's destinations even if fd 3 or 4 was free.
            let duplicate = unsafe { libc::fcntl(fd, libc::F_DUPFD_CLOEXEC, 5) };
            if duplicate < 0 {
                return Err(io_error(std::io::Error::last_os_error()));
            }
            Ok(unsafe { OwnedFd::from_raw_fd(duplicate) })
        };
        let (browser_input, input) = std::io::pipe().map_err(io_error)?;
        let (output, browser_output) = std::io::pipe().map_err(io_error)?;
        let browser_input = dup(browser_input.as_raw_fd())?;
        let browser_output = dup(browser_output.as_raw_fd())?;
        for fd in [input.as_raw_fd(), output.as_raw_fd()] {
            if unsafe { libc::fcntl(fd, libc::F_SETFL, libc::O_NONBLOCK) } < 0 {
                return Err(io_error(std::io::Error::last_os_error()));
            }
        }
        unsafe {
            command.pre_exec(move || {
                if libc::dup2(browser_input.as_raw_fd(), 3) < 0
                    || libc::dup2(browser_output.as_raw_fd(), 4) < 0
                {
                    return Err(std::io::Error::last_os_error());
                }
                Ok(())
            });
        }
        let child = command
            .arg("--remote-debugging-pipe")
            .arg("about:blank")
            .spawn()
            .map_err(io_error)?;
        Ok((
            child,
            Transport::Pipe(Self {
                input,
                output,
                pending: Vec::new(),
                scanned: 0,
            }),
        ))
    }

    fn poll(fd: i32, events: i16, timeout: Duration) -> Result<bool> {
        let mut fd = libc::pollfd {
            fd,
            events,
            revents: 0,
        };
        let ready = unsafe { libc::poll(&mut fd, 1, timeout.as_millis() as i32) };
        if ready < 0 && std::io::Error::last_os_error().kind() != std::io::ErrorKind::Interrupted {
            return Err("disconnected".into());
        }
        Ok(ready > 0)
    }

    fn send(&mut self, text: String) -> Result<()> {
        use std::io::Write;
        use std::os::fd::AsRawFd;
        let mut bytes = text.into_bytes();
        bytes.push(0);
        let mut remaining = bytes.as_slice();
        let deadline = Instant::now() + Duration::from_millis(200);
        while !remaining.is_empty() {
            match self.input.write(remaining) {
                Ok(n) if n > 0 => remaining = &remaining[n..],
                Err(e)
                    if e.kind() == std::io::ErrorKind::WouldBlock && Instant::now() < deadline =>
                {
                    Self::poll(self.input.as_raw_fd(), libc::POLLOUT, TICK)?;
                }
                Err(e)
                    if e.kind() == std::io::ErrorKind::Interrupted && Instant::now() < deadline => {
                }
                _ => return Err("disconnected".into()),
            }
        }
        Ok(())
    }

    fn recv(&mut self) -> Result<Option<Vec<u8>>> {
        use std::io::Read;
        use std::os::fd::AsRawFd;
        let deadline = Instant::now() + TICK;
        loop {
            if let Some(offset) = self.pending[self.scanned..].iter().position(|b| *b == 0) {
                let end = self.scanned + offset;
                let rest = self.pending.split_off(end + 1);
                let mut frame = std::mem::replace(&mut self.pending, rest);
                frame.pop();
                self.scanned = 0;
                return Ok(Some(frame));
            }
            self.scanned = self.pending.len();
            if self.scanned > 32 * 1024 * 1024 {
                return Err("disconnected".into());
            }
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() || !Self::poll(self.output.as_raw_fd(), libc::POLLIN, remaining)?
            {
                return Ok(None);
            }
            let mut buffer = [0; 16384];
            match self.output.read(&mut buffer) {
                Ok(0) => return Err("disconnected".into()),
                Ok(n) => self.pending.extend_from_slice(&buffer[..n]),
                Err(e)
                    if matches!(
                        e.kind(),
                        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::Interrupted
                    ) => {}
                Err(_) => return Err("disconnected".into()),
            }
        }
    }
}

#[derive(Default)]
struct Tab {
    target: String,
    session: String,
    frame: String,
    loading: bool,
    changed: Option<Instant>,
    file: Option<Url>,
    file_root: Option<PathBuf>,
    once_host: Option<String>,
    blocked: Option<String>,
    navigation_request: Option<String>,
    navigation_error: Option<String>,
    shot: Option<String>,
    console: VecDeque<String>,
}

fn local_file_resource(tab: &Tab, address: &str) -> bool {
    tab.file_root.as_ref().is_some_and(|root| {
        Url::parse(address)
            .ok()
            .and_then(|url| url.to_file_path().ok())
            .and_then(|path| path.canonicalize().ok())
            .is_some_and(|path| path.starts_with(root))
    })
}

impl Tab {
    fn log(&mut self, text: String) {
        if self.console.len() == 15 {
            self.console.pop_front();
        }
        self.console
            .push_back(text.replace(['\n', '\r'], " ").chars().take(300).collect());
    }
}

struct Popup {
    target: String,
    guard: u64,
    close_at: Instant,
}

struct Browser {
    id: &'static str,
    transport: Transport,
    child: Option<Child>,
    tabs: HashMap<String, Tab>,
    // Only the settings window counts as a user tab. Chromium's launch tab is closed on first use.
    user_targets: Vec<String>,
    launch_targets: Vec<String>,
    sequence: u64,
    popups: HashMap<String, Popup>,
    last_command: Instant,
    empty_since: Instant,
    stopping: Arc<AtomicBool>,
    app: Option<AppHandle>,
}

impl Browser {
    fn new(
        id: &'static str,
        transport: Transport,
        child: Option<Child>,
        app: Option<AppHandle>,
        stopping: Arc<AtomicBool>,
    ) -> Self {
        Self {
            id,
            transport,
            child,
            tabs: HashMap::new(),
            user_targets: Vec::new(),
            launch_targets: Vec::new(),
            sequence: 0,
            popups: HashMap::new(),
            last_command: Instant::now(),
            empty_since: Instant::now(),
            stopping,
            app,
        }
    }

    fn send(&mut self, session: Option<&str>, method: &str, params: Value) -> Result<u64> {
        self.sequence += 1;
        let id = self.sequence;
        let mut message = json!({ "id": id, "method": method, "params": params });
        if let Some(session) = session {
            message["sessionId"] = json!(session);
        }
        self.transport.send(message.to_string())?;
        Ok(id)
    }

    fn check_time(&self, deadline: Instant) -> Result<()> {
        if self.stopping.load(Ordering::Acquire) || Instant::now() >= deadline {
            return Err("timeout".into());
        }
        Ok(())
    }

    fn call(
        &mut self,
        deadline: Instant,
        session: Option<&str>,
        method: &str,
        params: Value,
    ) -> Result<Value> {
        self.check_time(deadline)?;
        let id = self.send(session, method, params)?;
        loop {
            self.check_time(deadline)?;
            self.close_popups()?;
            if let Some(message) = self.transport.recv()? {
                if message["id"].as_u64() == Some(id) {
                    return if message.get("error").is_some() {
                        Err(format!(
                            "{method}: {}",
                            message["error"]["message"].as_str().unwrap_or("CDP error")
                        ))
                    } else {
                        Ok(message["result"].clone())
                    };
                }
                self.event(message)?;
            }
        }
    }

    fn room_call(
        &mut self,
        deadline: Instant,
        room: &str,
        method: &str,
        params: Value,
    ) -> Result<Value> {
        let session = self.tabs.get(room).ok_or("no_tab")?.session.clone();
        self.call(deadline, Some(&session), method, params)
    }

    fn click(&mut self, deadline: Instant, room: &str, x: f64, y: f64) -> Result<()> {
        for (kind, buttons) in [("mousePressed", 1), ("mouseReleased", 0)] {
            self.room_call(
                deadline,
                room,
                "Input.dispatchMouseEvent",
                json!({
                    "type":kind,"x":x,"y":y,"button":"left","buttons":buttons,"clickCount":1
                }),
            )?;
        }
        Ok(())
    }

    fn press(&mut self, deadline: Instant, room: &str, key: &str) -> Result<()> {
        for kind in ["keyDown", "keyUp"] {
            self.room_call(
                deadline,
                room,
                "Input.dispatchKeyEvent",
                key_event(key, kind)?,
            )?;
        }
        Ok(())
    }

    fn close_popups(&mut self) -> Result<()> {
        let expired: Vec<_> = self
            .popups
            .iter()
            .filter(|(_, popup)| Instant::now() >= popup.close_at)
            .map(|(session, _)| session.clone())
            .collect();
        for session in expired {
            self.close_popup(&session)?;
        }
        Ok(())
    }

    fn close_popup(&mut self, session: &str) -> Result<()> {
        if let Some(popup) = self.popups.remove(session) {
            self.send(None, "Target.closeTarget", json!({"targetId":popup.target}))?;
        }
        Ok(())
    }

    fn pump(&mut self) -> Result<()> {
        self.close_popups()?;
        if let Some(message) = self.transport.recv()? {
            self.event(message)?;
        }
        Ok(())
    }

    fn host_allowed(app: Option<&AppHandle>, room: &str, host: &str) -> bool {
        let Some(app) = app else { return false };
        let db = app.state::<store::Db>();
        db.0.lock()
            .unwrap()
            .query_row(
                "select exists(select 1 from room_allows where room_id=?1 and program=?2)",
                [room, &format!("site:{host}")],
                |row| row.get(0),
            )
            .unwrap_or(false)
    }

    fn address_allowed(app: Option<&AppHandle>, tab: &Tab, room: &str, address: &str) -> bool {
        if let Ok((_, host, local)) = network_url(address) {
            return local
                || tab.once_host.as_deref() == Some(&host)
                || Self::host_allowed(app, room, &host);
        }
        tab.file.as_ref().is_some_and(|file| {
            local_file_resource(tab, address)
                && Url::parse(address).is_ok_and(|mut address| {
                    address.set_fragment(None);
                    address == *file
                })
        })
    }

    fn event(&mut self, message: Value) -> Result<()> {
        let method = message["method"].as_str().unwrap_or_default();
        let p = &message["params"];
        if let Some(id) = message["id"].as_u64()
            && let Some((session, _)) = self.popups.iter().find(|(_, popup)| popup.guard == id)
        {
            let session = session.clone();
            if message.get("error").is_some() {
                self.close_popup(&session)?;
            } else {
                // Resuming under Fetch avoids leaving the opener's shared renderer suspended.
                self.send(Some(&session), "Runtime.runIfWaitingForDebugger", json!({}))?;
            }
            return Ok(());
        }
        let session = message["sessionId"].as_str().unwrap_or_default();
        if self.popups.contains_key(session) && method == "Fetch.requestPaused" {
            self.send(
                Some(session),
                "Fetch.failRequest",
                json!({"requestId":p["requestId"],"errorReason":"BlockedByClient"}),
            )?;
            self.close_popup(session)?;
            return Ok(());
        }
        match method {
            "Target.attachedToTarget" => {
                if !p["waitingForDebugger"].as_bool().unwrap_or(false) {
                    return Ok(());
                }
                let info = &p["targetInfo"];
                if let Some(tab) = self
                    .tabs
                    .values_mut()
                    .find(|tab| info["openerId"].as_str() == Some(tab.target.as_str()))
                {
                    let address = info["url"]
                        .as_str()
                        .filter(|u| !u.is_empty())
                        .unwrap_or("새 창");
                    tab.log(format!("팝업 차단: {address}"));
                    if let (Some(session), Some(target)) =
                        (p["sessionId"].as_str(), info["targetId"].as_str())
                    {
                        let guard = self.send(
                            Some(session),
                            "Fetch.enable",
                            json!({"patterns":[{"urlPattern":"*"}]}),
                        )?;
                        self.popups.insert(
                            session.into(),
                            Popup {
                                target: target.into(),
                                guard,
                                close_at: Instant::now() + Duration::from_millis(500),
                            },
                        );
                    }
                } else {
                    self.send(
                        p["sessionId"].as_str(),
                        "Runtime.runIfWaitingForDebugger",
                        json!({}),
                    )?;
                }
                return Ok(());
            }
            "Target.targetDestroyed" => {
                let id = p["targetId"].as_str().unwrap_or_default();
                self.tabs.retain(|_, tab| tab.target != id);
                self.user_targets.retain(|target| target != id);
                self.launch_targets.retain(|target| target != id);
                if self.tabs.is_empty() && self.user_targets.is_empty() {
                    self.empty_since = Instant::now();
                }
                return Ok(());
            }
            _ => {}
        }
        let Some((room, tab)) = self.tabs.iter_mut().find(|(_, tab)| tab.session == session) else {
            return Ok(());
        };
        match method {
            "Fetch.requestPaused" => {
                let url = p["request"]["url"].as_str().unwrap_or_default();
                let top = p["resourceType"] == "Document"
                    && p["frameId"].as_str() == Some(tab.frame.as_str());
                let url_is_file = url.starts_with("file:");
                let allowed = if top {
                    Self::address_allowed(self.app.as_ref(), tab, room, url)
                } else if url_is_file {
                    local_file_resource(tab, url)
                } else {
                    network_url(url).is_ok()
                };
                let id = &p["requestId"];
                if allowed {
                    self.send(
                        Some(session),
                        "Fetch.continueRequest",
                        json!({"requestId":id}),
                    )?;
                } else {
                    let label = network_url(url)
                        .map(|(_, host, _)| host)
                        .unwrap_or_else(|_| url.chars().take(220).collect());
                    let note = format!("허용되지 않은 주소로 넘어가려 했다: {label}");
                    tab.log(note.clone());
                    if top {
                        tab.blocked = Some(note);
                    }
                    self.send(
                        Some(session),
                        "Fetch.failRequest",
                        json!({"requestId":id,"errorReason":"BlockedByClient"}),
                    )?;
                }
            }
            "Page.windowOpen" => {
                // The attached popup may still have an empty URL while suspended.
                if let Some(url) = p["url"].as_str().filter(|url| !url.is_empty()) {
                    tab.log(format!("새 창 요청: {url}"));
                }
            }
            "Page.javascriptDialogOpening" => {
                tab.log(format!(
                    "대화 상자 닫음: {}",
                    p["message"].as_str().unwrap_or_default()
                ));
                self.send(
                    Some(session),
                    "Page.handleJavaScriptDialog",
                    json!({"accept": p["type"] == "beforeunload"}),
                )?;
            }
            "Page.frameStartedLoading" | "Page.frameStoppedLoading"
                if p["frameId"].as_str() == Some(&tab.frame) =>
            {
                tab.loading = method == "Page.frameStartedLoading";
                tab.changed = Some(Instant::now());
            }
            "Page.frameNavigated" if p["frame"].get("parentId").is_none() => {
                if let Some(id) = p["frame"]["id"].as_str() {
                    tab.frame = id.to_owned();
                }
                tab.changed = Some(Instant::now());
            }
            "Runtime.consoleAPICalled" if p["type"] == "error" => {
                if let Some(args) = p["args"].as_array() {
                    let line = args
                        .iter()
                        .map(|arg| {
                            arg["value"]
                                .as_str()
                                .or_else(|| arg["description"].as_str())
                                .map(str::to_owned)
                                .unwrap_or_else(|| arg["value"].to_string())
                        })
                        .collect::<Vec<_>>()
                        .join(" ");
                    tab.log(line);
                }
            }
            "Runtime.exceptionThrown" => {
                let error = &p["exceptionDetails"];
                let description = error["exception"]["description"]
                    .as_str()
                    .or_else(|| error["text"].as_str())
                    .unwrap_or_default();
                tab.log(description.into());
            }
            "Network.responseReceived"
                if p["response"]["status"]
                    .as_u64()
                    .is_some_and(|code| (400..600).contains(&code)) =>
            {
                tab.log(format!(
                    "HTTP {} {}",
                    p["response"]["status"],
                    p["response"]["url"].as_str().unwrap_or_default()
                ));
            }
            "Network.requestWillBeSent"
                if p["type"] == "Document" && p["frameId"].as_str() == Some(&tab.frame) =>
            {
                tab.navigation_request = p["requestId"].as_str().map(str::to_owned);
                tab.navigation_error = None;
            }
            "Network.loadingFailed" if p["canceled"] != true => {
                if let Some(error) = p["errorText"].as_str() {
                    if tab.navigation_request.is_some()
                        && p["requestId"].as_str() == tab.navigation_request.as_deref()
                    {
                        tab.navigation_error = Some(error.into());
                    }
                    tab.log(format!("네트워크 오류: {error}"));
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn setup(&mut self, deadline: Instant) -> Result<()> {
        self.call(
            deadline,
            None,
            "Browser.setDownloadBehavior",
            json!({"behavior":"deny"}),
        )?;
        self.call(
            deadline,
            None,
            "Target.setDiscoverTargets",
            json!({"discover":true}),
        )?;
        self.call(deadline, None, "Target.setAutoAttach", json!({
            "autoAttach":true,"waitForDebuggerOnStart":true,"flatten":true,"filter":[{"type":"page"}]
        }))?;
        let targets = self.call(deadline, None, "Target.getTargets", json!({}))?;
        if let Some(targets) = targets["targetInfos"].as_array() {
            self.launch_targets = targets
                .iter()
                .filter(|t| t["type"] == "page" && t["url"] == "about:blank")
                .filter_map(|t| t["targetId"].as_str().map(str::to_owned))
                .collect();
        }
        Ok(())
    }

    fn new_target(&mut self, deadline: Instant, background: bool) -> Result<String> {
        let result = self.call(
            deadline,
            None,
            "Target.createTarget",
            json!({
                "url":"about:blank","newWindow":true,"background":background
            }),
        )?;
        Ok(result["targetId"].as_str().ok_or("launch_failed")?.into())
    }

    fn open_window(&mut self, deadline: Instant) -> Result<()> {
        let target = if let Some(target) = self.user_targets.last() {
            target.clone()
        } else if let Some(target) = self.launch_targets.pop() {
            self.user_targets.push(target.clone());
            target
        } else {
            let target = self.new_target(deadline, false)?;
            self.user_targets.push(target.clone());
            target
        };
        self.call(
            deadline,
            None,
            "Target.activateTarget",
            json!({"targetId":target}),
        )?;
        Ok(())
    }

    fn make_tab(&mut self, deadline: Instant, room: &str) -> Result<()> {
        let target = self.new_target(deadline, true)?;
        let result = (|| {
            let attached = self.call(
                deadline,
                None,
                "Target.attachToTarget",
                json!({"targetId":target,"flatten":true}),
            )?;
            let session = attached["sessionId"].as_str().ok_or("launch_failed")?;
            for domain in ["Page.enable", "Runtime.enable", "Network.enable"] {
                self.call(deadline, Some(session), domain, json!({}))?;
            }
            let frames = self.call(deadline, Some(session), "Page.getFrameTree", json!({}))?;
            let frame = frames["frameTree"]["frame"]["id"]
                .as_str()
                .ok_or("launch_failed")?;
            self.tabs.insert(
                room.into(),
                Tab {
                    target: target.clone(),
                    session: session.into(),
                    frame: frame.into(),
                    ..Tab::default()
                },
            );
            self.room_call(
                deadline,
                room,
                "Page.setInterceptFileChooserDialog",
                json!({"enabled":true,"cancel":true}),
            )?;
            self.room_call(
                deadline,
                room,
                "Fetch.enable",
                json!({"patterns":[{"resourceType":"Document"},{"urlPattern":"file:*"}]}),
            )?;
            Ok(())
        })();
        if result.is_err() {
            self.tabs.remove(room);
            self.send(None, "Target.closeTarget", json!({"targetId":target}))?;
        } else {
            for target in std::mem::take(&mut self.launch_targets) {
                self.send(None, "Target.closeTarget", json!({"targetId":target}))?;
            }
        }
        result
    }

    fn close_tab(&mut self, deadline: Instant, room: &str) -> Result<()> {
        if let Some(tab) = self.tabs.get(room) {
            let target = tab.target.clone();
            self.call(
                deadline,
                None,
                "Target.closeTarget",
                json!({"targetId":target}),
            )?;
            self.tabs.remove(room);
            if self.tabs.is_empty() && self.user_targets.is_empty() {
                self.empty_since = Instant::now();
            }
        }
        Ok(())
    }

    fn settle(&mut self, deadline: Instant, room: &str) -> Result<()> {
        let start = Instant::now();
        let end = deadline.min(start + Duration::from_secs(10));
        loop {
            self.check_time(deadline)?;
            let tab = self.tabs.get(room).ok_or("no_tab")?;
            if !tab.loading
                && tab.changed.unwrap_or(start).max(start).elapsed() >= Duration::from_millis(300)
            {
                return Ok(());
            }
            if Instant::now() >= end {
                self.room_call(deadline, room, "Page.stopLoading", json!({}))?;
                return Err("timeout".into());
            }
            self.pump()?;
        }
    }

    fn checked_url(&mut self, deadline: Instant, room: &str) -> Result<String> {
        let tree = self.room_call(deadline, room, "Page.getFrameTree", json!({}))?;
        let url = tree["frameTree"]["frame"]["url"]
            .as_str()
            .unwrap_or_default();
        let tab = self.tabs.get(room).ok_or("no_tab")?;
        if url == "about:blank" || Self::address_allowed(self.app.as_ref(), tab, room, url) {
            return Ok(url.to_string());
        }
        let note = tab
            .blocked
            .clone()
            .or_else(|| {
                url.starts_with("chrome-error://")
                    .then(|| tab.navigation_error.clone())
                    .flatten()
            })
            .unwrap_or_else(|| "bad_url".into());
        // Some internal or failed navigations never produce a Fetch event.
        self.room_call(
            deadline,
            room,
            "Page.navigate",
            json!({"url":"about:blank"}),
        )?;
        Err(note)
    }

    fn evaluate(&mut self, deadline: Instant, room: &str, expression: &str) -> Result<Value> {
        let frame = self.tabs.get(room).ok_or("no_tab")?.frame.clone();
        let world = self.room_call(
            deadline,
            room,
            "Page.createIsolatedWorld",
            json!({"frameId":frame,"worldName":"Agent Office"}),
        )?;
        let source = include_str!("browser_look.js");
        let evaluated = self.room_call(
            deadline,
            room,
            "Runtime.evaluate",
            json!({
                "expression":format!("{source};\n{expression}"),
                "contextId":world["executionContextId"],"returnByValue":true
            }),
        )?;
        if !evaluated["exceptionDetails"].is_null() {
            return Err("page_changed".into());
        }
        Ok(evaluated["result"]["value"].clone())
    }

    fn snapshot(&mut self, deadline: Instant, room: &str) -> Result<Value> {
        self.evaluate(deadline, room, "officeBrowser.snapshot()")
    }

    fn element(
        &mut self,
        deadline: Instant,
        room: &str,
        reference: &str,
        focus: bool,
    ) -> Result<Value> {
        let reference = reference.parse::<u32>().map_err(|_| "no_ref")?;
        let result = self.evaluate(
            deadline,
            room,
            &format!("officeBrowser.resolve({reference}, {focus})"),
        )?;
        if result.is_null() {
            return Err("no_ref".into());
        }
        Ok(result)
    }

    fn screenshot(&mut self, deadline: Instant, room: &str, folder: &Path) -> Result<String> {
        let layout = self.room_call(deadline, room, "Page.getLayoutMetrics", json!({}))?;
        let viewport = &layout["cssVisualViewport"];
        let number = |field: &str| viewport[field].as_f64().ok_or("shot_failed");
        let ratio = self
            .evaluate(deadline, room, "window.devicePixelRatio")?
            .as_f64()
            .filter(|ratio| *ratio > 0.0)
            .ok_or("shot_failed")?;
        let shot = self.room_call(deadline, room, "Page.captureScreenshot", json!({
            "format":"png","fromSurface":true,"captureBeyondViewport":true,
            "clip":{"x":number("pageX")?,"y":number("pageY")?,"width":number("clientWidth")?,"height":number("clientHeight")?,"scale":1.0 / ratio}
        }))?;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(shot["data"].as_str().ok_or("shot_failed")?)
            .map_err(|_| "shot_failed")?;
        self.check_time(deadline)?;
        save_shot(folder, &bytes)
    }

    fn shutdown(&mut self) {
        let deadline = Instant::now() + Duration::from_secs(3);
        let sent = self.send(None, "Browser.close", json!({})).is_ok();
        if sent {
            while Instant::now() < deadline {
                if let Some(child) = self.child.as_mut() {
                    if child.try_wait().ok().flatten().is_some() {
                        self.child = None;
                        return;
                    }
                }
                if self.transport.recv().is_err() {
                    if self.child.is_none() {
                        return;
                    }
                    thread::sleep(TICK);
                }
            }
        }
        kill_child(self.child.take());
    }
}

fn kill_child(child: Option<Child>) {
    if let Some(mut child) = child {
        if child.try_wait().ok().flatten().is_none() {
            plat::kill_group(child.id());
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Drop for Browser {
    fn drop(&mut self) {
        kill_child(self.child.take());
    }
}

fn start_browser(
    chosen: &plat::BrowserApp,
    root: &Path,
    deadline: Instant,
    app: Option<AppHandle>,
    stopping: Arc<AtomicBool>,
) -> Result<Browser> {
    let profile = root.join(chosen.id);
    fs::create_dir_all(&profile).map_err(io_error)?;
    let mut user_data = std::ffi::OsString::from("--user-data-dir=");
    user_data.push(&profile);
    let mut command = Command::new(&chosen.executable);
    command
        .arg(user_data)
        .args([
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-sync",
            "--disable-backgrounding-occluded-windows",
            "--disable-renderer-backgrounding",
            "--disable-background-timer-throttling",
            "--hide-crash-restore-bubble",
            "--window-size=1280,800",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if cfg!(feature = "e2e") {
        command.arg("--headless=new");
    }
    #[cfg(target_os = "macos")]
    let (child, transport) = {
        use std::os::unix::process::CommandExt;
        let (child, transport) = Pipe::spawn(command.process_group(0))?;
        (Some(child), transport)
    };
    #[cfg(windows)]
    let (child, transport) = {
        let port_file = profile.join("DevToolsActivePort");
        if let Some(transport) = connect_profile(&port_file) {
            (None, transport)
        } else {
            match fs::remove_file(&port_file) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(io_error(e)),
            }
            let mut child = command
                .args(["--remote-debugging-port=0", "about:blank"])
                .spawn()
                .map_err(io_error)?;
            let transport = loop {
                if stopping.load(Ordering::Acquire) || Instant::now() >= deadline {
                    kill_child(Some(child));
                    return Err("launch_failed".into());
                }
                if let Some(transport) = connect_profile(&port_file) {
                    break transport;
                }
                if child.try_wait().ok().flatten().is_some() {
                    return Err("launch_failed".into());
                }
                thread::sleep(Duration::from_millis(100));
            };
            (Some(child), transport)
        }
    };
    let mut browser = Browser::new(chosen.id, transport, child, app, stopping);
    browser.setup(deadline)?;
    Ok(browser)
}

#[cfg(windows)]
fn connect_profile(port_file: &Path) -> Option<Transport> {
    let contents = fs::read_to_string(port_file).ok()?;
    let (port, path) = active_port(&contents)?;
    websocket(port, path).ok()
}

fn shot_number(name: &str) -> Option<u64> {
    let number = name.strip_prefix("화면-")?.strip_suffix(".png")?;
    let value = number.parse::<u64>().ok()?;
    (number == format!("{value:03}")).then_some(value)
}

fn save_shot(folder: &Path, bytes: &[u8]) -> Result<String> {
    use std::io::Write;
    let root = folder.canonicalize().map_err(io_error)?;
    let mut dir = root.clone();
    for name in ["첨부", "브라우저"] {
        dir.push(name);
        match fs::create_dir(&dir) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(io_error(e)),
        }
        // Do not follow a room-created symlink or junction to another directory.
        if dir.canonicalize().map_err(io_error)? != dir || !dir.is_dir() {
            return Err(format!("outside:{}", dir.display()));
        }
    }
    let mut shots = Vec::new();
    for file in fs::read_dir(&dir).map_err(io_error)? {
        let file = file.map_err(io_error)?;
        if file.file_type().map_err(io_error)?.is_file()
            && let Some(number) = file.file_name().to_str().and_then(shot_number)
        {
            shots.push((number, file.path()));
        }
    }
    shots.sort_unstable_by_key(|(number, _)| *number);
    let number = shots
        .last()
        .map_or(0, |(number, _)| *number)
        .checked_add(1)
        .ok_or("shot_failed")?;
    let path = dir.join(format!("화면-{number:03}.png"));
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(io_error)?;
    if let Err(error) = file.write_all(bytes) {
        drop(file);
        let _ = fs::remove_file(&path);
        return Err(io_error(error));
    }
    for (_, path) in shots.iter().take(shots.len().saturating_sub(11)) {
        fs::remove_file(path).map_err(io_error)?;
    }
    Ok(path.to_string_lossy().into())
}

#[derive(Serialize)]
pub struct Status {
    on: bool,
    apps: Vec<plat::BrowserApp>,
    app: Option<&'static str>,
    running: bool,
}

#[derive(Serialize)]
pub struct StepResult {
    ok: bool,
    note: String,
}

#[derive(Default, Serialize)]
pub struct Look {
    url: String,
    title: String,
    outline: String,
    console: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    shot: Option<String>,
}

fn read_status(handle: &AppHandle, running: &AtomicBool) -> Result<Status> {
    let apps = plat::browsers();
    let db = handle.state::<store::Db>();
    let c = db.0.lock().unwrap();
    let setting = store::setting_get(&c, "browser_app")?;
    let app = apps
        .iter()
        .find(|app| Some(app.id) == setting.as_deref())
        .or_else(|| apps.first())
        .map(|app| app.id);
    let on = store::setting_get(&c, "browser")?.as_deref() == Some("on");
    Ok(Status {
        on,
        apps,
        app,
        running: running.load(Ordering::Acquire),
    })
}

struct Worker {
    app: AppHandle,
    root: PathBuf,
    browser: Option<Browser>,
    running: Arc<AtomicBool>,
    stopping: Arc<AtomicBool>,
}

impl Worker {
    fn status(&self) -> Result<Status> {
        read_status(&self.app, &self.running)
    }

    fn set(&mut self, on: Option<bool>, app: Option<&str>) -> Result<Status> {
        let old = self.status()?;
        if app.is_some_and(|app| !old.apps.iter().any(|candidate| candidate.id == app)) {
            return Err("no_app".into());
        }
        {
            let db = self.app.state::<store::Db>();
            let mut c = db.0.lock().unwrap();
            let tx = c.transaction().map_err(|e| e.to_string())?;
            if let Some(on) = on {
                store::setting_set(&tx, "browser", Some(if on { "on" } else { "off" }))?;
            }
            if let Some(app) = app {
                store::setting_set(&tx, "browser_app", Some(app))?;
            }
            tx.commit().map_err(|e| e.to_string())?;
        }
        if on == Some(false) || app.is_some_and(|app| Some(app) != old.app) {
            self.shutdown();
        }
        self.status()
    }

    fn ensure(&mut self, deadline: Instant) -> Result<&mut Browser> {
        let status = self.status()?;
        if !status.on {
            return Err("off".into());
        }
        let chosen = status
            .apps
            .iter()
            .find(|app| Some(app.id) == status.app)
            .ok_or("no_app")?;
        if !self
            .browser
            .as_ref()
            .is_some_and(|browser| browser.id == chosen.id)
        {
            self.shutdown();
            self.browser = Some(
                start_browser(
                    chosen,
                    &self.root,
                    deadline,
                    Some(self.app.clone()),
                    self.stopping.clone(),
                )
                .map_err(|_| "launch_failed")?,
            );
            self.running.store(true, Ordering::Release);
        }
        let browser = self.browser.as_mut().unwrap();
        browser.last_command = Instant::now();
        Ok(browser)
    }

    fn folder(&self, room: &str) -> Result<PathBuf> {
        let db = self.app.state::<store::Db>();
        let folder = store::room_folder(&db.0.lock().unwrap(), room).map_err(|e| {
            if e == "sample_room" || e == "no_room" {
                "no_folder".into()
            } else {
                e
            }
        })?;
        let folder = PathBuf::from(folder);
        if !folder.is_absolute() || !folder.is_dir() {
            return Err("no_folder".into());
        }
        Ok(folder)
    }

    fn target_url(
        &self,
        room: &str,
        folder: &Path,
        address: &str,
        card: Option<&str>,
    ) -> Result<(Url, Option<String>)> {
        if !address.contains("://") {
            return Ok((room_html(folder, address)?, None));
        }
        let (url, host, local) = network_url(address)?;
        // An approved browse card is the authority for a one-time open, never a caller-supplied host.
        if let Some(card) = card {
            let db = self.app.state::<store::Db>();
            let permitted = db.0.lock().unwrap().execute(
                "update confirms set status='running' where id=?1 and room_id=?2 and detail=?3 and kind='browse' and status='approved'",
                [card, room, address],
            ).map_err(|e| e.to_string())? == 1;
            if permitted {
                return Ok((url, Some(host)));
            }
        }
        if local || Browser::host_allowed(Some(&self.app), room, &host) {
            return Ok((url, None));
        }
        Err(format!("need_allow:{host}"))
    }

    fn execute(
        &mut self,
        deadline: Instant,
        room: &str,
        step: &str,
        allowed: Option<&str>,
    ) -> Result<String> {
        if !self.status()?.on {
            return Err("off".into());
        }
        let folder = self.folder(room)?;
        let (verb, arg) = step
            .trim_start()
            .split_once(char::is_whitespace)
            .unwrap_or((step.trim(), ""));
        let arg = arg.trim_start();
        if verb == "close" && arg.is_empty() {
            if let Some(browser) = self.browser.as_mut() {
                browser.close_tab(deadline, room)?;
            }
            return Ok("닫았습니다.".into());
        }
        if verb == "open" {
            let (url, once_host) = self.target_url(room, &folder, unquote(arg.trim()), allowed)?;
            let browser = self.ensure(deadline)?;
            if !browser.tabs.contains_key(room) {
                browser.make_tab(deadline, room)?;
            }
            let tab = browser.tabs.get_mut(room).ok_or("no_tab")?;
            tab.file = (url.scheme() == "file").then(|| url.clone());
            tab.file_root = if tab.file.is_some() {
                Some(folder.canonicalize().map_err(io_error)?)
            } else {
                None
            };
            tab.once_host = once_host;
            tab.blocked = None;
            let navigated =
                browser.room_call(deadline, room, "Page.navigate", json!({"url":url.as_str()}))?;
            browser.settle(deadline, room)?;
            let blocked = browser.tabs.get(room).and_then(|tab| tab.blocked.clone());
            if blocked.is_none()
                && let Some(error) = navigated["errorText"].as_str()
            {
                return Err(error.into());
            }
            let current = browser.checked_url(deadline, room)?;
            if let Some(note) = blocked {
                return Err(note);
            }
            browser.snapshot(deadline, room)?;
            return Ok(current);
        }
        let browser = self.browser.as_mut().ok_or("no_tab")?;
        browser.last_command = Instant::now();
        browser.checked_url(deadline, room)?;
        browser.tabs.get_mut(room).ok_or("no_tab")?.blocked = None;
        let note = match verb {
            "look" if arg.is_empty() => {
                browser.snapshot(deadline, room)?;
                return Ok("화면을 읽었습니다.".into());
            }
            "shot" if arg.is_empty() => {
                let path = browser.screenshot(deadline, room, &folder)?;
                browser.tabs.get_mut(room).ok_or("no_tab")?.shot = Some(path.clone());
                return Ok(path);
            }
            "click" => {
                let (x, y) = if let Some((x, y)) = arg.split_once(',') {
                    (coordinate(x)?, coordinate(y)?)
                } else {
                    let point = browser.element(deadline, room, arg.trim(), false)?;
                    (
                        point["x"].as_f64().ok_or("no_ref")?,
                        point["y"].as_f64().ok_or("no_ref")?,
                    )
                };
                let layout =
                    browser.room_call(deadline, room, "Page.getLayoutMetrics", json!({}))?;
                let viewport = &layout["cssVisualViewport"];
                if x >= viewport["clientWidth"].as_f64().unwrap_or_default()
                    || y >= viewport["clientHeight"].as_f64().unwrap_or_default()
                {
                    return Err("bad_coordinate".into());
                }
                browser.click(deadline, room, x, y)?;
                "눌렀습니다."
            }
            "type" => {
                let (reference, value) = arg.split_once(char::is_whitespace).ok_or("bad_step")?;
                browser.element(deadline, room, reference, true)?;
                let value = unquote(value.trim_start());
                if value.is_empty() {
                    browser.press(deadline, room, "Backspace")?;
                } else {
                    browser.room_call(deadline, room, "Input.insertText", json!({"text":value}))?;
                }
                "입력했습니다."
            }
            "press" => {
                let key = arg.trim();
                browser.press(deadline, room, key)?;
                "키를 눌렀습니다."
            }
            "wait" => {
                let seconds = arg.trim().parse::<f64>().map_err(|_| "bad_step")?;
                if !seconds.is_finite() || seconds < 0.0 {
                    return Err("bad_step".into());
                }
                let until = Instant::now() + Duration::from_secs_f64(seconds.min(5.0));
                while Instant::now() < until {
                    browser.check_time(deadline)?;
                    browser.pump()?;
                }
                "기다렸습니다."
            }
            _ => return Err("bad_step".into()),
        };
        browser.settle(deadline, room)?;
        browser.checked_url(deadline, room)?;
        if let Some(note) = browser.tabs.get(room).and_then(|tab| tab.blocked.clone()) {
            return Err(note);
        }
        Ok(note.into())
    }

    fn look(&mut self, deadline: Instant, room: &str, shot: bool) -> Result<Look> {
        if !self.status()?.on {
            return Err("off".into());
        }
        let folder = self.folder(room)?;
        let Some(browser) = self
            .browser
            .as_mut()
            .filter(|browser| browser.tabs.contains_key(room))
        else {
            return Ok(Look::default());
        };
        browser.last_command = Instant::now();
        let url = browser.checked_url(deadline, room)?;
        let snapshot = browser.snapshot(deadline, room)?;
        let saved = browser.tabs.get_mut(room).ok_or("no_tab")?.shot.take();
        let shot = if shot && saved.is_none() {
            Some(browser.screenshot(deadline, room, &folder)?)
        } else {
            saved
        };
        Ok(Look {
            url,
            title: snapshot["title"].as_str().unwrap_or_default().into(),
            outline: snapshot["outline"].as_str().unwrap_or_default().into(),
            console: browser
                .tabs
                .get_mut(room)
                .ok_or("no_tab")?
                .console
                .drain(..)
                .collect(),
            shot,
        })
    }

    fn shutdown(&mut self) {
        if let Some(mut browser) = self.browser.take() {
            browser.shutdown();
            self.running.store(false, Ordering::Release);
        }
    }

    fn idle(&mut self) {
        let Some(browser) = self.browser.as_mut() else {
            return;
        };
        let pumped = browser.pump();
        let empty = browser.tabs.is_empty() && browser.user_targets.is_empty();
        if pumped.is_err()
            || browser.last_command.elapsed() >= IDLE
            || (empty && browser.empty_since.elapsed() >= EMPTY)
        {
            self.shutdown();
        }
    }

    fn clear(&mut self) -> Result<()> {
        self.shutdown();
        #[cfg(windows)]
        for id in ["chrome", "edge", "brave"] {
            if let Some(transport) = connect_profile(&self.root.join(id).join("DevToolsActivePort"))
            {
                let mut browser = Browser::new(id, transport, None, None, self.stopping.clone());
                browser.shutdown();
            }
        }
        match fs::remove_dir_all(&self.root) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(io_error(e)),
        }
    }
}

fn coordinate(value: &str) -> Result<f64> {
    value
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|x| x.is_finite() && *x >= 0.0)
        .ok_or_else(|| "bad_coordinate".into())
}

fn unquote(value: &str) -> &str {
    ['"', '\'']
        .into_iter()
        .find_map(|quote| value.strip_prefix(quote)?.strip_suffix(quote))
        .unwrap_or(value)
}

fn key_event(key: &str, kind: &str) -> Result<Value> {
    let code = match key {
        "Backspace" => 8,
        "Tab" => 9,
        "Enter" => 13,
        "Escape" => 27,
        " " | "Space" => 32,
        "PageUp" => 33,
        "PageDown" => 34,
        "End" => 35,
        "Home" => 36,
        "ArrowLeft" => 37,
        "ArrowUp" => 38,
        "ArrowRight" => 39,
        "ArrowDown" => 40,
        "Delete" => 46,
        _ if key.len() == 1 && key.as_bytes()[0].is_ascii_alphanumeric() => {
            key.as_bytes()[0].to_ascii_uppercase()
        }
        _ => return Err("bad_key".into()),
    };
    let key = if code == 32 { " " } else { key };
    let mut event = json!({"type":kind,"key":key,"windowsVirtualKeyCode":code});
    if kind == "keyDown" {
        if key == "Enter" {
            event["text"] = json!("\r");
        } else if key.len() == 1 {
            event["text"] = json!(key);
        }
    }
    Ok(event)
}

type Job = Box<dyn FnOnce(&mut Worker) -> bool + Send>;

pub struct BrowserManager {
    jobs: mpsc::Sender<Job>,
    active: Arc<AtomicUsize>,
    running: Arc<AtomicBool>,
    stopping: Arc<AtomicBool>,
}

struct Active(Arc<AtomicUsize>);

impl Drop for Active {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

impl BrowserManager {
    pub fn start(app: &AppHandle) -> Result<Self> {
        let (jobs, queue) = mpsc::channel::<Job>();
        let active = Arc::new(AtomicUsize::new(0));
        let stopping = Arc::new(AtomicBool::new(false));
        let running = Arc::new(AtomicBool::new(false));
        let mut worker = Worker {
            app: app.clone(),
            root: data_dir(app)?.join("browser"),
            browser: None,
            running: running.clone(),
            stopping: stopping.clone(),
        };
        thread::Builder::new()
            .name("office-browser".into())
            .spawn(move || {
                loop {
                    let tick = if worker.browser.is_some() {
                        Duration::from_millis(1)
                    } else {
                        TICK
                    };
                    match queue.recv_timeout(tick) {
                        Ok(job) => {
                            if job(&mut worker) {
                                break;
                            }
                        }
                        Err(mpsc::RecvTimeoutError::Timeout) => worker.idle(),
                        Err(mpsc::RecvTimeoutError::Disconnected) => break,
                    }
                }
                worker.shutdown();
            })
            .map_err(io_error)?;
        Ok(Self {
            jobs,
            active,
            running,
            stopping,
        })
    }

    fn submit<T: Send + 'static>(
        &self,
        deadline: Instant,
        working: bool,
        operation: impl FnOnce(&mut Worker) -> Result<T> + Send + 'static,
    ) -> Result<tauri::async_runtime::JoinHandle<Result<T>>> {
        let (send, receive) = mpsc::sync_channel(1);
        let active = working.then(|| {
            self.active.fetch_add(1, Ordering::AcqRel);
            Active(self.active.clone())
        });
        self.jobs
            .send(Box::new(move |worker| {
                let _active = active;
                let result =
                    if worker.stopping.load(Ordering::Acquire) || Instant::now() >= deadline {
                        Err("timeout".into())
                    } else {
                        operation(worker)
                    };
                if matches!(result.as_ref(), Err(error) if error == "disconnected") {
                    worker.shutdown();
                }
                let _ = send.send(result);
                false
            }))
            .map_err(|_| "disconnected")?;
        Ok(tauri::async_runtime::spawn_blocking(move || {
            receive
                .recv_timeout(deadline.saturating_duration_since(Instant::now()))
                .map_err(|e| match e {
                    mpsc::RecvTimeoutError::Timeout => "timeout",
                    mpsc::RecvTimeoutError::Disconnected => "disconnected",
                })?
        }))
    }
}

pub fn working(app: &AppHandle) -> bool {
    app.try_state::<BrowserManager>()
        .is_some_and(|state| state.active.load(Ordering::Acquire) > 0)
}

pub fn stop(app: &AppHandle) {
    let Some(manager) = app.try_state::<BrowserManager>() else {
        return;
    };
    if manager.stopping.swap(true, Ordering::AcqRel) {
        return;
    }
    let (done, wait) = mpsc::sync_channel(1);
    let _ = manager.jobs.send(Box::new(move |worker| {
        worker.shutdown();
        let _ = done.send(());
        true
    }));
    let _ = wait.recv_timeout(Duration::from_secs(4));
}

async fn run<T: Send + 'static>(
    app: AppHandle,
    working: bool,
    operation: impl FnOnce(&mut Worker, Instant) -> Result<T> + Send + 'static,
) -> Result<T> {
    let deadline = Instant::now() + STEP;
    let job = app
        .state::<BrowserManager>()
        .submit(deadline, working, move |worker| operation(worker, deadline))?;
    job.await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn browser_status(app: AppHandle) -> Result<Status> {
    read_status(&app, &app.state::<BrowserManager>().running)
}

#[tauri::command]
pub async fn browser_set(
    handle: AppHandle,
    on: Option<bool>,
    app: Option<String>,
) -> Result<Status> {
    run(handle, false, move |worker, _| {
        worker.set(on, app.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn browser_open(app: AppHandle) -> Result<()> {
    run(app, true, |worker, deadline| {
        worker.ensure(deadline)?.open_window(deadline)
    })
    .await
}

#[tauri::command]
pub async fn browser_do(
    app: AppHandle,
    room_id: String,
    step: String,
    allowed: Option<String>,
) -> Result<StepResult> {
    run(app, true, move |worker, deadline| {
        let result = worker.execute(deadline, &room_id, &step, allowed.as_deref());
        match result {
            Ok(note) => Ok(StepResult { ok: true, note }),
            Err(error) if error == "disconnected" => Err(error),
            Err(note) => Ok(StepResult { ok: false, note }),
        }
    })
    .await
}

#[tauri::command]
pub async fn browser_look(app: AppHandle, room_id: String, shot: bool) -> Result<Look> {
    run(app, true, move |worker, deadline| {
        worker.look(deadline, &room_id, shot)
    })
    .await
}

#[tauri::command]
pub async fn browser_close_room(app: AppHandle, room_id: String) -> Result<()> {
    run(app, false, move |worker, deadline| {
        if let Some(browser) = worker.browser.as_mut() {
            browser.close_tab(deadline, &room_id)?;
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn browser_clear(app: AppHandle) -> Result<()> {
    run(app, true, |worker, _| worker.clear()).await
}

#[tauri::command]
pub fn browser_download_open() -> Result<()> {
    crate::open_web_url("https://www.google.com/chrome/".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    struct Temp(PathBuf);

    impl Temp {
        fn new(name: &str) -> Self {
            let path =
                std::env::temp_dir().join(format!("office-browser-{name}-{}", std::process::id()));
            fs::create_dir(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn classifies_only_loopback_addresses_as_local() {
        for url in [
            "https://localhost",
            "HTTP://localhost:3000/",
            "http://app.localhost",
            "http://127.99.1.42",
            "http://[::1]:5000",
        ] {
            assert!(network_url(url).unwrap().2, "{url}");
        }
        for url in [
            "https://example.org",
            "http://localhost.evil.com",
            "http://127.0.0.1.nip.io",
            "http://192.168.1.1",
            "http://10.0.0.1",
            "http://128.0.0.1",
            "http://[::ffff:127.0.0.1]",
        ] {
            assert!(!network_url(url).unwrap().2, "{url}");
        }
        for url in [
            "http://localhost@evil.com",
            "http://@localhost",
            "http://2130706433",
            "http://0177.0.0.1",
            "http://127.1",
            "file:///tmp/x",
            "javascript:alert(1)",
            "data:text/html,test",
            "view-source:http://localhost",
            "chrome://settings",
            "edge://settings",
            "about:blank",
            "http://localhost/\n",
            "http://localhost/a b",
            "http:///localhost",
            "https:\\localhost",
            "http://localhost\\@evil.com",
        ] {
            assert!(network_url(url).is_err(), "{url}");
        }
        assert!(network_url(&format!("http://localhost/{}", "x".repeat(4096))).is_err());
    }

    #[test]
    fn reads_only_loopback_devtools_endpoint() {
        assert_eq!(
            active_port("9222\r\n/devtools/browser/a-1\r\n"),
            Some((9222, "/devtools/browser/a-1"))
        );
        for invalid in [
            "0\n/devtools/browser/a",
            "65536\n/devtools/browser/a",
            "9222",
            "9222\n/devtools/browser/",
            "9222\n//other.host/devtools/browser/a",
            "9222\n/devtools/browser/a?foo",
            "9222\n/devtools/browser/a\nb",
        ] {
            assert!(active_port(invalid).is_none(), "{invalid}");
        }
    }

    #[test]
    fn confines_relative_html_to_the_room() {
        let temp = Temp::new("html");
        let room = temp.0.join("room");
        fs::create_dir(&room).unwrap();
        fs::write(temp.0.join("outside.html"), "").unwrap();
        fs::write(room.join("한 글.html"), "").unwrap();
        assert_eq!(
            room_html(&room, "한 글.html")
                .unwrap()
                .to_file_path()
                .unwrap()
                .canonicalize()
                .unwrap(),
            room.canonicalize().unwrap().join("한 글.html")
        );
        assert_eq!(
            room_html(&room, "../outside.html").unwrap_err(),
            "outside:../outside.html"
        );
        assert!(
            room_html(&room, &temp.0.join("outside.html").to_string_lossy())
                .unwrap_err()
                .starts_with("outside:")
        );
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(temp.0.join("outside.html"), room.join("link.html"))
                .unwrap();
            assert_eq!(
                room_html(&room, "link.html").unwrap_err(),
                "outside:link.html"
            );
        }
        assert!(room_html(&room, "file:///outside.html").is_err());
    }

    #[test]
    fn rotates_only_twelve_browser_pngs() {
        let temp = Temp::new("shots");
        let shots = temp.0.join("첨부").join("브라우저");
        fs::create_dir_all(&shots).unwrap();
        for other in ["other.png", "화면-1.png", "화면-001.jpg", "화면-0041.png"] {
            fs::write(shots.join(other), "other").unwrap();
        }
        for i in 1..=15 {
            assert!(
                save_shot(&temp.0, b"image")
                    .unwrap()
                    .ends_with(&format!("화면-{i:03}.png"))
            );
        }
        assert_eq!(fs::read_dir(&shots).unwrap().count(), 16);
        assert!(!shots.join("화면-003.png").exists());
        assert!(shots.join("화면-004.png").exists());
        assert_eq!(fs::read(shots.join("화면-1.png")).unwrap(), b"other");
    }

    #[test]
    fn websocket_matches_replies_collects_events_times_out_and_detects_disconnect() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let (ready, wait) = mpsc::channel();
        let server = thread::spawn(move || {
            let (tcp, _) = listener.accept().unwrap();
            tcp.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
            let mut ws = tungstenite::accept(tcp).unwrap();
            let first: Value = serde_json::from_str(ws.read().unwrap().to_text().unwrap()).unwrap();
            assert_eq!(first["method"], "Page.enable");
            assert_eq!(first["sessionId"], "s");
            let ignored_reply = json!({"id":123,"result":{"wrong":true}});
            let event = json!({"sessionId":"s","method":"Runtime.consoleAPICalled","params":{"type":"error","args":[{"value":"example"}]}});
            let reply = json!({"id":first["id"],"result":{"right":true}});
            for message in [ignored_reply, event, reply] {
                ws.send(Message::Text(message.to_string().into())).unwrap();
            }
            assert!(ws.read().is_ok());
            wait.recv_timeout(Duration::from_secs(3)).unwrap();
        });
        let transport = websocket(port, "/devtools/browser/test").unwrap();
        let mut browser = Browser::new(
            "chrome",
            transport,
            None,
            None,
            Arc::new(AtomicBool::new(false)),
        );
        browser.tabs.insert(
            "r".into(),
            Tab {
                session: "s".into(),
                ..Tab::default()
            },
        );
        let reply = browser
            .room_call(Instant::now() + STEP, "r", "Page.enable", json!({}))
            .unwrap();
        assert_eq!(reply, json!({"right":true}));
        assert_eq!(browser.tabs["r"].console[0], "example");
        assert_eq!(
            browser
                .call(
                    Instant::now() + Duration::from_millis(130),
                    None,
                    "Never",
                    json!({})
                )
                .unwrap_err(),
            "timeout"
        );
        ready.send(()).unwrap();
        server.join().unwrap();
        assert_eq!(
            browser
                .call(Instant::now() + STEP, None, "After", json!({}))
                .unwrap_err(),
            "disconnected"
        );
    }

    #[cfg(all(feature = "e2e", target_os = "macos"))]
    #[test]
    #[ignore = "requires an installed Chromium browser"]
    fn real_chromium_pipe() {
        use std::io::{BufRead, BufReader, Write};
        let temp = Temp::new("real-pipe");
        let site = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = site.local_addr().unwrap().port();
        let popup_requests = Arc::new(AtomicUsize::new(0));
        let requests = popup_requests.clone();
        let server = thread::spawn(move || {
            for connection in site.incoming() {
                let mut connection = connection.unwrap();
                connection
                    .set_read_timeout(Some(Duration::from_millis(200)))
                    .unwrap();
                let Some(Ok(line)) = BufReader::new(&connection).lines().next() else {
                    continue;
                };
                if line.contains("/exit") {
                    break;
                }
                if line.contains("/popup") {
                    requests.fetch_add(1, Ordering::Relaxed);
                }
                let body = if line.contains("/child") {
                    r#"<button>iframe button</button>"#
                } else {
                    r#"<title>Pipe test</title>
                    <form onsubmit="event.preventDefault(); document.title = document.getElementById('input').value">
                      <input id="input" placeholder="name"><input type="password" value="NO_PASSWORD">
                      <button hidden type="submit">Submit</button>
                    </form>
                    <button onclick="console.error('E2E console'); window.open('/popup');">Popup</button>
                    <button onclick="console.error('E2E redirect'); location.href='/redirect'">Redirect</button>
                    <iframe src="/child"></iframe>
                    <div id="shadow"></div>
                    <script>shadow.attachShadow({mode:'open'}).innerHTML='<button>shadow button</button>'</script>"#
                };
                if line.contains("/redirect") {
                    write!(connection, "HTTP/1.1 302 Found\r\nLocation: http://192.0.2.10/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
                } else {
                    write!(connection, "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
                }
            }
        });
        let apps = plat::browsers();
        let deadline = Instant::now() + STEP;
        let mut browser = start_browser(
            &apps[0],
            &temp.0,
            deadline,
            None,
            Arc::new(AtomicBool::new(false)),
        )
        .unwrap();
        browser.make_tab(deadline, "r").unwrap();
        browser
            .room_call(
                deadline,
                "r",
                "Page.navigate",
                json!({"url":format!("http://127.0.0.1:{port}/")}),
            )
            .unwrap();
        browser.settle(deadline, "r").unwrap();
        let snapshot = browser.snapshot(deadline, "r").unwrap();
        let outline = snapshot["outline"].as_str().unwrap();
        for expected in ["Pipe test", "shadow button", "iframe button", "Popup"] {
            assert!(outline.contains(expected), "{outline}");
        }
        assert!(!outline.contains("NO_PASSWORD"));
        browser.element(deadline, "r", "1", true).unwrap();
        browser
            .room_call(deadline, "r", "Input.insertText", json!({"text":"한글"}))
            .unwrap();
        browser.press(deadline, "r", "Enter").unwrap();
        assert_eq!(browser.snapshot(deadline, "r").unwrap()["title"], "한글");
        for reference in ["3", "4"] {
            let point = browser.element(deadline, "r", reference, false).unwrap();
            browser
                .click(
                    deadline,
                    "r",
                    point["x"].as_f64().unwrap(),
                    point["y"].as_f64().unwrap(),
                )
                .unwrap();
            browser.settle(deadline, "r").unwrap();
        }
        let console = browser.tabs["r"]
            .console
            .iter()
            .cloned()
            .collect::<Vec<_>>()
            .join("\n");
        for expected in ["E2E console", "/popup", "팝업 차단", "192.0.2.10"] {
            assert!(console.contains(expected), "{console}");
        }
        browser
            .room_call(
                deadline,
                "r",
                "Emulation.setDeviceMetricsOverride",
                json!({
                    "width":1280,"height":800,"deviceScaleFactor":2,"mobile":false
                }),
            )
            .unwrap();
        let layout = browser
            .room_call(deadline, "r", "Page.getLayoutMetrics", json!({}))
            .unwrap();
        let shot = fs::read(browser.screenshot(deadline, "r", &temp.0).unwrap()).unwrap();
        assert_eq!(&shot[..8], b"\x89PNG\r\n\x1a\n");
        for (offset, dimension) in [(16, "clientWidth"), (20, "clientHeight")] {
            let pixels = u32::from_be_bytes(shot[offset..offset + 4].try_into().unwrap());
            assert_eq!(
                Some(f64::from(pixels)),
                layout["cssVisualViewport"][dimension].as_f64()
            );
        }
        fs::write(
            temp.0.join("local.html"),
            "<title>Room HTML</title><h1>File ready</h1>",
        )
        .unwrap();
        let file = room_html(&temp.0, "local.html").unwrap();
        let tab = browser.tabs.get_mut("r").unwrap();
        tab.file = Some(file.clone());
        tab.file_root = Some(temp.0.canonicalize().unwrap());
        browser
            .room_call(deadline, "r", "Page.navigate", json!({"url":file.as_str()}))
            .unwrap();
        browser.settle(deadline, "r").unwrap();
        assert_eq!(browser.checked_url(deadline, "r").unwrap(), file.as_str());
        assert_eq!(
            browser.snapshot(deadline, "r").unwrap()["title"],
            "Room HTML"
        );
        assert_eq!(popup_requests.load(Ordering::Relaxed), 0);
        browser.open_window(deadline).unwrap();
        let target = browser.user_targets[0].clone();
        let attached = browser
            .call(
                deadline,
                None,
                "Target.attachToTarget",
                json!({"targetId":target,"flatten":true}),
            )
            .unwrap();
        let session = attached["sessionId"].as_str().unwrap();
        browser
            .call(
                deadline,
                Some(session),
                "Page.navigate",
                json!({"url":format!("http://127.0.0.1:{port}/")}),
            )
            .unwrap();
        browser
            .call(
                deadline,
                Some(session),
                "Runtime.evaluate",
                json!({"expression":"window.open('/popup'); true","userGesture":true}),
            )
            .unwrap();
        while popup_requests.load(Ordering::Relaxed) == 0 {
            browser.check_time(deadline).unwrap();
            browser.pump().unwrap();
        }
        assert!(browser.popups.is_empty());
        let mut end = TcpStream::connect(("127.0.0.1", port)).unwrap();
        end.write_all(b"GET /exit HTTP/1.0\r\n\r\n").unwrap();
        server.join().unwrap();
        assert_eq!(popup_requests.load(Ordering::Relaxed), 1);
        browser.shutdown();
        assert!(browser.child.is_none());
    }
}
