//! 방의 터미널. 사용자가 여는 셸과, 승인한 "계속 실행" 카드의 명령이 여기서 돈다(docs/기술명세.md 4.13).
//! 맥과 리눅스는 PTY, 윈도우는 ConPTY(portable-pty)를 쓴다. 출력은 `term` 이벤트로 흘리고, 다시 붙일 때를 위해 뒤쪽 일부를 들고 있는다.
//! 팀장도 키를 보낼 수 있다(대표님 결정, 2026-12-02). 키는 화면에서 친 것과 같이 term_write로 들어간다.

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

/// 터미널마다 들고 있는 출력의 양(글자 수). 다시 붙이거나 팀장에게 마지막 출력을 보일 때 쓴다.
const KEEP: usize = 200_000;

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TermInfo {
    pub id: String,
    pub room_id: String,
    /// 방 안의 번호(1부터). 팀장이 키를 보낼 터미널을 이 번호로 가리킨다.
    pub n: u32,
    /// 승인해서 띄운 명령. 사용자가 연 셸이면 없다.
    pub command: Option<String>,
    pub running: bool,
    pub code: Option<u32>,
}

struct Term {
    info: TermInfo,
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    out: String,
    /// 지금까지 흘린 출력의 끝(글자 수). 화면이 다시 붙을 때 겹치는 이벤트를 버리는 데 쓴다.
    end: u64,
}

#[derive(Default, Clone)]
pub struct Terms(Arc<Mutex<HashMap<String, Term>>>);

#[derive(serde::Serialize, Clone)]
struct Chunk<'a> {
    id: &'a str,
    data: &'a str,
    end: u64,
}

#[derive(serde::Serialize, Clone)]
pub struct Buffer {
    data: String,
    end: u64,
}

/// 들고 있는 출력을 뒤쪽 KEEP 글자로 줄인다. 글자 경계에서 자른다.
fn trim(out: &mut String) {
    let n = out.chars().count();
    if n > KEEP {
        let cut = out.char_indices().nth(n - KEEP).map(|(i, _)| i).unwrap_or(0);
        out.drain(..cut);
    }
}

/// 바이트 조각을 글로 바꾼다. 끝에서 잘린 다중 바이트 글자는 다음 조각과 잇도록 남긴다. 깨진 바이트는 대체 문자로 바꾼다.
fn decode(pending: &mut Vec<u8>, chunk: &[u8]) -> String {
    pending.extend_from_slice(chunk);
    let mut text = String::new();
    loop {
        match std::str::from_utf8(pending) {
            Ok(s) => {
                text.push_str(s);
                pending.clear();
                return text;
            }
            Err(e) => {
                let ok = e.valid_up_to();
                text.push_str(std::str::from_utf8(&pending[..ok]).unwrap());
                match e.error_len() {
                    // 끝에서 잘렸다. 다음 조각을 기다린다.
                    None => {
                        pending.drain(..ok);
                        return text;
                    }
                    Some(bad) => {
                        text.push('\u{FFFD}');
                        pending.drain(..ok + bad);
                    }
                }
            }
        }
    }
}

/// 윈도우의 ConPTY는 처음 뜰 때 커서 위치를 묻고(ESC[6n) 답이 올 때까지 아무것도 내지 않는다.
/// 화면이 붙기 전(카드로 띄운 터미널)에도 돌게, 첫 물음은 뒤쪽이 답하고 출력에서 뺀다. 화면이 나중에 같은 물음에 또 답하지 않게 하려는 것이다.
const DSR: &str = "\x1b[6n";
const DSR_ANSWER: &[u8] = b"\x1b[1;1R";
fn take_first_dsr(text: &mut String) -> bool {
    match text.find(DSR) {
        Some(i) => {
            text.replace_range(i..i + DSR.len(), "");
            true
        }
        None => false,
    }
}

fn command(cmd: Option<&str>) -> CommandBuilder {
    #[cfg(windows)]
    let mut b = {
        let mut b = CommandBuilder::new("powershell.exe");
        b.arg("-NoLogo");
        if let Some(c) = cmd {
            b.args(["-Command", c]);
        }
        b
    };
    #[cfg(not(windows))]
    let mut b = {
        let shell = std::env::var("SHELL").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/zsh".into());
        let mut b = CommandBuilder::new(shell);
        // 로그인 셸로 띄워야 사용자가 설정한 PATH(flutter 같은 도구)가 잡힌다.
        b.arg("-l");
        if let Some(c) = cmd {
            b.args(["-c", c]);
        }
        // 아이콘으로 띄우면 LANG이 없어 한글이 깨진다.
        if std::env::var("LANG").map(|l| l.is_empty()).unwrap_or(true) {
            b.env("LANG", "en_US.UTF-8");
        }
        b
    };
    b.env("TERM", "xterm-256color");
    b.env("COLORTERM", "truecolor");
    b
}

/// 터미널을 연다. command가 없으면 셸을, 있으면 그 명령을 방의 폴더에서 띄운다. 명령이 끝나면 터미널도 끝난 것으로 남는다.
pub fn open(app: &AppHandle, terms: &Terms, room_id: &str, cwd: &str, cmd: Option<&str>, cols: u16, rows: u16) -> Result<TermInfo, String> {
    if !std::path::Path::new(cwd).is_dir() {
        return Err("no_folder".into());
    }
    let pair = native_pty_system()
        .openpty(PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 })
        .map_err(|e| e.to_string())?;
    let mut b = command(cmd);
    b.cwd(cwd);
    let mut child = pair.slave.spawn_command(b).map_err(|e| e.to_string())?;
    drop(pair.slave);
    let killer = child.clone_killer();
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
    let id = format!("term-{}", uuid());
    let info = {
        let mut all = terms.0.lock().unwrap();
        let n = all.values().filter(|t| t.info.room_id == room_id).map(|t| t.info.n).max().unwrap_or(0) + 1;
        let info = TermInfo { id: id.clone(), room_id: room_id.into(), n, command: cmd.map(str::to_string), running: true, code: None };
        all.insert(id.clone(), Term { info: info.clone(), writer, master: pair.master, killer, out: String::new(), end: 0 });
        info
    };
    // 출력: 들고 있는 것에 붙이고 화면에 흘린다.
    {
        let (app, terms, id) = (app.clone(), terms.clone(), id.clone());
        std::thread::spawn(move || {
            let mut buf = [0u8; 8192];
            let mut pending = Vec::new();
            let mut asked = !cfg!(windows);
            loop {
                let n = match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => n,
                };
                let mut text = decode(&mut pending, &buf[..n]);
                let answer = !asked && take_first_dsr(&mut text);
                asked |= answer;
                if text.is_empty() && !answer {
                    continue;
                }
                let end = {
                    let mut all = terms.0.lock().unwrap();
                    let Some(t) = all.get_mut(&id) else { break };
                    if answer {
                        let _ = t.writer.write_all(DSR_ANSWER).and_then(|_| t.writer.flush());
                    }
                    if text.is_empty() {
                        continue;
                    }
                    t.out.push_str(&text);
                    trim(&mut t.out);
                    t.end += text.chars().count() as u64;
                    t.end
                };
                let _ = app.emit("term", Chunk { id: &id, data: &text, end });
            }
        });
    }
    // 끝남: 종료 코드를 적고 알린다.
    {
        let (app, terms, id) = (app.clone(), terms.clone(), id.clone());
        std::thread::spawn(move || {
            let code = child.wait().map(|s| s.exit_code()).ok();
            if let Some(t) = terms.0.lock().unwrap().get_mut(&id) {
                t.info.running = false;
                t.info.code = code;
            }
            let _ = app.emit("term-exit", &id);
        });
    }
    Ok(info)
}

fn uuid() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let t = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("{t:x}-{}", SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed))
}

pub fn running_count(terms: &Terms) -> usize {
    terms.0.lock().unwrap().values().filter(|t| t.info.running).count()
}

/// 방의 터미널을 모두 끝내고 지운다. 방을 지울 때와 앱이 끝날 때 쓴다.
pub fn close_where(terms: &Terms, keep: impl Fn(&TermInfo) -> bool) {
    let gone: Vec<Term> = {
        let mut all = terms.0.lock().unwrap();
        let ids: Vec<String> = all.values().filter(|t| !keep(&t.info)).map(|t| t.info.id.clone()).collect();
        ids.iter().filter_map(|id| all.remove(id)).collect()
    };
    for mut t in gone {
        let _ = t.killer.kill();
        // master를 닫으면 그 터미널에 붙은 프로세스도 끝난다(유닉스는 SIGHUP, 윈도우는 ConPTY가 닫힌다).
        drop(t);
    }
}

#[tauri::command]
pub fn term_open(app: AppHandle, terms: State<Terms>, room_id: String, cwd: String, command: Option<String>, cols: u16, rows: u16) -> Result<TermInfo, String> {
    let cmd = command.as_deref().map(str::trim).filter(|c| !c.is_empty());
    open(&app, &terms, &room_id, &cwd, cmd, cols, rows)
}

#[tauri::command]
pub fn term_list(terms: State<Terms>, room_id: String) -> Vec<TermInfo> {
    let mut v: Vec<TermInfo> = terms.0.lock().unwrap().values().filter(|t| t.info.room_id == room_id).map(|t| t.info.clone()).collect();
    v.sort_by_key(|t| t.n);
    v
}

#[tauri::command]
pub fn term_buffer(terms: State<Terms>, id: String) -> Result<Buffer, String> {
    let all = terms.0.lock().unwrap();
    let t = all.get(&id).ok_or("no_term")?;
    Ok(Buffer { data: t.out.clone(), end: t.end })
}

#[tauri::command]
pub fn term_write(terms: State<Terms>, id: String, data: String) -> Result<(), String> {
    let mut all = terms.0.lock().unwrap();
    let t = all.get_mut(&id).ok_or("no_term")?;
    if !t.info.running {
        return Err("ended".into());
    }
    t.writer.write_all(data.as_bytes()).and_then(|_| t.writer.flush()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn term_resize(terms: State<Terms>, id: String, cols: u16, rows: u16) -> Result<(), String> {
    let all = terms.0.lock().unwrap();
    let t = all.get(&id).ok_or("no_term")?;
    t.master.resize(PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 }).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn term_close(terms: State<Terms>, id: String) {
    close_where(&terms, |t| t.id != id);
}

#[tauri::command]
pub fn term_close_room(terms: State<Terms>, room_id: String) {
    close_where(&terms, |t| t.room_id != room_id);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_joins_split_multibyte_and_replaces_bad_bytes() {
        let mut p = Vec::new();
        let han = "한".as_bytes();
        assert_eq!(decode(&mut p, &han[..2]), "");
        assert_eq!(decode(&mut p, &han[2..]), "한");
        assert_eq!(decode(&mut p, b"a\xffb"), "a\u{FFFD}b");
        assert!(p.is_empty());
    }

    #[test]
    fn running_count_excludes_finished_terminals() {
        let terms = Terms::default();
        assert_eq!(running_count(&terms), 0);
        let pair = native_pty_system().openpty(PtySize::default()).unwrap();
        let mut child = pair.slave.spawn_command(command(Some("exit 0"))).unwrap();
        drop(pair.slave);
        let term = Term {
            info: TermInfo { id: "term-test".into(), room_id: "room-test".into(), n: 1, command: None, running: true, code: None },
            writer: pair.master.take_writer().unwrap(),
            master: pair.master,
            killer: child.clone_killer(),
            out: String::new(),
            end: 0,
        };
        terms.0.lock().unwrap().insert(term.info.id.clone(), term);
        assert_eq!(running_count(&terms), 1);
        child.wait().unwrap();
        terms.0.lock().unwrap().get_mut("term-test").unwrap().info.running = false;
        assert_eq!(running_count(&terms), 0);
    }

    /// 그 운영체제의 터미널(맥 PTY, 윈도우 ConPTY)로 명령을 띄우고, 넣은 키를 받아 낸 출력을 읽는다.
    #[test]
    fn pty_runs_command_takes_keys_and_reads_output() {
        #[cfg(windows)]
        let cmd = "$l = Read-Host; Write-Output \"got-$l\"";
        #[cfg(not(windows))]
        let cmd = "read l; echo \"got-$l\"";
        let pair = native_pty_system().openpty(PtySize { rows: 24, cols: 80, pixel_width: 0, pixel_height: 0 }).unwrap();
        let mut b = command(Some(cmd));
        b.cwd(std::env::temp_dir());
        let mut child = pair.slave.spawn_command(b).unwrap();
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().unwrap();
        let mut writer = pair.master.take_writer().unwrap();
        let (tx, rx) = std::sync::mpsc::channel::<String>();
        std::thread::spawn(move || {
            let (mut buf, mut pending) = ([0u8; 4096], Vec::new());
            while let Ok(n) = reader.read(&mut buf) {
                if n == 0 || tx.send(decode(&mut pending, &buf[..n])).is_err() {
                    break;
                }
            }
        });
        let mut all = String::new();
        let read_until = |all: &mut String, want: &str, secs: u64| {
            let end = std::time::Instant::now() + std::time::Duration::from_secs(secs);
            while !all.contains(want) {
                let left = end.saturating_duration_since(std::time::Instant::now());
                match rx.recv_timeout(left) {
                    Ok(t) => all.push_str(&t),
                    Err(_) => break,
                }
            }
        };
        // 셸이 뜨고 입력을 기다릴 때까지 조금 읽는다. 윈도우는 첫 커서 위치 물음에 앱과 같이 답한다.
        read_until(&mut all, "\u{0}", 3);
        if take_first_dsr(&mut all) {
            writer.write_all(DSR_ANSWER).unwrap();
            writer.flush().unwrap();
            read_until(&mut all, "\u{0}", 3);
        }
        writer.write_all("키42\r".as_bytes()).unwrap();
        writer.flush().unwrap();
        read_until(&mut all, "got-키42", 20);
        assert!(all.contains("got-키42"), "출력: {all:?}");
        let code = child.wait().unwrap().exit_code();
        assert_eq!(code, 0);
    }

    #[test]
    fn trim_keeps_tail_on_char_boundary() {
        let mut s = "가".repeat(KEEP + 5);
        trim(&mut s);
        assert_eq!(s.chars().count(), KEEP);
    }
}
