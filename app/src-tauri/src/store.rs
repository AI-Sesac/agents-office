//! 저장: SQLite 파일 하나. 모양은 docs/기술명세.md 5장.
use rusqlite::{Connection, OptionalExtension, params};
use std::collections::BTreeMap;
use std::sync::Mutex;
use tauri::State;

pub struct Db(pub Mutex<Connection>);

const ROLES: [&str; 4] = ["lead", "design", "build", "review"];

const SCHEMA: &str = "
pragma journal_mode = wal;
pragma foreign_keys = on;

create table if not exists rooms (
  id text primary key,
  topic text not null,
  folder text not null,
  created_at text not null
);
create table if not exists room_ais (
  room_id text not null references rooms(id),
  ai text not null,
  primary key (room_id, ai)
);
create table if not exists room_roles (
  room_id text not null references rooms(id),
  role text not null,
  ai text not null,
  primary key (room_id, role)
);
create table if not exists messages (
  id text primary key,
  room_id text not null references rooms(id),
  seq integer not null,
  author text not null,
  ai text, role text,
  body text not null,
  created_at text not null,
  unique (room_id, seq)
);
create table if not exists attachments (
  message_id text not null references messages(id),
  path text not null
);
create table if not exists sessions (
  room_id text not null references rooms(id),
  ai text not null, role text not null,
  session_id text not null,
  primary key (room_id, ai, role)
);
create table if not exists confirms (
  id text primary key,
  room_id text not null references rooms(id),
  kind text not null,
  summary text not null,
  status text not null,
  created_at text not null, decided_at text
);
pragma user_version = 1;
";

pub fn open(path: &std::path::Path) -> Result<Connection, String> {
    let c = Connection::open(path).map_err(err)?;
    c.execute_batch(SCHEMA).map_err(err)?;
    Ok(c)
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Room {
    id: String,
    topic: String,
    folder: String,
    created_at: String,
    ais: Vec<String>,
    roles: BTreeMap<String, String>,
    /// 마지막 말. 방 목록의 둘째 줄에 쓴다.
    #[serde(default)]
    last: Option<String>,
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    id: String,
    room_id: String,
    #[serde(default)]
    seq: i64,
    author: String,
    ai: Option<String>,
    role: Option<String>,
    body: String,
    created_at: String,
}

#[tauri::command]
pub fn room_list(db: State<Db>) -> Result<Vec<Room>, String> {
    let c = db.0.lock().unwrap();
    let mut st = c
        .prepare(
            "select id, topic, folder, created_at,
               (select body from messages m where m.room_id = r.id order by seq desc limit 1)
             from rooms r order by created_at desc, rowid desc",
        )
        .map_err(err)?;
    let mut rooms: Vec<Room> = st
        .query_map([], |r| {
            Ok(Room {
                id: r.get(0)?,
                topic: r.get(1)?,
                folder: r.get(2)?,
                created_at: r.get(3)?,
                ais: vec![],
                roles: BTreeMap::new(),
                last: r.get(4)?,
            })
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)?;
    for room in &mut rooms {
        let mut st = c.prepare("select ai from room_ais where room_id = ?1 order by rowid").map_err(err)?;
        room.ais = st.query_map([&room.id], |r| r.get(0)).map_err(err)?.collect::<Result<_, _>>().map_err(err)?;
        let mut st = c.prepare("select role, ai from room_roles where room_id = ?1").map_err(err)?;
        room.roles = st
            .query_map([&room.id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;
    }
    Ok(rooms)
}

/// 방을 만든다. 폴더가 없으면 만든다. 빈 역할이나 꺼진 AI가 맡은 역할은 받지 않는다.
#[tauri::command]
pub fn room_create(db: State<Db>, room: Room) -> Result<(), String> {
    if room.topic.trim().is_empty() {
        return Err("empty_topic".into());
    }
    if room.ais.is_empty() {
        return Err("no_ai".into());
    }
    if room.roles.len() != ROLES.len() || !ROLES.iter().all(|r| room.roles.get(*r).is_some_and(|a| room.ais.contains(a))) {
        return Err("bad_roles".into());
    }
    std::fs::create_dir_all(&room.folder).map_err(|e| format!("folder_failed:{e}"))?;
    let mut c = db.0.lock().unwrap();
    let tx = c.transaction().map_err(err)?;
    tx.execute(
        "insert into rooms(id, topic, folder, created_at) values (?1, ?2, ?3, ?4)",
        params![room.id, room.topic.trim(), room.folder, room.created_at],
    )
    .map_err(err)?;
    for ai in &room.ais {
        tx.execute("insert into room_ais(room_id, ai) values (?1, ?2)", params![room.id, ai]).map_err(err)?;
    }
    for (role, ai) in &room.roles {
        tx.execute("insert into room_roles(room_id, role, ai) values (?1, ?2, ?3)", params![room.id, role, ai]).map_err(err)?;
    }
    tx.commit().map_err(err)
}

#[tauri::command]
pub fn room_set_topic(db: State<Db>, id: String, topic: String) -> Result<(), String> {
    if topic.trim().is_empty() {
        return Err("empty_topic".into());
    }
    let n = db.0.lock().unwrap().execute("update rooms set topic = ?1 where id = ?2", params![topic.trim(), id]).map_err(err)?;
    if n == 1 { Ok(()) } else { Err("no_room".into()) }
}

#[tauri::command]
pub fn message_list(db: State<Db>, room_id: String) -> Result<Vec<Message>, String> {
    let c = db.0.lock().unwrap();
    let mut st = c
        .prepare("select id, room_id, seq, author, ai, role, body, created_at from messages where room_id = ?1 order by seq")
        .map_err(err)?;
    st.query_map([&room_id], |r| {
        Ok(Message {
            id: r.get(0)?,
            room_id: r.get(1)?,
            seq: r.get(2)?,
            author: r.get(3)?,
            ai: r.get(4)?,
            role: r.get(5)?,
            body: r.get(6)?,
            created_at: r.get(7)?,
        })
    })
    .map_err(err)?
    .collect::<Result<_, _>>()
    .map_err(err)
}

/// 말 하나를 방의 끝에 붙이고 순번을 돌려준다.
#[tauri::command]
pub fn message_add(db: State<Db>, message: Message) -> Result<i64, String> {
    let mut c = db.0.lock().unwrap();
    let tx = c.transaction().map_err(err)?;
    let exists: Option<i64> = tx.query_row("select 1 from rooms where id = ?1", [&message.room_id], |r| r.get(0)).optional().map_err(err)?;
    if exists.is_none() {
        return Err("no_room".into());
    }
    let seq: i64 = tx
        .query_row("select coalesce(max(seq), 0) + 1 from messages where room_id = ?1", [&message.room_id], |r| r.get(0))
        .map_err(err)?;
    tx.execute(
        "insert into messages(id, room_id, seq, author, ai, role, body, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![message.id, message.room_id, seq, message.author, message.ai, message.role, message.body, message.created_at],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(seq)
}
