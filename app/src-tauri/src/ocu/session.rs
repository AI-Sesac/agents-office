use super::{
    control::{Action, Gate, Owner, Scope},
    windows, wire,
};
use crate::store::{self, Db};
use serde::Serialize;
use std::{
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, State};

#[derive(Default)]
pub struct Control(Mutex<Gate>);

const SETTING: &str = "ocu.enabled";
type Result<T> = std::result::Result<T, &'static str>;

impl Control {
    pub fn cancel(&self, run: &str) -> bool {
        self.0.lock().unwrap().revoke(|o| o.run == run)
    }
    pub fn close_room(&self, room: &str) {
        self.0.lock().unwrap().revoke(|o| o.room == room);
    }
    pub fn close(&self) {
        self.0.lock().unwrap().revoke(|_| true);
    }
    pub fn working(&self) -> bool {
        self.0.lock().unwrap().busy()
    }
    pub fn stop(&self) {
        self.close();
        let deadline = Instant::now() + Duration::from_secs(16);
        while self.working() && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(30));
        }
    }
}

fn enabled(db: &rusqlite::Connection) -> bool {
    matches!(store::setting_get(db, SETTING), Ok(Some(v)) if v == "true")
}

// 사용자 설정은 그대로 둔다. 실제 실행 목록은 Codex MCP 검증과 캐시 키에 함께 들어간다.
pub fn codex_disabled(db: &Db) -> std::result::Result<Vec<String>, String> {
    let conn = db.0.lock().unwrap();
    let mut names = crate::read_mcp_disabled(&conn, crate::mcp_key("codex")?)?;
    if store::setting_get(&conn, SETTING)?.as_deref() == Some("true")
        && let Err(i) = names.binary_search_by(|n| n.as_str().cmp("cua_repl"))
    {
        names.insert(i, "cua_repl".into());
    }
    Ok(names)
}

fn allowed(db: &rusqlite::Connection, owner: &Owner) -> Result<()> {
    if !enabled(db) {
        return Err("ocu_off");
    }
    if !matches!(owner.role.as_str(), "lead" | "design" | "build" | "review")
        || !matches!(owner.ai.as_str(), "claude" | "codex" | "gemini")
        || owner.run.is_empty()
        || owner.run.len() > 128
    {
        return Err("ocu_role");
    }
    let ok = db
        .query_row(
            "select exists(select 1 from rooms r join room_roles t on r.id=t.room_id
         where r.id=?1 and r.kind!='sample' and t.role=?2 and t.ai=?3
         and (r.mode='team' or (r.mode='solo' and t.role='lead')))",
            [&owner.room, &owner.role, &owner.ai],
            |r| r.get::<_, bool>(0),
        )
        .unwrap_or(false);
    if ok { Ok(()) } else { Err("ocu_role") }
}

#[tauri::command]
pub fn ocu_setting(db: State<Db>, control: State<Control>, on: Option<bool>) -> Result<bool> {
    setting(&db.0.lock().unwrap(), &control, on)
}

fn setting(db: &rusqlite::Connection, control: &Control, on: Option<bool>) -> Result<bool> {
    if let Some(value) = on {
        if !value {
            control.close();
        }
        store::setting_set(db, SETTING, Some(if value { "true" } else { "false" }))
            .map_err(|_| "ocu_save")?;
    }
    Ok(enabled(db))
}

#[derive(Serialize)]
pub struct Offer {
    id: u64,
    choices: Vec<Choice>,
}
#[derive(Serialize)]
struct Choice {
    app: String,
    title: String,
    path: std::path::PathBuf,
    pid: u32,
    window: u64,
    bounds: [i32; 4],
}

fn visible(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .is_some_and(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(true))
}

#[tauri::command]
pub async fn ocu_request(app: AppHandle, owner: Owner, scope: Scope) -> Result<Offer> {
    if !visible(&app) {
        return Err("ocu_hidden");
    }
    #[cfg(target_os = "macos")]
    if !super::mac::granted() {
        return Err("ocu_permissions");
    }
    let control = app.state::<Control>();
    let id = {
        let db = app.state::<Db>();
        let conn = db.0.lock().unwrap();
        allowed(&conn, &owner)?;
        control.0.lock().unwrap().request(owner, scope)?
    };
    let timer = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(super::control::LIFETIME).await;
        timer.state::<Control>().0.lock().unwrap().cancel(id);
    });
    let result = tauri::async_runtime::spawn_blocking(windows::list)
        .await
        .map_err(|_| "ocu_desktop")
        .and_then(|r| r);
    let mut gate = control.0.lock().unwrap();
    let targets = match result {
        Ok(t) if !t.is_empty() => t,
        other => {
            gate.cancel(id);
            return Err(other.err().unwrap_or("ocu_empty"));
        }
    };
    let choices = targets
        .iter()
        .map(|t| Choice {
            app: t.app.clone(),
            title: t.title.clone(),
            path: t.path.clone(),
            pid: t.pid,
            window: t.window,
            bounds: t.bounds,
        })
        .collect();
    gate.offer(id, targets)?;
    Ok(Offer { id, choices })
}

#[tauri::command]
pub fn ocu_pending(control: State<Control>, id: u64) -> bool {
    control.0.lock().unwrap().owner(id).is_ok()
}

#[tauri::command]
pub fn ocu_answer(
    app: AppHandle,
    db: State<Db>,
    control: State<Control>,
    id: u64,
    choice: usize,
    visual: Option<bool>,
) -> Result<()> {
    if !visible(&app) {
        return Err("ocu_hidden");
    }
    let conn = db.0.lock().unwrap();
    let mut gate = control.0.lock().unwrap();
    allowed(&conn, gate.owner(id)?)?;
    gate.select(id, choice, visual.unwrap_or(false))
}

#[tauri::command]
pub fn ocu_end(control: State<Control>, id: u64) {
    control.0.lock().unwrap().cancel(id);
}

#[tauri::command]
pub async fn ocu_step(
    app: AppHandle,
    id: u64,
    number: u8,
    action: Action,
    find: Vec<String>,
) -> Result<Option<String>> {
    if find.len() > 12 || find.iter().any(|s| s.is_empty() || s.len() > 4096) {
        return Err("ocu_invalid");
    }
    if !visible(&app) {
        return Err("ocu_hidden");
    }
    tauri::async_runtime::spawn_blocking(move || {
        let control = app.state::<Control>();
        let lock = crate::data_dir(&app)
            .map_err(|_| "ocu_lock")?
            .join("desktop.lock");
        let (step, folder) = {
            let db = app.state::<Db>();
            let conn = db.0.lock().unwrap();
            let mut gate = control.0.lock().unwrap();
            let owner = gate.owner(id)?;
            allowed(&conn, owner)?;
            let room = owner.room.clone();
            let Some(step) = gate.begin(id, number, action, &lock)? else {
                return Ok(None);
            };
            let folder = if step.visual {
                store::room_folder(&conn, &room).ok()
            } else {
                None
            };
            (step, folder)
        };
        let (mut result, stopped) = match super::binary(&app) {
            Ok(exe) => wire::execute(&step, &exe),
            Err(e) => (Err(e), true),
        };
        let file = result
            .as_mut()
            .ok()
            .and_then(|v| v.picture.take())
            .map(|(data, pixels)| (wire::save_photo(folder, &data), pixels));
        let mut gate = control.0.lock().unwrap();
        let finish = gate.finish(step, stopped, result.as_ref().ok().map(|v| v.fingerprint));
        if !stopped {
            return Err("ocu_cleanup");
        }
        let view = result?;
        finish?;
        if let Some((file, pixels)) = file {
            let file = file?;
            let name = file
                .file_name()
                .and_then(|n| n.to_str())
                .ok_or("ocu_picture")?
                .to_owned();
            gate.keep_frame(id, file, pixels)?;
            return Ok(Some(name));
        }
        match view.summary(&find) {
            Err("ocu_empty_tree") if number == 0 => {
                gate.offer_visual(id)?;
                Err("ocu_visual_offer")
            }
            summary => summary.map(Some),
        }
    })
    .await
    .map_err(|_| "ocu_failed")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computer_use_only_changes_the_effective_codex_list() {
        let db = Db(Mutex::new(
            store::open(std::path::Path::new(":memory:")).unwrap(),
        ));
        let set = |v| store::setting_set(&db.0.lock().unwrap(), SETTING, Some(v)).unwrap();
        crate::update_mcp_disabled(&db, "codex", "z".into(), false).unwrap();
        assert_eq!(codex_disabled(&db).unwrap(), ["z"]);
        set("true");
        assert_eq!(codex_disabled(&db).unwrap(), ["cua_repl", "z"]);
        assert_eq!(crate::mcp_disabled(&db, "codex").unwrap(), ["z"]);
        assert!(crate::mcp_disabled(&db, "claude").unwrap().is_empty());
        set("false");
        assert_eq!(codex_disabled(&db).unwrap(), ["z"]);
        crate::update_mcp_disabled(&db, "codex", "cua_repl".into(), false).unwrap();
        for value in ["true", "false"] {
            set(value);
            assert_eq!(codex_disabled(&db).unwrap(), ["cua_repl", "z"]);
        }
    }
    #[test]
    fn switching_off_revokes_even_when_the_db_is_read_only() {
        let db = store::open(":memory:".as_ref()).unwrap();
        let control = Control::default();
        setting(&db, &control, Some(true)).unwrap();
        let owner = Owner {
            room: "r".into(),
            role: "lead".into(),
            ai: "claude".into(),
            run: "x".into(),
        };
        let id = control
            .0
            .lock()
            .unwrap()
            .request(owner, Scope::View)
            .unwrap();
        db.execute_batch("pragma query_only=on").unwrap();
        assert_eq!(setting(&db, &control, Some(false)), Err("ocu_save"));
        assert!(control.0.lock().unwrap().owner(id).is_err());
    }

    #[test]
    fn verifies_switch_room_mode_and_role_against_db() {
        let db = store::open(":memory:".as_ref()).unwrap();
        db.execute_batch("insert into rooms(id,topic,folder,created_at,mode) values('r','t','/tmp/r','','solo');
            insert into room_ais values('r','claude');
            insert into room_roles(room_id,role,ai,level) values('r','lead','claude','high'),('r','build','claude','high')").unwrap();
        let mut o = Owner {
            room: "r".into(),
            role: "lead".into(),
            ai: "claude".into(),
            run: "x".into(),
        };
        assert_eq!(allowed(&db, &o), Err("ocu_off"));
        store::setting_set(&db, SETTING, Some("true")).unwrap();
        assert!(allowed(&db, &o).is_ok());
        o.role = "build".into();
        assert!(allowed(&db, &o).is_err());
        db.execute("update rooms set mode='team'", []).unwrap();
        assert!(allowed(&db, &o).is_ok());
        o.ai = "codex".into();
        assert!(allowed(&db, &o).is_err());
        o.ai = "claude".into();
        db.execute("update rooms set kind='sample'", []).unwrap();
        assert!(allowed(&db, &o).is_err());
    }
}
