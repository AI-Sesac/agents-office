//! 저장: SQLite 파일 하나. 모양은 docs/기술명세.md 5장.
use rusqlite::{Connection, OptionalExtension, params};
use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;
use tauri::State;

pub struct Db(pub Mutex<Connection>);

const ROLES: [&str; 4] = ["lead", "design", "build", "review"];
/// 추론 수준 (docs/기획서.md 6.3.1). CLI에 그대로 넘기는 값이다.
const LEVELS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];

const SCHEMA: &str = "
pragma journal_mode = wal;
pragma foreign_keys = on;
pragma synchronous = normal;
pragma busy_timeout = 5000;
pragma cache_size = -16000;
pragma temp_store = memory;

create table if not exists rooms (
  id text primary key,
  topic text not null,
  folder text not null,
  created_at text not null,
  kind text not null default 'normal',
  mode text not null default 'team',  -- team(역할을 나눈 팀) | solo(AI 하나와 1:1)
  choice text                         -- 추천 방식과 직접 지정한 항목(JSON). 비어 있으면 저장된 배정을 그대로 쓴다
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
  level text not null,
  model text,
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
  reply_to text,                 -- 답글이면 가리킨 말의 id
  took integer,                  -- AI의 말이면 답하는 데 걸린 초
  blocked text,                  -- AI의 말이면 그 턴에 막힌 도구와 명령, 거부 문구의 원문(줄마다 하나)
  cut integer,                   -- AI의 말이면 답이 끝나기 전에 끊겼는지(서버 오류, 연결 문제 등). 끊기기 전까지 나온 글만 남긴 것이다
  unique (room_id, seq)
);
create table if not exists attachments (
  message_id text not null references messages(id),
  path text not null
);
create index if not exists attachments_message on attachments(message_id);
create table if not exists sessions (
  room_id text not null references rooms(id),
  ai text not null, role text not null,
  session_id text not null,
  rules text, -- 이 대화가 받은 역할 지시문의 판. 앱이 바뀌어 판이 다르면 지시문을 다시 붙인다
  used integer, capacity integer, -- 마지막으로 잰 대화 크기와 대화창 크기(토큰)
  primary key (room_id, ai, role)
);
create table if not exists handovers ( -- 팀장의 대화를 새로 열 때 앞의 대화가 쓴 인계 노트. 역할마다 마지막 것 하나
  room_id text not null references rooms(id),
  role text not null,
  note text not null,
  created_at text not null,
  primary key (room_id, role)
);
create table if not exists room_allows ( -- 실행 카드에서 계속 허용한 명령. 그 방에서 다시 묻지 않는다
  room_id text not null references rooms(id),
  program text not null,
  primary key (room_id, program)
);
create table if not exists settings (
  key text primary key,
  value text not null
);
create table if not exists confirms (
  id text primary key,
  room_id text not null references rooms(id),
  kind text not null,
  summary text not null,
  detail text not null,
  status text not null,
  result text,
  created_at text not null, decided_at text,
  ai text
);
create index if not exists confirms_room on confirms(room_id);
";

/// 저장 구조의 판. 구조를 바꾸면 올리고, 옛 판에서 올라오는 길을 `open`에 적는다.
const VERSION: i64 = 16;

pub fn open(path: &std::path::Path) -> Result<Connection, String> {
    let c = Connection::open(path).map_err(err)?;
    c.execute_batch(SCHEMA).map_err(err)?;
    let version: i64 = c.query_row("pragma user_version", [], |r| r.get(0)).map_err(err)?;
    if version == 1 {
        // 1판의 확인 카드 표에는 내용과 결과 칸이 없었다. 그때는 카드를 만드는 기능이 없어 표가 비어 있다. 새로 만든다.
        c.execute_batch("drop table confirms;").map_err(err)?;
        c.execute_batch(SCHEMA).map_err(err)?;
    }
    if version == 1 || version == 2 {
        // 3판: 역할마다 사용자가 직접 고른 모델. 비어 있으면 앱의 추천을 쓴다.
        let has: bool = c.prepare("select 1 from pragma_table_info('room_roles') where name = 'model'").map_err(err)?.exists([]).map_err(err)?;
        if !has {
            c.execute_batch("alter table room_roles add column model text;").map_err(err)?;
        }
    }
    if (1..=3).contains(&version) {
        // 4판: "생각 깊이"(빠르게, 보통, 깊게)를 추론 수준으로 바꿨다. 같은 값으로 옮긴다.
        c.execute_batch(
            "update room_roles set level = case level when 'fast' then 'low' when 'normal' then 'medium' when 'deep' then 'high' else level end;",
        )
        .map_err(err)?;
    }
    if (1..=4).contains(&version) {
        // 5판: 답글. 말이 가리키는 앞의 말을 적는다.
        let has: bool = c.prepare("select 1 from pragma_table_info('messages') where name = 'reply_to'").map_err(err)?.exists([]).map_err(err)?;
        if !has {
            c.execute_batch("alter table messages add column reply_to text;").map_err(err)?;
        }
    }
    if (1..=5).contains(&version) {
        // 6판: 방의 방식. 그때까지의 방은 모두 팀이다.
        let has: bool = c.prepare("select 1 from pragma_table_info('rooms') where name = 'mode'").map_err(err)?.exists([]).map_err(err)?;
        if !has {
            c.execute_batch("alter table rooms add column mode text not null default 'team';").map_err(err)?;
        }
    }
    if (1..=6).contains(&version) {
        // 7판: AI가 답하는 데 걸린 시간. 그 전의 말은 비워 둔다.
        let has: bool = c.prepare("select 1 from pragma_table_info('messages') where name = 'took'").map_err(err)?.exists([]).map_err(err)?;
        if !has {
            c.execute_batch("alter table messages add column took integer;").map_err(err)?;
        }
    }
    if (1..=9).contains(&version) {
        // 10판: AI의 말에 그 턴에 막힌 것의 원문. 그 전의 말은 비워 둔다.
        let has: bool = c.prepare("select 1 from pragma_table_info('messages') where name = 'blocked'").map_err(err)?.exists([]).map_err(err)?;
        if !has {
            c.execute_batch("alter table messages add column blocked text;").map_err(err)?;
        }
    }
    if (1..=10).contains(&version) {
        // 11판: AI의 말이 끝나기 전에 끊겼는지. 그 전의 말은 비워 둔다(끊기지 않은 것으로 읽는다).
        let has: bool = c.prepare("select 1 from pragma_table_info('messages') where name = 'cut'").map_err(err)?.exists([]).map_err(err)?;
        if !has {
            c.execute_batch("alter table messages add column cut integer;").map_err(err)?;
        }
    }
    // 8판: 실행 카드의 "계속 허용"(room_allows). 새 표라 위의 SCHEMA가 만든다.
    if (1..=8).contains(&version) {
        // 9판: 대화마다 마지막으로 잰 크기와 대화창 크기(사용량 원그래프와 팀장 자동 교체). 인계 노트(handovers)는 새 표다.
        for col in ["used", "capacity"] {
            let has: bool = c.prepare(&format!("select 1 from pragma_table_info('sessions') where name = '{col}'")).map_err(err)?.exists([]).map_err(err)?;
            if !has {
                c.execute_batch(&format!("alter table sessions add column {col} integer;")).map_err(err)?;
            }
        }
    }
    if (1..=11).contains(&version) {
        // 12판: 대화마다 받은 지시문의 판. 옛 대화는 비워 둔다(다음 턴에 지시문을 다시 붙인다).
        let has: bool = c.prepare("select 1 from pragma_table_info('sessions') where name = 'rules'").map_err(err)?.exists([]).map_err(err)?;
        if !has {
            c.execute_batch("alter table sessions add column rules text;").map_err(err)?;
        }
    }
    // 13판: 앱 전체 설정(settings). 위에서 표를 만든다.
    // 14판: 폴더 없이 대화만 담는 샘플 방.
    let has_kind = c.prepare("select 1 from pragma_table_info('rooms') where name = 'kind'").map_err(err)?.exists([]).map_err(err)?;
    if !has_kind {
        c.execute_batch("alter table rooms add column kind text not null default 'normal';").map_err(err)?;
    }
    // 15판: 방마다의 추천 방식. 그때까지의 방은 비워 두어 저장된 배정, 모델, 추론 수준을 그대로 쓴다.
    // 옛 판의 앱이 이 파일을 열어도 모르는 칸을 읽지 않으므로 그대로 돈다.
    let has_choice = c.prepare("select 1 from pragma_table_info('rooms') where name = 'choice'").map_err(err)?.exists([]).map_err(err)?;
    if !has_choice {
        c.execute_batch("alter table rooms add column choice text;").map_err(err)?;
    }
    // 16판: 확인 카드를 쓴 AI. 그때까지의 카드는 비워 둔다(누가 썼는지 짐작하지 않는다). 옛 판의 앱은 이 칸을 읽지도 적지도 않는다.
    let has_ai = c.prepare("select 1 from pragma_table_info('confirms') where name = 'ai'").map_err(err)?.exists([]).map_err(err)?;
    if !has_ai {
        c.execute_batch("alter table confirms add column ai text;").map_err(err)?;
    }
    c.execute_batch("create unique index if not exists rooms_one_sample on rooms(kind) where kind = 'sample';").map_err(err)?;
    if version != VERSION {
        c.execute_batch(&format!("pragma user_version = {VERSION};")).map_err(err)?;
    }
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
    /// 역할마다의 생각 깊이.
    levels: BTreeMap<String, String>,
    /// 역할마다 사용자가 직접 고른 모델. 없으면 앱의 추천을 쓴다.
    #[serde(default)]
    models: BTreeMap<String, Option<String>>,
    /// 마지막 말. 방 목록의 둘째 줄에 쓴다.
    #[serde(default)]
    last: Option<String>,
    /// 방의 방식. team은 역할을 나눈 팀, solo는 AI 하나와 1:1.
    #[serde(default = "team_mode")]
    mode: String,
    #[serde(default = "normal_kind")]
    kind: String,
    /// 추천 방식과 직접 지정한 항목. 없으면 저장된 배정을 그대로 쓴다.
    #[serde(default)]
    choice: Option<Choice>,
}

/// 방의 추천 방식 (app/src/recommend.ts의 Choice).
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Choice {
    mode: String,
    task: Option<String>,
    seen: Option<String>,
    fixed: BTreeMap<String, Vec<String>>,
}

const CHOICE_MODES: [&str; 4] = ["auto", "fast", "balanced", "best"];
const CHOICE_TASKS: [&str; 18] = [
    "general", "plan", "code", "dev", "bug", "data", "idea", "decision", "chat", "write", "strategy", "fix", "hard", "sort", "translate", "repeat", "tough", "saver",
];

/// 추천 방식이 아는 값으로만 되어 있는지 보고, 저장할 글로 바꾼다.
fn choice_text(choice: Option<&Choice>) -> Result<Option<String>, String> {
    let Some(c) = choice else { return Ok(None) };
    let task = |t: &Option<String>| t.as_deref().is_none_or(|t| CHOICE_TASKS.contains(&t));
    let fixed = c.fixed.iter().all(|(role, items)| ROLES.contains(&role.as_str()) && items.iter().all(|i| ["ai", "model", "level"].contains(&i.as_str())));
    if !CHOICE_MODES.contains(&c.mode.as_str()) || !task(&c.task) || !task(&c.seen) || !fixed {
        return Err("bad_choice".into());
    }
    serde_json::to_string(c).map(Some).map_err(err)
}

fn normal_kind() -> String {
    "normal".into()
}

fn team_mode() -> String {
    "team".into()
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
    /// 붙인 파일. 방의 폴더에서 본 경로다.
    #[serde(default)]
    attachments: Vec<String>,
    /// 답글이면 가리킨 말의 id.
    #[serde(default)]
    reply_to: Option<String>,
    /// AI의 말이면 답하는 데 걸린 초.
    #[serde(default)]
    took: Option<i64>,
    /// AI의 말이면 그 턴에 막힌 도구와 명령, 거부 문구의 원문.
    #[serde(default)]
    blocked: Option<String>,
    /// AI의 말이면 답이 끝나기 전에 끊겼는지.
    #[serde(default)]
    cut: bool,
}

#[tauri::command]
pub fn room_list(db: State<Db>) -> Result<Vec<Room>, String> {
    list_rooms(&db.0.lock().unwrap())
}

fn list_rooms(c: &Connection) -> Result<Vec<Room>, String> {
    let mut st = c
        .prepare(
            "select id, topic, folder, created_at,
               (select body from messages m where m.room_id = r.id order by seq desc limit 1),
               mode, kind, choice
             from rooms r
             -- 최근에 말한 방이 위. 말이 없는 방은 만든 때로 친다.
             order by coalesce((select created_at from messages m where m.room_id = r.id order by seq desc limit 1), r.created_at) desc, r.rowid desc",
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
                levels: BTreeMap::new(),
                models: BTreeMap::new(),
                last: r.get(4)?,
                mode: r.get(5)?,
                kind: r.get(6)?,
                // 읽을 수 없는 값(더 새 판의 앱이 쓴 것)이면 저장된 배정을 그대로 쓴다.
                choice: r.get::<_, Option<String>>(7)?.and_then(|t| serde_json::from_str(&t).ok()),
            })
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)?;
    for room in &mut rooms {
        let mut st = c.prepare("select ai from room_ais where room_id = ?1 order by rowid").map_err(err)?;
        room.ais = st.query_map([&room.id], |r| r.get(0)).map_err(err)?.collect::<Result<_, _>>().map_err(err)?;
        let mut st = c.prepare("select role, ai, level, model from room_roles where room_id = ?1").map_err(err)?;
        let rows: Vec<(String, String, String, Option<String>)> =
            st.query_map([&room.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).map_err(err)?.collect::<Result<_, _>>().map_err(err)?;
        for (role, ai, level, model) in rows {
            room.roles.insert(role.clone(), ai);
            room.levels.insert(role.clone(), level);
            room.models.insert(role, model);
        }
    }
    Ok(rooms)
}

/// 켠 AI, 역할, 생각 깊이가 서로 맞는지 본다. 빈 역할이나 꺼진 AI가 맡은 역할은 받지 않는다.
fn check_team(ais: &[String], roles: &BTreeMap<String, String>, levels: &BTreeMap<String, String>) -> Result<(), String> {
    if ais.is_empty() {
        return Err("no_ai".into());
    }
    if roles.len() != ROLES.len() || !ROLES.iter().all(|r| roles.get(*r).is_some_and(|a| ais.contains(a))) {
        return Err("bad_roles".into());
    }
    if levels.len() != ROLES.len() || !ROLES.iter().all(|r| levels.get(*r).is_some_and(|l| LEVELS.contains(&l.as_str()))) {
        return Err("bad_levels".into());
    }
    Ok(())
}

#[derive(serde::Deserialize)]
struct SampleLine {
    author: String,
    ai: Option<String>,
    role: Option<String>,
    body: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SampleSeed {
    id: String,
    topic: String,
    created_at: String,
    ais: Vec<String>,
    roles: BTreeMap<String, String>,
    levels: BTreeMap<String, String>,
    lines: Vec<SampleLine>,
}

#[tauri::command]
pub fn sample_room_seed(db: State<Db>, seed: SampleSeed) -> Result<String, String> {
    seed_sample(&mut db.0.lock().unwrap(), seed)
}

fn seed_sample(c: &mut Connection, seed: SampleSeed) -> Result<String, String> {
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(err)?;
    if let Some(id) = tx.query_row("select id from rooms where kind = 'sample'", [], |r| r.get(0)).optional().map_err(err)? {
        return Ok(id);
    }
    check_team(&seed.ais, &seed.roles, &seed.levels).map_err(|_| "bad_sample".to_string())?;
    if seed.id.trim().is_empty() || seed.topic.trim().is_empty() || !(1..=8).contains(&seed.lines.len())
        || seed.ais.iter().enumerate().any(|(i, ai)| seed.ais[..i].contains(ai))
        || seed.lines.iter().any(|line| {
            line.body.trim().is_empty() || line.body.chars().count() > 2000 || match line.author.as_str() {
                "user" => false,
                "ai" => !line.ai.as_ref().is_some_and(|ai| seed.ais.contains(ai))
                    || !line.role.as_deref().is_some_and(|role| ROLES.contains(&role)),
                _ => true,
            }
        })
    {
        return Err("bad_sample".into());
    }
    let created_at: Option<String> = tx.query_row("select strftime('%Y-%m-%dT%H:%M:%fZ', ?1)", [&seed.created_at], |r| r.get(0)).map_err(err)?;
    let created_at = created_at.ok_or_else(|| "bad_sample".to_string())?;
    tx.execute(
        "insert into rooms(id, topic, folder, created_at, kind) values (?1, ?2, '', ?3, 'sample')",
        params![seed.id, seed.topic.trim(), created_at],
    ).map_err(err)?;
    for ai in &seed.ais {
        tx.execute("insert into room_ais(room_id, ai) values (?1, ?2)", params![seed.id, ai]).map_err(err)?;
    }
    for (role, ai) in &seed.roles {
        tx.execute("insert into room_roles(room_id, role, ai, level) values (?1, ?2, ?3, ?4)",
            params![seed.id, role, ai, seed.levels[role]]).map_err(err)?;
    }
    for (i, line) in seed.lines.iter().enumerate() {
        let (ai, role) = if line.author == "ai" { (&line.ai, &line.role) } else { (&None, &None) };
        tx.execute(
            "insert into messages(id, room_id, seq, author, ai, role, body, created_at)
             values (lower(hex(randomblob(16))), ?1, ?2, ?3, ?4, ?5, ?6, strftime('%Y-%m-%dT%H:%M:%fZ', ?7, ?8))",
            params![seed.id, i as i64 + 1, line.author, ai, role, line.body, created_at, format!("+{i} seconds")],
        ).map_err(err)?;
    }
    tx.commit().map_err(err)?;
    Ok(seed.id)
}

/// 방을 만든다. 폴더가 없으면 만든다.
#[tauri::command]
pub fn room_create(db: State<Db>, room: Room) -> Result<(), String> {
    if room.kind != "normal" {
        return Err("bad_kind".into());
    }
    if room.topic.trim().is_empty() {
        return Err("empty_topic".into());
    }
    check_team(&room.ais, &room.roles, &room.levels)?;
    // 1:1 방은 AI가 하나다. 추천 방식이 있으면 ais는 쓰도록 허용한 AI이고, 답하는 것은 팀장 자리의 하나다.
    if !(room.mode == "team" || (room.mode == "solo" && (room.ais.len() == 1 || room.choice.is_some()))) {
        return Err("bad_mode".into());
    }
    let choice = choice_text(room.choice.as_ref())?;
    std::fs::create_dir_all(&room.folder).map_err(|e| format!("folder_failed:{e}"))?;
    let mut c = db.0.lock().unwrap();
    let tx = c.transaction().map_err(err)?;
    tx.execute(
        "insert into rooms(id, topic, folder, created_at, mode, choice) values (?1, ?2, ?3, ?4, ?5, ?6)",
        params![room.id, room.topic.trim(), room.folder, room.created_at, room.mode, choice],
    )
    .map_err(err)?;
    for ai in &room.ais {
        tx.execute("insert into room_ais(room_id, ai) values (?1, ?2)", params![room.id, ai]).map_err(err)?;
    }
    for (role, ai) in &room.roles {
        tx.execute(
            "insert into room_roles(room_id, role, ai, level, model) values (?1, ?2, ?3, ?4, ?5)",
            params![room.id, role, ai, room.levels[role], room.models.get(role).cloned().flatten()],
        )
        .map_err(err)?;
    }
    tx.commit().map_err(err)
}

/// 방을 지운다. 대화, 이어가던 대화 id, 확인 카드, 팀 구성이 함께 지워진다.
/// 방의 폴더와 그 안의 파일은 건드리지 않는다. AI가 만든 것을 되돌릴 수 없게 지우지 않으려는 것이다.
#[tauri::command]
pub fn room_delete(db: State<Db>, id: String) -> Result<(), String> {
    delete_room(&mut db.0.lock().unwrap(), &id)
}

fn delete_room(c: &mut Connection, id: &str) -> Result<(), String> {
    let tx = c.transaction().map_err(err)?;
    tx.execute("delete from attachments where message_id in (select id from messages where room_id = ?1)", [&id]).map_err(err)?;
    for table in ["messages", "sessions", "confirms", "room_allows", "handovers", "room_roles", "room_ais"] {
        tx.execute(&format!("delete from {table} where room_id = ?1"), [&id]).map_err(err)?;
    }
    let n = tx.execute("delete from rooms where id = ?1", [&id]).map_err(err)?;
    if n != 1 {
        return Err("no_room".into());
    }
    tx.commit().map_err(err)
}

/// 1:1 방을 팀으로 키운다. 되돌리는 길은 없다.
/// 1:1로 이어가던 대화는 버린다. 팀장은 팀의 지시문으로 새 대화를 시작하고, 앞의 대화는 앱이 글로 건넨다.
#[tauri::command]
pub fn room_to_team(
    db: State<Db>,
    id: String,
    ais: Vec<String>,
    roles: BTreeMap<String, String>,
    levels: BTreeMap<String, String>,
    models: Option<BTreeMap<String, Option<String>>>,
    choice: Option<Choice>,
) -> Result<(), String> {
    to_team(&mut db.0.lock().unwrap(), &id, &ais, &roles, &levels, &models.unwrap_or_default(), choice.as_ref())
}

fn to_team(
    c: &mut Connection,
    id: &str,
    ais: &[String],
    roles: &BTreeMap<String, String>,
    levels: &BTreeMap<String, String>,
    models: &BTreeMap<String, Option<String>>,
    choice: Option<&Choice>,
) -> Result<(), String> {
    let tx = c.transaction().map_err(err)?;
    normal_room_folder(&tx, id)?;
    let n = tx.execute("update rooms set mode = 'team' where id = ?1 and mode = 'solo'", [id]).map_err(err)?;
    if n != 1 {
        return Err("not_solo".into());
    }
    check_team(ais, roles, levels)?;
    tx.execute("delete from sessions where room_id = ?1", [id]).map_err(err)?;
    write_team(&tx, id, ais, roles, levels, models, choice)?;
    tx.commit().map_err(err)
}

#[tauri::command]
pub fn room_set_topic(db: State<Db>, id: String, topic: String) -> Result<(), String> {
    set_topic(&db.0.lock().unwrap(), &id, &topic)
}

fn set_topic(c: &Connection, id: &str, topic: &str) -> Result<(), String> {
    if topic.trim().is_empty() {
        return Err("empty_topic".into());
    }
    let n = c.execute("update rooms set topic = ?1 where id = ?2", params![topic.trim(), id]).map_err(err)?;
    if n == 1 { Ok(()) } else { Err("no_room".into()) }
}

/// 방의 켠 AI, 역할, 생각 깊이를 한꺼번에 바꾼다. AI가 바뀐 역할의 이어가던 대화는 버린다.
#[tauri::command]
pub fn room_team_set(
    db: State<Db>,
    room_id: String,
    ais: Vec<String>,
    roles: BTreeMap<String, String>,
    levels: BTreeMap<String, String>,
    models: Option<BTreeMap<String, Option<String>>>,
    choice: Option<Choice>,
) -> Result<(), String> {
    set_team(&mut db.0.lock().unwrap(), &room_id, &ais, &roles, &levels, &models.unwrap_or_default(), choice.as_ref())
}

fn set_team(
    c: &mut Connection,
    room_id: &str,
    ais: &[String],
    roles: &BTreeMap<String, String>,
    levels: &BTreeMap<String, String>,
    models: &BTreeMap<String, Option<String>>,
    choice: Option<&Choice>,
) -> Result<(), String> {
    let tx = c.transaction().map_err(err)?;
    let folder = normal_room_folder(&tx, room_id)?;
    check_team(ais, roles, levels)?;
    folder.ok_or_else(|| "no_room".to_string())?;
    write_team(&tx, room_id, ais, roles, levels, models, choice)?;
    tx.commit().map_err(err)
}

fn write_team(
    tx: &rusqlite::Transaction<'_>,
    room_id: &str,
    ais: &[String],
    roles: &BTreeMap<String, String>,
    levels: &BTreeMap<String, String>,
    models: &BTreeMap<String, Option<String>>,
    choice: Option<&Choice>,
) -> Result<(), String> {
    tx.execute("update rooms set choice = ?2 where id = ?1", params![room_id, choice_text(choice)?]).map_err(err)?;
    tx.execute("delete from room_ais where room_id = ?1", [room_id]).map_err(err)?;
    for ai in ais {
        tx.execute("insert into room_ais(room_id, ai) values (?1, ?2)", params![room_id, ai]).map_err(err)?;
    }
    for (role, ai) in roles {
        // 그 역할을 다른 AI가 맡던 대화는 이어갈 수 없다.
        tx.execute("delete from sessions where room_id = ?1 and role = ?2 and ai != ?3", params![room_id, role, ai]).map_err(err)?;
        tx.execute(
            "update room_roles set ai = ?3, level = ?4, model = ?5 where room_id = ?1 and role = ?2",
            params![room_id, role, ai, levels[role], models.get(role).cloned().flatten().filter(|m| !m.trim().is_empty())],
        )
        .map_err(err)?;
    }
    Ok(())
}

/// 역할 하나의 AI와 생각 깊이를 바꾼다. 그 역할의 이어가던 대화는 버린다(역할이 바뀌면 새 대화로 시작한다).
#[tauri::command]
pub fn room_role_set(db: State<Db>, room_id: String, role: String, ai: String, level: String) -> Result<(), String> {
    let mut c = db.0.lock().unwrap();
    normal_room_folder(&c, &room_id)?;
    if !ROLES.contains(&role.as_str()) {
        return Err("bad_roles".into());
    }
    if !LEVELS.contains(&level.as_str()) {
        return Err("bad_levels".into());
    }
    let tx = c.transaction().map_err(err)?;
    let on: Option<i64> = tx.query_row("select 1 from room_ais where room_id = ?1 and ai = ?2", params![room_id, ai], |r| r.get(0)).optional().map_err(err)?;
    if on.is_none() {
        return Err("bad_roles".into());
    }
    let before: String = tx.query_row("select ai from room_roles where room_id = ?1 and role = ?2", params![room_id, role], |r| r.get(0)).map_err(err)?;
    tx.execute("update room_roles set ai = ?3, level = ?4 where room_id = ?1 and role = ?2", params![room_id, role, ai, level]).map_err(err)?;
    if before != ai {
        // 고른 모델은 그 AI의 것이다. AI가 바뀌면 추천으로 돌아간다.
        tx.execute("update room_roles set model = null where room_id = ?1 and role = ?2", params![room_id, role]).map_err(err)?;
        tx.execute("delete from sessions where room_id = ?1 and role = ?2", params![room_id, role]).map_err(err)?;
    }
    tx.commit().map_err(err)
}

/// 이어서 대화하기 위한 대화 id.
#[tauri::command]
pub fn session_get(db: State<Db>, room_id: String, ai: String, role: String) -> Result<Option<String>, String> {
    db.0.lock()
        .unwrap()
        .query_row("select session_id from sessions where room_id = ?1 and ai = ?2 and role = ?3", params![room_id, ai, role], |r| r.get(0))
        .optional()
        .map_err(err)
}

/// 그 대화가 받은 지시문의 판. 대화가 없거나 판을 적지 않았으면 `None`.
#[tauri::command]
pub fn session_rules(db: State<Db>, room_id: String, ai: String, role: String) -> Result<Option<String>, String> {
    db.0.lock()
        .unwrap()
        .query_row("select rules from sessions where room_id = ?1 and ai = ?2 and role = ?3", params![room_id, ai, role], |r| r.get::<_, Option<String>>(0))
        .optional()
        .map(Option::flatten)
        .map_err(err)
}

/// 대화 id를 적는다. `None`이면 지운다(다음 말은 새 대화로 시작한다). rules는 그 대화가 받은 지시문의 판.
/// 이어가는 대화의 크기를 적는다. 대화가 없으면 아무 일도 하지 않는다. window를 모르면(제미나이) 비운다.
#[tauri::command]
pub fn session_usage_set(db: State<Db>, room_id: String, ai: String, role: String, used: i64, window: Option<i64>) -> Result<(), String> {
    let c = db.0.lock().unwrap();
    c.execute("update sessions set used = ?4, capacity = ?5 where room_id = ?1 and ai = ?2 and role = ?3", params![room_id, ai, role, used, window]).map(|_| ()).map_err(err)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionUsage {
    pub ai: String,
    pub role: String,
    pub used: Option<i64>,
    pub window: Option<i64>,
}

/// 그 방에서 이어가는 대화들의 크기.
#[tauri::command]
pub fn session_usage_list(db: State<Db>, room_id: String) -> Result<Vec<SessionUsage>, String> {
    let c = db.0.lock().unwrap();
    let mut q = c.prepare("select ai, role, used, capacity from sessions where room_id = ?1").map_err(err)?;
    let v = q
        .query_map([&room_id], |r| Ok(SessionUsage { ai: r.get(0)?, role: r.get(1)?, used: r.get(2)?, window: r.get(3)? }))
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err);
    v
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Handover {
    pub note: String,
    pub created_at: String,
}

#[tauri::command]
pub fn handover_get(db: State<Db>, room_id: String, role: String) -> Result<Option<Handover>, String> {
    let c = db.0.lock().unwrap();
    c.query_row("select note, created_at from handovers where room_id = ?1 and role = ?2", params![room_id, role], |r| Ok(Handover { note: r.get(0)?, created_at: r.get(1)? }))
        .optional()
        .map_err(err)
}

#[tauri::command]
pub fn handover_set(db: State<Db>, room_id: String, role: String, note: String, created_at: String) -> Result<(), String> {
    let c = db.0.lock().unwrap();
    c.execute(
        "insert into handovers(room_id, role, note, created_at) values (?1, ?2, ?3, ?4)
         on conflict(room_id, role) do update set note = excluded.note, created_at = excluded.created_at",
        params![room_id, role, note, created_at],
    )
    .map(|_| ())
    .map_err(err)
}

pub fn setting_get(c: &Connection, key: &str) -> Result<Option<String>, String> {
    c.query_row("select value from settings where key = ?1", [key], |r| r.get(0)).optional().map_err(err)
}

pub fn setting_set(c: &Connection, key: &str, value: Option<&str>) -> Result<(), String> {
    match value {
        Some(value) => c.execute(
            "insert into settings(key, value) values (?1, ?2) on conflict(key) do update set value = excluded.value",
            params![key, value],
        ),
        None => c.execute("delete from settings where key = ?1", [key]),
    }.map(|_| ()).map_err(err)
}

#[derive(Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Allow {
    room_id: String,
    topic: String,
    program: String,
}

fn all_allows(c: &Connection) -> Result<Vec<Allow>, String> {
    let mut q = c.prepare(
        "select r.id, r.topic, a.program from room_allows a join rooms r on r.id = a.room_id
         order by r.created_at desc, r.rowid desc, a.program",
    ).map_err(err)?;
    q.query_map([], |r| Ok(Allow { room_id: r.get(0)?, topic: r.get(1)?, program: r.get(2)? }))
        .map_err(err)?.collect::<Result<Vec<_>, _>>().map_err(err)
}

#[tauri::command]
pub fn allow_list_all(db: State<Db>) -> Result<Vec<Allow>, String> {
    all_allows(&db.0.lock().unwrap())
}

fn remove_allow(c: &Connection, room_id: &str, program: &str) -> Result<(), String> {
    c.execute("delete from room_allows where room_id = ?1 and program = ?2", params![room_id, program])
        .map(|_| ()).map_err(err)
}

#[tauri::command]
pub fn allow_remove(db: State<Db>, room_id: String, program: String) -> Result<(), String> {
    remove_allow(&db.0.lock().unwrap(), &room_id, &program)
}

fn clear_allows(c: &Connection) -> Result<(), String> {
    c.execute("delete from room_allows", []).map(|_| ()).map_err(err)
}

#[tauri::command]
pub fn allow_clear(db: State<Db>) -> Result<(), String> {
    clear_allows(&db.0.lock().unwrap())
}

/// 그 방에서 "계속 허용"한 명령(프로그램 이름).
#[tauri::command]
pub fn allow_list(db: State<Db>, room_id: String) -> Result<Vec<String>, String> {
    let c = db.0.lock().unwrap();
    let mut q = c.prepare("select program from room_allows where room_id = ?1 order by program").map_err(err)?;
    let v = q.query_map([&room_id], |r| r.get(0)).map_err(err)?.collect::<Result<Vec<String>, _>>().map_err(err);
    v
}

#[tauri::command]
pub fn allow_add(db: State<Db>, room_id: String, program: String) -> Result<(), String> {
    let program = program.trim();
    if program.is_empty() {
        return Err("empty_program".into());
    }
    let c = db.0.lock().unwrap();
    c.execute("insert or ignore into room_allows(room_id, program) values (?1, ?2)", params![room_id, program]).map(|_| ()).map_err(err)
}

#[tauri::command]
pub fn session_set(db: State<Db>, room_id: String, ai: String, role: String, session_id: Option<String>, rules: Option<String>) -> Result<(), String> {
    let c = db.0.lock().unwrap();
    match session_id {
        Some(id) => c.execute(
            "insert into sessions(room_id, ai, role, session_id, rules) values (?1, ?2, ?3, ?4, ?5)
             on conflict(room_id, ai, role) do update set session_id = excluded.session_id,
               used = case when sessions.session_id = excluded.session_id then sessions.used end,
               capacity = case when sessions.session_id = excluded.session_id then sessions.capacity end,
               rules = case when excluded.rules is not null then excluded.rules when sessions.session_id = excluded.session_id then sessions.rules end",
            params![room_id, ai, role, id, rules],
        ),
        None => c.execute("delete from sessions where room_id = ?1 and ai = ?2 and role = ?3", params![room_id, ai, role]),
    }
    .map(|_| ())
    .map_err(err)
}

#[tauri::command]
pub fn message_list(db: State<Db>, room_id: String) -> Result<Vec<Message>, String> {
    messages_in_room(&db.0.lock().unwrap(), &room_id)
}

fn messages_in_room(c: &Connection, room_id: &str) -> Result<Vec<Message>, String> {
    let mut st = c
        .prepare("select id, room_id, seq, author, ai, role, body, created_at, reply_to, took, blocked, cut from messages where room_id = ?1 order by seq")
        .map_err(err)?;
    let mut list: Vec<Message> = st
        .query_map([room_id], |r| {
            Ok(Message {
                id: r.get(0)?,
                room_id: r.get(1)?,
                seq: r.get(2)?,
                author: r.get(3)?,
                ai: r.get(4)?,
                role: r.get(5)?,
                body: r.get(6)?,
                created_at: r.get(7)?,
                attachments: vec![],
                reply_to: r.get(8)?,
                took: r.get(9)?,
                blocked: r.get(10)?,
                cut: r.get::<_, Option<bool>>(11)?.unwrap_or(false),
            })
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)?;
    let mut st = c.prepare(
        "select a.message_id, a.path from attachments a
         join messages m on m.id = a.message_id where m.room_id = ?1 order by a.rowid",
    ).map_err(err)?;
    let mut attachments: HashMap<String, Vec<String>> = HashMap::new();
    let rows = st.query_map([room_id], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))).map_err(err)?;
    for row in rows {
        let (id, path) = row.map_err(err)?;
        attachments.entry(id).or_default().push(path);
    }
    for message in &mut list {
        if let Some(paths) = attachments.remove(&message.id) {
            message.attachments = paths;
        }
    }
    Ok(list)
}

/// id가 이 글자로 시작하는 말 하나. 어느 방의 것이든 찾는다. 글에 적은 아이디(앞 여덟 글자)로 말을 찾을 때 쓴다.
#[tauri::command]
pub fn message_find(db: State<Db>, prefix: String) -> Result<Option<Message>, String> {
    if prefix.len() < 8 || !prefix.chars().all(|ch| ch.is_ascii_hexdigit() || ch == '-') {
        return Ok(None);
    }
    let c = db.0.lock().unwrap();
    let found: Option<Message> = c
        .query_row(
            "select id, room_id, seq, author, ai, role, body, created_at, reply_to, took, blocked, cut from messages where id like ?1 || '%' order by rowid limit 1",
            [&prefix],
            |r| {
                Ok(Message {
                    id: r.get(0)?,
                    room_id: r.get(1)?,
                    seq: r.get(2)?,
                    author: r.get(3)?,
                    ai: r.get(4)?,
                    role: r.get(5)?,
                    body: r.get(6)?,
                    created_at: r.get(7)?,
                    attachments: vec![],
                    reply_to: r.get(8)?,
                    took: r.get(9)?,
                    blocked: r.get(10)?,
                    cut: r.get::<_, Option<bool>>(11)?.unwrap_or(false),
                })
            },
        )
        .optional()
        .map_err(err)?;
    let Some(mut m) = found else { return Ok(None) };
    let mut st = c.prepare("select path from attachments where message_id = ?1 order by rowid").map_err(err)?;
    m.attachments = st.query_map([&m.id], |r| r.get(0)).map_err(err)?.collect::<Result<_, _>>().map_err(err)?;
    Ok(Some(m))
}

/// 말 하나를 방의 끝에 붙이고 순번을 돌려준다.
#[tauri::command]
pub fn message_add(db: State<Db>, message: Message) -> Result<i64, String> {
    let mut c = db.0.lock().unwrap();
    let tx = c.transaction().map_err(err)?;
    room_folder(&tx, &message.room_id)?;
    // 답글은 같은 방에 있는 말만 가리킬 수 있다.
    if let Some(to) = &message.reply_to {
        let found: Option<i64> =
            tx.query_row("select 1 from messages where id = ?1 and room_id = ?2", params![to, message.room_id], |r| r.get(0)).optional().map_err(err)?;
        if found.is_none() {
            return Err("no_reply".into());
        }
    }
    let seq: i64 = tx
        .query_row("select coalesce(max(seq), 0) + 1 from messages where room_id = ?1", [&message.room_id], |r| r.get(0))
        .map_err(err)?;
    tx.execute(
        "insert into messages(id, room_id, seq, author, ai, role, body, created_at, reply_to, took, blocked, cut) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![message.id, message.room_id, seq, message.author, message.ai, message.role, message.body, message.created_at, message.reply_to, message.took, message.blocked, message.cut],
    )
    .map_err(err)?;
    for path in &message.attachments {
        tx.execute("insert into attachments(message_id, path) values (?1, ?2)", params![message.id, path]).map_err(err)?;
    }
    tx.commit().map_err(err)?;
    Ok(seq)
}

/// 확인 카드. 되돌리기 어려운 일은 AI에게 권한을 주지 않고, 사용자가 승인하면 앱이 직접 실행한다. (docs/기획서.md 6.5)
#[derive(serde::Serialize, serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Confirm {
    pub id: String,
    pub room_id: String,
    /// delete | export | install | uninstall | publish | pay | run | start | plan
    pub kind: String,
    /// 카드의 제목. AI가 쓴 한 줄.
    pub summary: String,
    /// delete, export는 방의 폴더에서 본 파일 경로(줄마다 하나). 나머지는 승인 뒤 방의 폴더에서 실행할 명령.
    pub detail: String,
    /// pending → (later) → approved → running → done | failed. 승인 없이는 running이 될 수 없다.
    /// 나중에로 둔 카드를 사용자가 삭제하면 dismissed가 된다(목록에서 빠진다).
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub result: Option<String>,
    pub created_at: String,
    #[serde(default)]
    pub decided_at: Option<String>,
    /// 카드를 쓴 AI. 16판 전에 만든 카드는 비어 있다.
    #[serde(default)]
    pub ai: Option<String>,
}

const KINDS: [&str; 11] = ["delete", "export", "install", "uninstall", "publish", "pay", "run", "start", "plan", "halt", "browse"];

fn confirm_row(r: &rusqlite::Row) -> rusqlite::Result<Confirm> {
    Ok(Confirm {
        id: r.get(0)?,
        room_id: r.get(1)?,
        kind: r.get(2)?,
        summary: r.get(3)?,
        detail: r.get(4)?,
        status: r.get(5)?,
        result: r.get(6)?,
        created_at: r.get(7)?,
        decided_at: r.get(8)?,
        ai: r.get(9)?,
    })
}
const CONFIRM_COLS: &str = "id, room_id, kind, summary, detail, status, result, created_at, decided_at, ai";

pub fn confirm_get(c: &Connection, id: &str) -> Result<Confirm, String> {
    c.query_row(&format!("select {CONFIRM_COLS} from confirms where id = ?1"), [id], confirm_row).optional().map_err(err)?.ok_or_else(|| "no_confirm".to_string())
}

/// 카드를 만든다. 항상 대기(pending)로 시작한다. 보낸 쪽이 상태를 정할 수 없다.
#[tauri::command]
pub fn confirm_add(db: State<Db>, confirm: Confirm) -> Result<(), String> {
    add_confirm(&db.0.lock().unwrap(), confirm)
}

fn add_confirm(c: &Connection, confirm: Confirm) -> Result<(), String> {
    if !KINDS.contains(&confirm.kind.as_str()) {
        return Err("bad_kind".into());
    }
    if confirm.summary.trim().is_empty() || confirm.detail.trim().is_empty() {
        return Err("empty_confirm".into());
    }
    // 이미 실행을 마친 일을 묻던 옛 카드는 닫는다. 목록에서는 이미 빠져 있다. 열어 두면 아래에서 새 물음을 막는다.
    c.execute(
        "update confirms set status = 'done', result = '같은 일이 이미 실행됨' where room_id = ?1 and kind = ?2 and detail = ?3 and status in ('pending', 'later')
         and exists (select 1 from confirms d where d.room_id = confirms.room_id and d.kind = confirms.kind and d.detail = confirms.detail and d.status = 'done' and d.decided_at >= confirms.created_at)",
        params![confirm.room_id, confirm.kind, confirm.detail.trim()],
    )
    .map_err(err)?;
    // 같은 일을 묻는 카드가 아직 열려 있으면 또 만들지 않는다. AI가 답을 기다리다 같은 확인을 다시 구하는 일이 있다.
    let open: bool = c
        .prepare("select 1 from confirms where room_id = ?1 and kind = ?2 and detail = ?3 and status in ('pending', 'later', 'approved', 'running')")
        .map_err(err)?
        .exists(params![confirm.room_id, confirm.kind, confirm.detail.trim()])
        .map_err(err)?;
    if open {
        return Ok(());
    }
    c.execute(
        "insert into confirms(id, room_id, kind, summary, detail, status, created_at, ai) values (?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?7)",
        params![confirm.id, confirm.room_id, confirm.kind, confirm.summary.trim(), confirm.detail.trim(), confirm.created_at, confirm.ai],
    )
    .map(|_| ())
    .map_err(err)
}

/// 방의 카드. 끝난 것(done, failed)은 빼고 오래된 것부터.
/// 같은 일을 묻는 다른 카드가 이 카드가 생긴 뒤에 승인돼 실행을 마쳤으면, 이 카드도 뺀다(이미 한 일을 또 묻지 않는다).
#[tauri::command]
pub fn confirm_list(db: State<Db>, room_id: String) -> Result<Vec<Confirm>, String> {
    let c = db.0.lock().unwrap();
    let mut st = c
        .prepare(&format!(
            "select {CONFIRM_COLS} from confirms c where room_id = ?1 and status in ('pending', 'later', 'approved', 'running')
             and not (status in ('pending', 'later') and exists (
               select 1 from confirms d where d.room_id = c.room_id and d.kind = c.kind and d.detail = c.detail and d.status = 'done' and d.decided_at >= c.created_at))
             order by created_at, rowid"
        ))
        .map_err(err)?;
    st.query_map([&room_id], confirm_row).map_err(err)?.collect::<Result<_, _>>().map_err(err)
}

/// 사용자의 결정. approve가 아니면 나중에(later)로 둔다. 대기나 나중에인 카드만 바꿀 수 있다.
#[tauri::command]
pub fn confirm_decide(db: State<Db>, id: String, approve: bool, at: String) -> Result<(), String> {
    let n = db
        .0
        .lock()
        .unwrap()
        .execute(
            // 승인했지만 아직 돌지 않은 실행 카드(작업 줄에서 기다리다 버려진 것)는 나중에로 돌릴 수 있다.
            "update confirms set status = ?2, decided_at = ?3 where id = ?1 and (status in ('pending', 'later') or (status = 'approved' and ?2 = 'later'))",
            params![id, if approve { "approved" } else { "later" }, at],
        )
        .map_err(err)?;
    if n == 1 { Ok(()) } else { Err("not_pending".into()) }
}

/// 나중에로 둔 카드를 삭제한다. 실행하지 않고 목록에서 뺀다. 같은 일을 AI가 다시 물으면 새 카드가 생긴다.
#[tauri::command]
pub fn confirm_dismiss(db: State<Db>, id: String, at: String) -> Result<(), String> {
    let n = db
        .0
        .lock()
        .unwrap()
        .execute("update confirms set status = 'dismissed', decided_at = ?2 where id = ?1 and status = 'later'", params![id, at])
        .map_err(err)?;
    if n == 1 { Ok(()) } else { Err("not_later".into()) }
}

/// 실행을 시작한다. 승인된 카드만 넘어간다. 한 번 넘어가면 다시 실행할 수 없다.
pub fn confirm_begin(c: &Connection, id: &str) -> Result<Confirm, String> {
    let mut card = confirm_get(c, id).map_err(|e| if e == "no_confirm" { "not_approved".into() } else { e })?;
    room_folder(c, &card.room_id)?;
    let n = c.execute("update confirms set status = 'running' where id = ?1 and status = 'approved'", [id]).map_err(err)?;
    if n != 1 {
        return Err("not_approved".into());
    }
    card.status = "running".into();
    Ok(card)
}

/// 실행이 끝났다고 적는다.
#[tauri::command]
pub fn confirm_finish(db: State<Db>, id: String, ok: bool, result: String) -> Result<(), String> {
    let n = db
        .0
        .lock()
        .unwrap()
        .execute("update confirms set status = ?2, result = ?3 where id = ?1 and status = 'running'", params![id, if ok { "done" } else { "failed" }, result])
        .map_err(err)?;
    if n == 1 { Ok(()) } else { Err("not_running".into()) }
}

fn normal_room_folder(c: &Connection, room_id: &str) -> Result<Option<String>, String> {
    let room = c.query_row("select kind, folder from rooms where id = ?1", [room_id], |r| {
        Ok((r.get::<_, String>(0)?, r.get(1)?))
    }).optional().map_err(err)?;
    match room {
        Some((kind, _)) if kind == "sample" => Err("sample_room".into()),
        _ => Ok(room.map(|(_, folder)| folder)),
    }
}

pub fn room_folder(c: &Connection, room_id: &str) -> Result<String, String> {
    normal_room_folder(c, room_id)?.ok_or_else(|| "no_room".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn choice(mode: &str) -> Choice {
        Choice { mode: mode.into(), task: Some("code".into()), seen: None, fixed: BTreeMap::from([("build".into(), vec!["ai".into(), "model".into()])]) }
    }

    #[test]
    fn choice_round_trips_and_older_rooms_have_none() {
        let mut c = open(":memory:".as_ref()).unwrap();
        c.execute_batch(
            "insert into rooms(id, topic, folder, created_at) values ('r', 't', '/tmp/r', '');
             insert into room_ais values ('r', 'claude');",
        ).unwrap();
        for role in ROLES {
            c.execute("insert into room_roles values ('r', ?1, 'claude', 'low', null)", [role]).unwrap();
        }
        assert_eq!(list_rooms(&c).unwrap()[0].choice, None);
        let team = |c: &Connection| {
            let r = list_rooms(c).unwrap().remove(0);
            (r.ais, r.roles, r.levels, r.models)
        };
        let (ais, roles, levels, models) = team(&c);
        let write = |c: &mut Connection, choice: Option<&Choice>| {
            let tx = c.transaction().unwrap();
            write_team(&tx, "r", &ais, &roles, &levels, &models, choice)?;
            tx.commit().map_err(err)
        };
        write(&mut c, Some(&choice("best"))).unwrap();
        assert_eq!(list_rooms(&c).unwrap()[0].choice, Some(choice("best")));
        assert_eq!(team(&c), (ais.clone(), roles.clone(), levels.clone(), models.clone()));
        let mut bad = choice("best");
        bad.fixed.insert("lead".into(), vec!["price".into()]);
        assert_eq!(write(&mut c, Some(&bad)).unwrap_err(), "bad_choice");
        assert_eq!(list_rooms(&c).unwrap()[0].choice, Some(choice("best")));
        // 화면이 보내는 모양 그대로 읽는다.
        let sent: Choice = serde_json::from_str(r#"{"mode":"best","task":"code","seen":null,"fixed":{"build":["ai","model"]}}"#).unwrap();
        assert_eq!(sent, choice("best"));
        // 더 새 판이 쓴 모르는 값은 없는 것으로 읽는다.
        c.execute("update rooms set choice = '{\"mode\":1}'", []).unwrap();
        assert_eq!(list_rooms(&c).unwrap()[0].choice, None);
        write(&mut c, None).unwrap();
        assert_eq!(c.query_row("select choice from rooms", [], |r| r.get::<_, Option<String>>(0)).unwrap(), None);
    }

    #[test]
    fn set_team_rejects_bad_team_without_touching_room() {
        let mut c = open(":memory:".as_ref()).unwrap();
        c.execute_batch(
            "insert into rooms(id, topic, folder, created_at) values ('r', 't', '/tmp/r', '');
             insert into room_ais values ('r', 'claude'), ('r', 'codex');
             insert into sessions(room_id, ai, role, session_id) values ('r', 'claude', 'lead', 'old');",
        ).unwrap();
        for role in ROLES {
            c.execute("insert into room_roles values ('r', ?1, 'claude', 'low', 'old-model')", [role]).unwrap();
        }
        let state = |c: &Connection| {
            let r = list_rooms(c).unwrap().remove(0);
            let session: Option<String> = c.query_row("select session_id from sessions", [], |r| r.get(0)).optional().unwrap();
            (r.ais, r.roles, r.levels, r.models, r.choice, session)
        };
        let before = state(&c);
        let ais = |list: &[&str]| list.iter().map(|a| a.to_string()).collect::<Vec<_>>();
        let all = |value: &str| ROLES.into_iter().map(|role| (role.to_string(), value.to_string())).collect::<BTreeMap<_, _>>();
        let none = BTreeMap::new();
        for (on, roles, levels, mode, error) in [
            (ais(&[]), all("codex"), all("high"), "auto", "no_ai"),
            (ais(&["claude"]), all("codex"), all("high"), "auto", "bad_roles"),
            (ais(&["codex"]), none.clone(), all("high"), "auto", "bad_roles"),
            (ais(&["codex"]), all("codex"), all("ultra"), "auto", "bad_levels"),
            (ais(&["codex"]), all("codex"), all("high"), "strong", "bad_choice"),
            (ais(&["codex", "codex"]), all("codex"), all("high"), "auto", "UNIQUE constraint failed"),
        ] {
            let got = set_team(&mut c, "r", &on, &roles, &levels, &BTreeMap::new(), Some(&choice(mode))).unwrap_err();
            assert!(got.contains(error), "{got} / {error}");
            assert_eq!(state(&c), before);
        }
        assert_eq!(set_team(&mut c, "none", &ais(&["codex"]), &all("codex"), &all("high"), &BTreeMap::new(), None).unwrap_err(), "no_room");
        set_team(&mut c, "r", &ais(&["codex"]), &all("codex"), &all("high"), &BTreeMap::new(), None).unwrap();
        assert_eq!(state(&c).5, None);
    }

    #[test]
    fn to_team_rolls_back_failed_team_write_and_can_retry() {
        let mut c = open(":memory:".as_ref()).unwrap();
        c.execute_batch(
            "insert into rooms(id, topic, folder, created_at, mode) values ('r', 't', '/tmp/r', '', 'solo');
             insert into room_ais values ('r', 'claude');
             insert into sessions(room_id, ai, role, session_id) values ('r', 'claude', 'lead', 'old');
             create temp trigger fail_team_write before update on room_roles
             when new.role = 'review' and exists (
                 select 1 from room_roles where room_id = new.room_id and role = 'build' and ai = 'codex'
             ) begin
                 select raise(abort, 'team write failed');
             end;",
        ).unwrap();
        for role in ROLES {
            c.execute("insert into room_roles values ('r', ?1, 'claude', 'low', 'old-model')", [role]).unwrap();
        }
        let ais = vec!["codex".into()];
        let roles = ROLES.into_iter().map(|role| (role.into(), "codex".into())).collect();
        let levels = ROLES.into_iter().map(|role| (role.into(), "high".into())).collect();
        let models = ROLES.into_iter().map(|role| (role.into(), Some("new-model".into()))).collect();
        let state = |c: &Connection| {
            c.query_row(
                "select mode || coalesce(':' || json_extract(choice, '$.mode'), ''), (select session_id from sessions), (select ai from room_ais),
                        (select count(*) from room_roles where ai = 'claude' and level = 'low' and model = 'old-model'),
                        (select count(*) from room_roles where ai = 'codex' and level = 'high' and model = 'new-model')
                 from rooms where id = 'r'", [],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?, r.get::<_, i64>(4)?)),
            ).unwrap()
        };
        let choice = choice("auto");
        assert!(to_team(&mut c, "r", &ais, &roles, &levels, &models, Some(&choice)).unwrap_err().contains("team write failed"));
        assert_eq!(state(&c), ("solo".into(), Some("old".into()), "claude".into(), 4, 0));

        c.execute_batch("drop trigger fail_team_write").unwrap();
        // 모르는 추천 방식도 아무것도 바꾸지 않고 거절한다.
        assert_eq!(to_team(&mut c, "r", &ais, &roles, &levels, &models, Some(&self::choice("strong"))).unwrap_err(), "bad_choice");
        assert_eq!(state(&c), ("solo".into(), Some("old".into()), "claude".into(), 4, 0));
        to_team(&mut c, "r", &ais, &roles, &levels, &models, Some(&choice)).unwrap();
        assert_eq!(state(&c), ("team:auto".into(), None, "codex".into(), 0, 4));
    }

    #[test]
    fn database_pragmas_and_indexes() {
        struct TempDir(std::path::PathBuf);
        impl Drop for TempDir {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }

        let dir = std::env::temp_dir().join(format!("office-pragmas-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let dir = TempDir(dir);
        let path = dir.0.join("office.db");
        let c = open(&path).unwrap();
        assert_eq!(c.pragma_query_value(None, "journal_mode", |r| r.get::<_, String>(0)).unwrap(), "wal");
        for (pragma, expected) in [
            ("foreign_keys", 1), ("synchronous", 1), ("busy_timeout", 5000),
            ("cache_size", -16000), ("temp_store", 2), ("user_version", VERSION),
        ] {
            assert_eq!(c.pragma_query_value(None, pragma, |r| r.get::<_, i64>(0)).unwrap(), expected, "{pragma}");
        }
        drop(c);
        let c = open(&path).unwrap();
        for (index, col) in [("attachments_message", "message_id"), ("confirms_room", "room_id")] {
            assert_eq!(c.query_row("select name from pragma_index_info(?1)", [index], |r| r.get::<_, String>(0)).unwrap(), col);
        }
    }

    #[test]
    fn messages_in_room_keep_attachment_order() {
        let c = open(std::path::Path::new(":memory:")).unwrap();
        c.execute_batch(
            "insert into rooms(id, topic, folder, created_at) values
               ('r', '대화', '', '2026-12-10'), ('other', '다른 대화', '', '2026-12-10');
             insert into messages(id, room_id, seq, author, body, created_at, cut) values
               ('second', 'r', 2, 'ai', '둘째', '2026-12-10', 1),
               ('first', 'r', 1, 'user', '첫째', '2026-12-10', null),
               ('third', 'r', 3, 'app', '셋째', '2026-12-10', null),
               ('elsewhere', 'other', 1, 'user', '다른 방', '2026-12-10', null);
             insert into attachments(message_id, path) values
               ('first', 'z.txt'), ('second', 'q.txt'), ('elsewhere', 'private.txt'),
               ('first', 'a.txt'), ('second', 'b.txt'), ('first', 'z.txt');",
        ).unwrap();
        let messages = messages_in_room(&c, "r").unwrap();
        let attached: Vec<_> = messages.iter().map(|m| {
            (m.seq, m.id.as_str(), m.cut, m.attachments.iter().map(String::as_str).collect::<Vec<_>>())
        }).collect();
        assert_eq!(attached, [
            (1, "first", false, vec!["z.txt", "a.txt", "z.txt"]),
            (2, "second", true, vec!["q.txt", "b.txt"]),
            (3, "third", false, vec![]),
        ]);
        assert!(messages_in_room(&c, "missing").unwrap().is_empty());
    }

    #[test]
    fn read_1500_messages_with_attachments() {
        let mut c = open(std::path::Path::new(":memory:")).unwrap();
        let tx = c.transaction().unwrap();
        tx.execute("insert into rooms(id, topic, folder, created_at) values ('r', '긴 대화', '', '2026-12-10')", []).unwrap();
        let body = "대화 내용을 정리했습니다. ".repeat(60);
        let mut insert = tx.prepare(
            "insert into messages(id, room_id, seq, author, body, created_at) values (?1, 'r', ?2, ?3, ?4, '2026-12-10')",
        ).unwrap();
        let mut attach = tx.prepare("insert into attachments(message_id, path) values (?1, 'report.txt'), (?1, 'image.png')").unwrap();
        for seq in 1..=1500 {
            let id = format!("m{seq}");
            let author = if seq % 2 == 0 { "ai" } else { "user" };
            insert.execute(params![id, seq, author, if seq % 2 == 0 { &body } else { "질문" }]).unwrap();
            if seq % 3 == 0 {
                attach.execute([id]).unwrap();
            }
        }
        drop((insert, attach));
        tx.commit().unwrap();

        let mut elapsed = Vec::new();
        for _ in 0..11 {
            let start = std::time::Instant::now();
            let messages = messages_in_room(&c, "r").unwrap();
            elapsed.push(start.elapsed());
            assert_eq!(messages.len(), 1500);
            for (i, m) in messages.iter().enumerate() {
                assert_eq!(m.seq, (i + 1) as i64);
                if m.seq % 3 == 0 {
                    assert_eq!(m.attachments, ["report.txt", "image.png"]);
                } else {
                    assert!(m.attachments.is_empty());
                }
            }
        }
        elapsed.sort_unstable();
        println!("SQLite 1500 messages / 1000 attachments: median {:?} (11 reads)", elapsed[5]);
    }

    fn sample_seed(id: &str) -> SampleSeed {
        SampleSeed {
            id: id.into(),
            topic: "시작 가이드".into(),
            created_at: "2026-12-10T23:59:58.123Z".into(),
            ais: vec!["claude".into()],
            roles: ROLES.into_iter().map(|role| (role.into(), "claude".into())).collect(),
            levels: ROLES.into_iter().map(|role| (role.into(), "high".into())).collect(),
            lines: (0..5).map(|_| SampleLine {
                author: "ai".into(), ai: Some("claude".into()), role: Some("lead".into()), body: "안녕하세요.".into(),
            }).collect(),
        }
    }

    #[test]
    fn older_rooms_keep_normal_kind() {
        let path = std::env::temp_dir().join(format!("office-room-kind-test-{}.db", std::process::id()));
        {
            let c = Connection::open(&path).unwrap();
            c.execute_batch(
                "create table rooms (id text primary key, topic text not null, folder text not null,
                   created_at text not null, mode text not null default 'team');
                 insert into rooms(id, topic, folder, created_at) values
                   ('r1', '팀', '/tmp/r1', '2026-12-10'), ('r2', '1:1', '/tmp/r2', '2026-12-10');
                 update rooms set mode = 'solo' where id = 'r2';
                 pragma user_version = 13;",
            ).unwrap();
        }
        let c = open(&path).unwrap();
        assert_eq!(c.query_row("pragma user_version", [], |r| r.get::<_, i64>(0)).unwrap(), VERSION);
        assert_eq!(c.query_row("select count(*) from rooms where kind = 'normal'", [], |r| r.get::<_, i64>(0)).unwrap(), 2);
        // 15판: 예전 방의 추천 방식은 비어 있다. 저장된 배정을 그대로 쓴다.
        assert_eq!(c.query_row("select count(*) from rooms where choice is null", [], |r| r.get::<_, i64>(0)).unwrap(), 2);
        drop(c);
        std::fs::remove_file(path).unwrap();
    }

    /// 15판의 자료를 열면 카드에 쓴 AI의 칸이 더해진다. 옛 카드는 비어 있고, 방의 배정과 추천 방식, 카드의 상태는 그대로다.
    #[test]
    fn older_confirms_keep_unknown_author() {
        let path = std::env::temp_dir().join(format!("office-confirm-author-test-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let old_insert = "insert into confirms(id, room_id, kind, summary, detail, status, created_at) values";
        {
            let c = open(&path).unwrap();
            c.execute_batch(&format!(
                "alter table confirms drop column ai;
                 insert into rooms(id, topic, folder, created_at, choice) values ('r', '방', '/tmp/r', '2026-12-20', '{{\"mode\":\"auto\"}}');
                 insert into room_roles(room_id, role, ai, level) values ('r', 'lead', 'codex', 'high');
                 {old_insert} ('old', 'r', 'run', '돌릴까요?', 'npm test', 'later', '2026-12-20');
                 pragma user_version = 15;"
            )).unwrap();
        }
        // 두 번 열어도 같다.
        drop(open(&path).unwrap());
        let c = open(&path).unwrap();
        assert_eq!(c.query_row("pragma user_version", [], |r| r.get::<_, i64>(0)).unwrap(), VERSION);
        let old = confirm_get(&c, "old").unwrap();
        assert_eq!((old.status.as_str(), old.detail.as_str(), old.ai), ("later", "npm test", None));
        assert_eq!(c.query_row("select choice from rooms", [], |r| r.get::<_, String>(0)).unwrap(), "{\"mode\":\"auto\"}");
        assert_eq!(c.query_row("select ai from room_roles where role = 'lead'", [], |r| r.get::<_, String>(0)).unwrap(), "codex");
        // 화면이 보낸 카드는 쓴 AI와 함께 남고, 다시 켜도 읽힌다. 쓴 AI가 없는 카드도 받는다.
        let card = |json: &str| serde_json::from_str::<Confirm>(json).unwrap();
        add_confirm(&c, card(r#"{"id":"new","roomId":"r","kind":"run","summary":"돌릴까요?","detail":"make","createdAt":"2026-12-23","ai":"codex"}"#)).unwrap();
        add_confirm(&c, card(r#"{"id":"none","roomId":"r","kind":"run","summary":"돌릴까요?","detail":"make all","createdAt":"2026-12-23"}"#)).unwrap();
        // 같은 일을 다른 AI가 또 물어도 남는 카드는 먼저 쓴 것이다.
        add_confirm(&c, card(r#"{"id":"again","roomId":"r","kind":"run","summary":"또?","detail":"make","createdAt":"2026-12-23","ai":"claude"}"#)).unwrap();
        drop(c);
        let c = open(&path).unwrap();
        assert_eq!(confirm_get(&c, "new").unwrap().ai.as_deref(), Some("codex"));
        assert_eq!(confirm_get(&c, "none").unwrap().ai, None);
        assert!(confirm_get(&c, "again").is_err());
        // 옛 판의 앱처럼 이 칸을 모르고 적어도 받는다.
        c.execute(&format!("{old_insert} ('back', 'r', 'run', '돌릴까요?', 'ls', 'pending', '2026-12-23')"), []).unwrap();
        assert_eq!(confirm_get(&c, "back").unwrap().ai, None);
        drop(c);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn sample_seed_is_idempotent() {
        let mut c = open(":memory:".as_ref()).unwrap();
        assert_eq!(seed_sample(&mut c, sample_seed("first")).unwrap(), "first");
        assert_eq!(seed_sample(&mut c, sample_seed("second")).unwrap(), "first");
        assert_eq!(c.query_row("select count(*) from rooms", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
        assert_eq!(c.query_row("select folder from rooms where kind = 'sample'", [], |r| r.get::<_, String>(0)).unwrap(), "");
        let mut st = c.prepare("select seq, created_at from messages order by seq").unwrap();
        let rows: Vec<(i64, String)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().collect::<Result<_, _>>().unwrap();
        assert_eq!(rows.iter().map(|(seq, _)| *seq).collect::<Vec<_>>(), [1, 2, 3, 4, 5]);
        assert_eq!(rows[0].1, "2026-12-10T23:59:58.123Z");
        assert_eq!(rows[4].1, "2026-12-11T00:00:02.123Z");
        assert!(c.execute("insert into rooms(id, topic, folder, created_at, kind) values ('second', 't', '', '', 'sample')", []).is_err());
    }

    #[test]
    fn sample_seed_leaves_base_and_working_folders_alone() {
        let root = std::env::temp_dir().join(format!("office-sample-test-{}", std::process::id()));
        let base = root.join("한글 계정/Documents/agent_office");
        std::fs::create_dir_all(&base).unwrap();
        let entries = |p: &std::path::Path| {
            let mut names: Vec<_> = std::fs::read_dir(p).unwrap().map(|e| e.unwrap().file_name()).collect();
            names.sort();
            names
        };
        let cwd = std::env::current_dir().unwrap();
        let before = entries(&cwd);
        let mut c = open(":memory:".as_ref()).unwrap();
        setting_set(&c, "base_folder", base.to_str()).unwrap();
        seed_sample(&mut c, sample_seed("first")).unwrap();
        assert!(entries(&base).is_empty());
        delete_room(&mut c, "first").unwrap();
        let missing = base.join("없는 폴더");
        setting_set(&c, "base_folder", missing.to_str()).unwrap();
        seed_sample(&mut c, sample_seed("second")).unwrap();
        assert!(entries(&base).is_empty());
        assert_eq!(entries(&cwd), before);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn sample_seed_rejects_bad_input() {
        let mut c = open(":memory:".as_ref()).unwrap();
        let changes: [fn(&mut SampleSeed); 10] = [
            |s| s.lines.clear(),
            |s| s.lines.resize_with(9, || sample_seed("extra").lines.remove(0)),
            |s| s.lines[0].author = "app".into(),
            |s| s.lines[0].ai = Some("codex".into()),
            |s| s.lines[0].role = Some("other".into()),
            |s| s.lines[0].body = " ".into(),
            |s| s.lines[0].body = "한".repeat(2001),
            |s| s.topic = " ".into(),
            |s| s.roles.clear(),
            |s| s.levels.clear(),
        ];
        for change in changes {
            let mut seed = sample_seed("bad");
            change(&mut seed);
            assert_eq!(seed_sample(&mut c, seed), Err("bad_sample".into()));
        }
        assert_eq!(c.query_row("select count(*) from rooms", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
    }

    #[test]
    fn sample_room_is_locked_but_can_be_renamed_deleted_and_reseeded() {
        let mut c = open(":memory:".as_ref()).unwrap();
        seed_sample(&mut c, sample_seed("first")).unwrap();
        // 쓰는 명령은 모두 이 검사 또는 room_folder를 거친다.
        assert_eq!(normal_room_folder(&c, "first"), Err("sample_room".into()));
        assert_eq!(room_folder(&c, "first"), Err("sample_room".into()));
        c.execute("insert into confirms(id, room_id, kind, summary, detail, status, created_at)
                   values ('card', 'first', 'run', '실행', 'echo ok', 'approved', '')", []).unwrap();
        assert_eq!(confirm_begin(&c, "card").err().as_deref(), Some("sample_room"));
        assert_eq!(confirm_get(&c, "card").unwrap().status, "approved");
        set_topic(&c, "first", "새 이름").unwrap();
        assert_eq!(c.query_row("select topic from rooms where id = 'first'", [], |r| r.get::<_, String>(0)).unwrap(), "새 이름");
        delete_room(&mut c, "first").unwrap();
        assert_eq!(room_folder(&c, "first"), Err("no_room".into()));
        assert_eq!(seed_sample(&mut c, sample_seed("second")).unwrap(), "second");
    }

    #[test]
    fn settings_migrate_and_allows_can_be_revoked() {
        let path = std::env::temp_dir().join(format!("office-settings-test-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let c = open(&path).unwrap();
            c.execute_batch(
                "drop table settings;
                 insert into rooms(id, topic, folder, created_at) values
                   ('older', '앞 방', '/tmp/older', '2026-12-01'), ('newer', '뒤 방', '/tmp/newer', '2026-12-02');
                 insert into room_allows values ('older', 'git'), ('newer', 'npm'), ('newer', 'git');
                 pragma user_version = 12;",
            ).unwrap();
        }
        let c = open(&path).unwrap();
        assert_eq!(c.query_row("pragma user_version", [], |r| r.get::<_, i64>(0)).unwrap(), VERSION);
        assert_eq!(setting_get(&c, "base_folder").unwrap(), None);
        setting_set(&c, "base_folder", Some("/tmp/first")).unwrap();
        setting_set(&c, "base_folder", Some("/tmp/next")).unwrap();
        assert_eq!(setting_get(&c, "base_folder").unwrap().as_deref(), Some("/tmp/next"));
        setting_set(&c, "base_folder", None).unwrap();
        assert_eq!(setting_get(&c, "base_folder").unwrap(), None);
        let rows = all_allows(&c).unwrap();
        assert_eq!(rows.iter().map(|r| (r.room_id.as_str(), r.topic.as_str(), r.program.as_str())).collect::<Vec<_>>(),
            vec![("newer", "뒤 방", "git"), ("newer", "뒤 방", "npm"), ("older", "앞 방", "git")]);
        remove_allow(&c, "newer", "git").unwrap();
        remove_allow(&c, "newer", "git").unwrap();
        assert_eq!(all_allows(&c).unwrap(), rows[1..]);
        clear_allows(&c).unwrap();
        assert!(all_allows(&c).unwrap().is_empty());
        drop(c);
        std::fs::remove_file(&path).unwrap();
    }

    /// 10판의 자료(끊김 칸이 없다)를 열면 칸이 더해지고, 그 전의 말은 끊기지 않은 것으로 읽힌다. 옛 판의 앱이 다시 열어도 자료는 그대로다.
    #[test]
    fn older_db_gets_the_cut_column() {
        let path = std::env::temp_dir().join(format!("office-store-test-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let c = open(&path).unwrap();
            c.execute_batch(
                "insert into rooms(id, topic, folder, created_at) values ('r', 't', '/tmp/r', '2026-12-01T00:00:00Z');
                 alter table messages drop column cut;
                 insert into messages(id, room_id, seq, author, body, created_at) values ('m1', 'r', 1, 'ai', '앞의 말', '2026-12-01T00:00:00Z');
                 pragma user_version = 10;",
            )
            .unwrap();
        }
        let c = open(&path).unwrap();
        let version: i64 = c.query_row("pragma user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(version, VERSION);
        let cut: Option<bool> = c.query_row("select cut from messages where id = 'm1'", [], |r| r.get(0)).unwrap();
        assert_eq!(cut.unwrap_or(false), false);
        c.execute("insert into messages(id, room_id, seq, author, body, created_at, cut) values ('m2', 'r', 2, 'ai', '끊긴 말', '2026-12-01T00:00:01Z', ?1)", [true]).unwrap();
        let cut: Option<bool> = c.query_row("select cut from messages where id = 'm2'", [], |r| r.get(0)).unwrap();
        assert_eq!(cut, Some(true));
        drop(c);
        // 다시 열어도(칸이 이미 있다) 그대로다.
        let c = open(&path).unwrap();
        let n: i64 = c.query_row("select count(*) from messages", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 2);
        drop(c);
        let _ = std::fs::remove_file(&path);
    }
}
