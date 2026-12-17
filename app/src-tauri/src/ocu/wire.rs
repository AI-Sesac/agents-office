//! 창 하나, 도구 동작 하나당 별도 stdio 연결을 사용한다.
//! AI가 도구 이름이나 실행 인자를 결정하지 않는다.
use super::{
    control::{Action, Step, Target},
    driver::{Driver, Observation},
    windows,
};
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, Read, Write},
    path::Path,
    process::{Child, Command, Stdio},
    sync::mpsc,
    time::{Duration, Instant},
};

#[cfg(target_os = "macos")]
pub(super) mod mac;
#[cfg(target_os = "macos")]
use mac::Group;
#[cfg(windows)]
mod win;
#[cfg(windows)]
use win::Group;

mod picture;
pub(super) use picture::save_photo;

type Result<T> = std::result::Result<T, &'static str>;
const MAX_LINE: u64 = 16 * 1024 * 1024;

pub fn digest(data: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(data)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

pub fn verified(binary: &Path) -> Result<std::path::PathBuf> {
    let expected = if cfg!(windows) {
        "76a8a23371dd23c3c572233e1c7594c7e543d02aa219090afa3e9322eebaf3f9"
    } else {
        "1ec3b8e2879000f21a0082dab83ee5cb5d12ecbc638ccde8f0434cada9016d81"
    };
    let path = binary.canonicalize().map_err(|_| "ocu_missing")?;
    let mut data = Vec::new();
    std::fs::File::open(&path)
        .and_then(|f| f.take(10 * 1024 * 1024).read_to_end(&mut data))
        .map_err(|_| "ocu_missing")?;
    if digest(&data) != expected {
        return Err("ocu_unverified");
    }
    Ok(path)
}

struct Wire<'a> {
    step: &'a Step,
    child: Child,
    group: Group,
    replies: mpsc::Receiver<Vec<u8>>,
    id: u32,
    deadline: Instant,
    closed: bool,
}

impl Drop for Wire<'_> {
    fn drop(&mut self) {
        if !self.closed {
            self.group.stop(&mut self.child);
        }
    }
}

impl<'a> Wire<'a> {
    fn send(&mut self, method: &str, params: Value) -> Result<Value> {
        if self.step.cancelled() {
            return Err("ocu_cancelled");
        }
        if Instant::now() >= self.deadline {
            return Err("ocu_timeout");
        }
        self.id += 1;
        let notice = method.starts_with("notifications/");
        let mut req = json!({"jsonrpc":"2.0","method":method,"params":params});
        if !notice {
            req["id"] = json!(self.id);
        }
        let mut data = serde_json::to_vec(&req).map_err(|_| "ocu_invalid")?;
        data.push(b'\n');
        let stdin = self.child.stdin.as_mut().ok_or("ocu_closed")?;
        stdin.write_all(&data).map_err(|_| "ocu_closed")?;
        if notice {
            return Ok(Value::Null);
        }
        loop {
            if self.step.cancelled() {
                return Err("ocu_cancelled");
            }
            if Instant::now() >= self.deadline {
                return Err("ocu_timeout");
            }
            let line = match self.replies.recv_timeout(Duration::from_millis(40)) {
                Ok(v) => v,
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                Err(_) => return Err("ocu_closed"),
            };
            let mut reply: Value = serde_json::from_slice(&line).map_err(|_| "ocu_protocol")?;
            if reply["id"] != self.id || reply["jsonrpc"] != "2.0" || !reply["result"].is_object() {
                return Err("ocu_protocol");
            }
            return Ok(reply["result"].take());
        }
    }
    fn initialize(&mut self) -> Result<()> {
        self.send("initialize",json!({"protocolVersion":"2025-03-26","clientInfo":{"name":"agent-office","version":env!("CARGO_PKG_VERSION")},"capabilities":{}}))?;
        self.send("notifications/initialized", json!({}))?;
        Ok(())
    }
    fn tool(&mut self, name: &str, args: Value) -> Result<String> {
        let result = self.send("tools/call", json!({"name":name,"arguments":args}))?;
        if result["isError"] == true {
            return Err("ocu_tool");
        }
        // 동작 응답에 딸려 오는 사진은 무시하고 화면 승인을 받은 경우에만 별도 캡처한다.
        let content = result["content"].as_array().ok_or("ocu_protocol")?;
        let text = content
            .iter()
            .filter(|v| v["type"] == "text")
            .filter_map(|v| v["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n");
        if text.is_empty() || text.len() > 256 * 1024 {
            return Err("ocu_protocol");
        }
        Ok(text)
    }
}

fn app(t: &Target) -> String {
    if cfg!(windows) {
        t.pid.to_string()
    } else {
        t.app.clone()
    }
}

impl Driver for Wire<'_> {
    fn validate(&mut self, t: &Target) -> Result<()> {
        windows::validate(t)
    }
    fn read(&mut self, t: &Target) -> Result<String> {
        self.tool("get_app_state",json!({"app":app(t),"window_id":t.window,"include_screenshot":false,"max_tree_nodes":150}))
    }
    fn act(&mut self, t: &Target, action: &Action) -> Result<()> {
        match action {
            Action::Click{element}=>self.tool("click",json!({"app":app(t),"element_index":element.to_string(),"click_method":"accessibility"}))?,
            Action::Set{element,value}=>self.tool("set_value",json!({"app":app(t),"element_index":element.to_string(),"value":value}))?,
            Action::Read | Action::Point{..}=>return Err("ocu_invalid")
        };
        Ok(())
    }
}

pub fn execute(step: &Step, binary: &Path) -> (Result<Observation>, bool) {
    if step.cancelled() {
        return (Err("ocu_cancelled"), true);
    }
    if let Err(err) = windows::validate(&step.target) {
        return (Err(err), true);
    }
    let mut cmd = Command::new(binary);
    cmd.arg("mcp")
        .current_dir(binary.parent().unwrap())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let group = match Group::new(&mut cmd, step) {
        Ok(group) => group,
        Err(e) => return (Err(e), true),
    };
    let Ok(mut child) = cmd.spawn() else {
        return (Err("ocu_start"), true);
    };
    #[cfg(windows)]
    if let Err(e) = group.attach(&child) {
        let _ = child.kill();
        let ended = child.wait().is_ok();
        return (Err(e), ended);
    }
    let mut reader = BufReader::new(child.stdout.take().unwrap());
    let (tx, replies) = mpsc::sync_channel(1);
    std::thread::spawn(move || {
        loop {
            let mut line = Vec::new();
            if reader
                .by_ref()
                .take(MAX_LINE)
                .read_until(b'\n', &mut line)
                .is_err()
                || !line.ends_with(b"\n")
                || tx.send(line).is_err()
            {
                break;
            }
        }
    });
    let mut wire = Wire {
        step,
        child,
        group,
        replies,
        id: 0,
        deadline: Instant::now() + Duration::from_secs(40),
        closed: false,
    };
    let result = wire.initialize().and_then(|_| {
        if step.visual {
            wire.visual()
        } else {
            step.execute(&mut wire)
        }
    });
    let stopped = wire.group.stop(&mut wire.child);
    wire.closed = true;
    (result, stopped)
}

#[test]
#[ignore = "only with OfficeOCUProbe and a verified OCU binary"]
fn two_window_probe() {
    use super::control::{Gate, Owner, Scope};
    let pid: u32 = std::env::var("OFFICE_OCU_TEST_PID")
        .unwrap()
        .parse()
        .unwrap();
    let binary = verified(Path::new(&std::env::var("OFFICE_OCU_TEST_BIN").unwrap())).unwrap();
    let mut choices: Vec<_> = windows::list()
        .unwrap()
        .into_iter()
        .filter(|t| {
            t.pid == pid && matches!(t.app.as_str(), "local.office.ocuprobe" | "OfficeOCUProbe")
        })
        .collect();
    assert_eq!(choices.len(), 2);
    choices.sort_by_key(|t| t.bounds[0]);
    let target = choices.remove(0);
    let mut g = Gate::default();
    let id = g
        .request(
            Owner {
                room: "a".into(),
                role: "review".into(),
                ai: "gemini".into(),
                run: "1".into(),
            },
            Scope::Control,
        )
        .unwrap();
    g.approve(id, target).unwrap();
    let file = std::env::temp_dir().join(format!("office-ocu-test-{pid}.lock"));
    let mut run = |n, action| {
        let step = g.begin(id, n, action, &file).unwrap().unwrap();
        let (out, stopped) = execute(&step, &binary);
        assert!(stopped, "helper still alive");
        let view = out.unwrap();
        assert!(view.text.contains("Probe A") && !view.text.contains("Probe B"));
        g.finish(step, stopped, Some(view.fingerprint)).unwrap();
        view.text
    };
    let element = |text: &str, label: &str| {
        text.lines()
            .find(|l| l.contains(label) && !l.contains("Office OCU Test"))
            .unwrap()
            .split_whitespace()
            .next()
            .unwrap()
            .parse::<u32>()
            .unwrap()
    };
    let view = run(0, Action::Read);
    let view = run(
        1,
        Action::Click {
            element: element(&view, " Test"),
        },
    );
    assert!(view.contains("Done 1 R"));
    let view = if cfg!(windows) {
        view
    } else {
        run(
            2,
            Action::Click {
                element: element(&view, "Memo"),
            },
        )
    };
    let view = run(
        if cfg!(windows) { 2 } else { 3 },
        Action::Set {
            element: element(&view, "Memo"),
            value: "오피스 창 확인".into(),
        },
    );
    assert!(view.contains("오피스 창 확인"));
    g.cancel(id);
    std::fs::remove_file(file).unwrap();
}
