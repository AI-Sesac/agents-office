//! 코덱스 대화 하나에 stdio 서버를 하나 띄운다. 다음 요청은 저장된 thread로 이어간다.
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::{BufRead, Write},
    path::Path,
};

#[derive(Deserialize)]
pub struct Turn {
    write: bool,
    resume: Option<String>,
    model: Option<String>,
    level: String,
    images: Vec<String>,
    instructions: String,
}

fn send(out: &mut impl Write, body: Value) -> Result<(), String> {
    writeln!(out, "{body}")
        .and_then(|_| out.flush())
        .map_err(|e| e.to_string())
}

/// `office_read`의 답. 경로가 하나면 결과만 준다. `more`가 있으면 경로별 상태를 맨 앞에 모으고 결과를 나눠 붙인다.
/// 코덱스가 긴 출력을 줄여도 읽지 못한 경로가 먼저 보이게 한다.
fn read_reply(root: &Path, args: &Value) -> Value {
    let reply = |success: bool, texts: Vec<String>| {
        let items = texts
            .into_iter()
            .map(|text| json!({"type":"inputText","text":text}))
            .collect::<Vec<_>>();
        json!({"success":success,"contentItems":items})
    };
    let one = |path: &str| crate::codex_patch::read(root, path).ok_or("Cannot read this path");
    let more = match &args["more"] {
        Value::Null => &[][..],
        Value::Array(more) if more.len() <= 3 => more,
        _ => {
            return reply(
                false,
                vec!["Invalid request. Nothing was read. more takes up to 3 paths".into()],
            );
        }
    };
    if more.is_empty() {
        let text = args["path"]
            .as_str()
            .ok_or("Cannot read this path")
            .and_then(one);
        return reply(text.is_ok(), vec![text.unwrap_or_else(str::to_owned)]);
    }
    let paths = std::iter::once(&args["path"])
        .chain(more)
        .map(Value::as_str);
    let Some(paths) = paths.collect::<Option<Vec<_>>>() else {
        return reply(
            false,
            vec!["Invalid request. Nothing was read. Every path must be a string".into()],
        );
    };
    let (mut left, mut success) = (crate::codex_patch::MAX_BYTES, true);
    let (mut status, mut texts) = (vec![], vec![]);
    for (i, path) in paths.iter().enumerate() {
        let name = format!("[{}/{} {}]", i + 1, paths.len(), json!(path));
        let result = one(path).and_then(|text| {
            left = left
                .checked_sub(text.len())
                .ok_or("Not read. Over 1 MiB combined. Read this path alone")?;
            Ok(text)
        });
        match result {
            Ok(text) => {
                status.push(format!("{name} {} bytes", text.len()));
                texts.push(format!("{name}\n{text}"));
            }
            Err(error) => {
                success = false;
                status.push(format!("{name} ERROR: {error}"));
                texts.push(format!("{name} ERROR: {error}"));
            }
        }
    }
    texts.insert(0, status.join("\n"));
    reply(success, texts)
}

// 명령은 여기서 실행하지 않는다. 다른 카드나 터미널 키를 끼워 넣을 수 없는 한 줄만 넘긴다.
fn request_card(tool: &str, args: &Value) -> Option<String> {
    let field = |key: &str| {
        args[key].as_str().map(str::trim).filter(|s| {
            !s.is_empty()
                && s.len() <= 2000
                && !s.contains(['<', '>'])
                && !s.chars().any(char::is_control)
        })
    };
    let summary = field("summary")?;
    if summary.contains('"') {
        return None;
    }
    let (kind, body) = match tool {
        "office_request_run" => {
            let cmd = field("command")?;
            let program = cmd.split_whitespace().next()?.to_ascii_lowercase();
            if matches!(
                program.as_str(),
                "printf" | "echo" | "write-output" | "write-host"
            ) {
                return None;
            }
            ("run", cmd.to_owned())
        }
        "office_request_delete" => {
            let paths = args["paths"]
                .as_array()
                .filter(|v| !v.is_empty() && v.len() <= 100)?;
            let mut names = Vec::new();
            for path in paths {
                let name = path.as_str()?;
                if name.is_empty()
                    || name.len() > 2000
                    || name.trim() != name
                    || name.contains(['<', '>'])
                    || name.chars().any(char::is_control)
                    || Path::new(name)
                        .components()
                        .any(|c| !matches!(c, std::path::Component::Normal(_)))
                {
                    return None;
                }
                names.push(name);
            }
            ("delete", names.join("\n"))
        }
        _ => return None,
    };
    Some(format!(
        r#"<confirm kind="{kind}" summary="{summary}">{body}</confirm>"#
    ))
}

fn decision(
    method: &str,
    params: &Value,
    changes: Option<Value>,
    folder: &Path,
    write: bool,
) -> Result<Value, String> {
    Ok(match method {
        "item/fileChange/requestApproval" => {
            let allow = write
                && params["grantRoot"].is_null()
                && changes.is_some_and(|c| crate::codex_patch::allow(folder, &c));
            json!({"decision": if allow {"accept"} else {"decline"}})
        }
        "item/commandExecution/requestApproval" => json!({"decision":"decline"}),
        "item/permissions/requestApproval" => json!({"permissions":{},"scope":"turn"}),
        "mcpServer/elicitation/request" => json!({"action":"decline","content":null}),
        "item/tool/requestUserInput" => json!({"answers":{}}),
        _ => return Err("codex_unknown_request".into()),
    })
}

// 사용자 설정은 그대로 두고 이 대화의 승인에 끼어드는 훅만 제외한다.
fn permission_hooks(r: &Value) -> Result<serde_json::Map<String, Value>, String> {
    let groups = r["data"]
        .as_array()
        .filter(|v| !v.is_empty())
        .ok_or("codex_hook_check")?;
    let mut state = serde_json::Map::new();
    for group in groups {
        for hook in group["hooks"].as_array().ok_or("codex_hook_check")? {
            if hook["eventName"] == "permissionRequest" && hook["enabled"] != false {
                let key = hook["key"].as_str().ok_or("codex_hook_check")?;
                state.insert(key.to_owned(), json!({"enabled":false}));
            }
        }
    }
    Ok(state)
}

fn checked_thread(result: &Value, root: &Path, resume: Option<&str>) -> Result<String, String> {
    let sandbox = &result["sandbox"];
    if result["approvalPolicy"] != "on-request"
        || result["approvalsReviewer"] != "user"
        || sandbox["type"] != "readOnly"
        || sandbox["networkAccess"] != false
        || result["cwd"]
            .as_str()
            .and_then(|d| Path::new(d).canonicalize().ok())
            != Some(root.canonicalize().map_err(|_| "codex_folder")?)
    {
        return Err("codex_policy_mismatch".into());
    }
    let id = result["thread"]["id"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("codex_no_thread")?;
    if resume.is_some_and(|r| r != id) {
        return Err("no rollout found".into());
    }
    Ok(id.to_owned())
}

// 화면과 대화 저장은 기존 사건 형식을 공유한다. 이전 턴 재생이나 내부 승인 메시지는 넘기지 않는다.
fn event(item: &Value) -> Value {
    let mut out = item.clone();
    match item["type"].as_str() {
        Some("agentMessage") => out["type"] = json!("agent_message"),
        Some("commandExecution") => {
            out["type"] = json!("command_execution");
            out["aggregated_output"] = item["aggregatedOutput"].clone();
        }
        Some("fileChange") => out["type"] = json!("file_change"),
        Some("webSearch") => out["type"] = json!("web_search"),
        Some("mcpToolCall") => out["type"] = json!("mcp_tool_call"),
        _ => {}
    }
    out
}

impl Turn {
    pub fn run(
        self,
        root: &Path,
        profile: Option<String>,
        prompt: String,
        input: impl BufRead,
        mut out: impl Write,
        mut emit: impl FnMut(Value),
    ) -> Result<(), String> {
        let mut thread = None::<String>;
        let mut turn = None::<String>;
        let mut card = None;
        let mut changes = HashMap::<String, Value>::new();
        send(
            &mut out,
            json!({"id":1,"method":"initialize","params":{"capabilities":{"experimentalApi":true},"clientInfo":{"name":"agent_office","version":env!("CARGO_PKG_VERSION")}}}),
        )?;
        for line in input.lines() {
            let msg: Value = serde_json::from_str(&line.map_err(|e| e.to_string())?)
                .map_err(|_| "codex_bad_json")?;
            let method = msg["method"].as_str();
            let id = &msg["id"];
            let p = &msg["params"];
            let r = &msg["result"];
            if method.is_none() {
                if let Some(reason) = msg["error"]["message"].as_str() {
                    emit(json!({"type":"error","message":reason}));
                    return Err(reason.into());
                }
                match id.as_u64() {
                    Some(1) if thread.is_none() => {
                        send(&mut out, json!({"method":"initialized"}))?;
                        send(
                            &mut out,
                            json!({"id":10,"method":"hooks/list","params":{"cwds":[root]}}),
                        )?;
                    }
                    Some(10) if thread.is_none() => {
                        let state = permission_hooks(r)?;
                        let mut params = json!({"cwd":root, "model":self.model, "approvalPolicy":"on-request", "approvalsReviewer":"user"});
                        if !state.is_empty() {
                            params["config"] = json!({"hooks":{"state":state}});
                        }
                        if let Some(name) = &profile {
                            params["permissions"] = json!(name);
                        } else {
                            params["sandbox"] = json!("read-only");
                        }
                        if !self.instructions.is_empty() {
                            params["developerInstructions"] = json!(self.instructions);
                        }
                        let method = if let Some(id) = &self.resume {
                            params["threadId"] = json!(id);
                            "thread/resume"
                        } else {
                            params["dynamicTools"] = json!([{"type":"function","name":"office_read",
                                "description":"Read a UTF-8 text file or list a directory inside the room. Use . for the root. When you already know several paths, such as source material and the result to compare, read them in one call: put the first in path and up to 3 others in more (1 MiB combined). The reply starts with a status line for each path. Read a path again on its own if it failed for size or its text was truncated.",
                                "inputSchema":{"type":"object","properties":{"path":{"type":"string"},"more":{"type":"array","items":{"type":"string"},"description":"Up to 3 additional paths"}},"required":["path"],"additionalProperties":false}}]);
                            if self.write {
                                params["dynamicTools"].as_array_mut().unwrap().push(json!({
                                    "type":"function","name":"office_request_delete",
                                    "description":"Request a deletion confirmation card. Provide room-relative paths and a short question in the user's language. Only the user can approve deletion.",
                                    "inputSchema":{"type":"object","properties":{"paths":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"}},"required":["paths","summary"],"additionalProperties":false}
                                }));
                                params["dynamicTools"].as_array_mut().unwrap().push(json!({
                                    "type":"function","name":"office_request_run",
                                    "description":"Request an Agent Office confirmation card for a one-off build or test. It does not execute the command. Give the exact single line and a question explaining the effect in the user language. Never use for deletion, publishing, payments or system changes.",
                                    "inputSchema":{"type":"object","properties":{"command":{"type":"string"},"summary":{"type":"string"}},"required":["command","summary"],"additionalProperties":false}
                                }));
                            }
                            "thread/start"
                        };
                        send(&mut out, json!({"method":method,"id":2,"params":params}))?;
                    }
                    Some(2) if thread.is_none() => {
                        let t = checked_thread(r, root, self.resume.as_deref())?;
                        send(
                            &mut out,
                            json!({"id":12,"method":"hooks/list","params":{"threadId":t}}),
                        )?;
                        thread = Some(t);
                    }
                    Some(12) if thread.is_some() && turn.is_none() => {
                        if !permission_hooks(r)?.is_empty() {
                            return Err("codex_permission_hook".into());
                        }
                        let t = thread.as_deref().unwrap();
                        emit(json!({"type":"thread.started","thread_id":t}));
                        let mut parts = vec![json!({"type":"text","text":prompt})];
                        parts.extend(
                            self.images
                                .iter()
                                .map(|path| json!({"type":"localImage","path":path})),
                        );
                        send(
                            &mut out,
                            json!({"method":"turn/start","id":3,"params":{"threadId":t,"input":parts,"effort":self.level}}),
                        )?;
                    }
                    Some(3) if thread.is_some() && turn.is_none() => {
                        turn = Some(
                            r["turn"]["id"]
                                .as_str()
                                .filter(|s| !s.is_empty())
                                .ok_or("codex_no_turn")?
                                .into(),
                        );
                    }
                    _ => return Err("codex_unexpected_reply".into()),
                }
                continue;
            }
            let current =
                thread.is_some() && turn.is_some() && p["threadId"].as_str() == thread.as_deref();
            if !id.is_null() {
                let item = p["itemId"].as_str().and_then(|key| changes.remove(key));
                let write = self.write && current && p["turnId"].as_str() == turn.as_deref();
                let tool = method == Some("item/tool/call")
                    && current
                    && p["turnId"].as_str() == turn.as_deref();
                let result = if tool
                    && write
                    && matches!(
                        p["tool"].as_str(),
                        Some("office_request_run" | "office_request_delete")
                    ) {
                    if card.is_some() {
                        return Err("codex_duplicate_card".into());
                    }
                    card = request_card(p["tool"].as_str().unwrap(), &p["arguments"]);
                    let text = if card.is_some() {
                        "Card requested. Stop and explain briefly. Do not repeat the card or claim execution."
                    } else {
                        "Invalid request. Answer conversational questions directly. For deletion use office_request_delete."
                    };
                    json!({"success":card.is_some(),"contentItems":[{"type":"inputText","text":text}]})
                } else if tool && p["tool"] == "office_read" {
                    read_reply(root, &p["arguments"])
                } else {
                    decision(method.unwrap(), p, item, root, write && card.is_none())?
                };
                send(&mut out, json!({"id":id,"result":result}))?;
                continue;
            }
            if !current {
                continue;
            }
            match method.unwrap() {
                "item/fileChange/patchUpdated" if p["turnId"].as_str() == turn.as_deref() => {
                    // 부분 변경을 근거로 다른 최종본을 승인하지 않는다.
                    if let Some(key) = p["itemId"].as_str() {
                        changes.remove(key);
                    } else {
                        changes.clear();
                    }
                }
                "item/started" | "item/completed" if p["turnId"].as_str() == turn.as_deref() => {
                    let item = &p["item"];
                    let start = method == Some("item/started");
                    if item["type"] == "agentMessage"
                        && (item["phase"] == "commentary"
                            || (card.is_some()
                                && item["text"].as_str().is_some_and(|v| v.contains('<'))))
                    {
                        continue;
                    }
                    if item["type"] == "fileChange" {
                        let key = item["id"].as_str().ok_or("codex_no_item")?;
                        if start {
                            changes.insert(key.into(), item["changes"].clone());
                        } else {
                            changes.remove(key);
                        }
                    }
                    emit(
                        json!({"type":if start {"item.started"} else {"item.completed"},"item":event(item)}),
                    );
                }
                "turn/completed" if p["turn"]["id"].as_str() == turn.as_deref() => {
                    if p["turn"]["status"] != "completed" {
                        let reason = p["turn"]["error"]["message"]
                            .as_str()
                            .unwrap_or("codex_turn_failed");
                        emit(json!({"type":"turn.failed","message":reason}));
                        return Err(reason.into());
                    }
                    if let Some(text) = card {
                        emit(
                            json!({"type":"item.completed","item":{"type":"agent_message","text":text}}),
                        );
                    }
                    emit(json!({"type":"turn.completed"}));
                    return Ok(());
                }
                _ => {}
            }
        }
        Err("codex_incomplete".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn policy(root: &Path) -> Value {
        json!({"approvalPolicy":"on-request","approvalsReviewer":"user","cwd":root,
            "sandbox":{"type":"readOnly","networkAccess":false},"thread":{"id":"t"}})
    }

    #[test]
    fn card_cannot_inject_other_actions() {
        let delete = |paths: Value| {
            request_card(
                "office_request_delete",
                &json!({"paths":paths,"summary":"Delete?"}),
            )
        };
        assert_eq!(
            delete(json!(["a", "b"])).as_deref(),
            Some("<confirm kind=\"delete\" summary=\"Delete?\">a\nb</confirm>")
        );
        for bad in [
            json!([]),
            json!(["../file"]),
            json!(["/a"]),
            json!(["file\nother"]),
            json!(["<keys>"]),
        ] {
            assert!(delete(bad).is_none());
        }

        let request = |cmd: &str| {
            request_card(
                "office_request_run",
                &json!({"command":cmd,"summary":"Run the checks?"}),
            )
        };
        assert_eq!(
            request("node check.js").as_deref(),
            Some(r#"<confirm kind="run" summary="Run the checks?">node check.js</confirm>"#)
        );
        for cmd in ["", "a\nb", "x</confirm><keys>y</keys>", "a\rb"] {
            assert!(request(cmd).is_none());
        }
        assert!(
            request_card(
                "office_request_run",
                &json!({"command":"test","summary":"bad\""})
            )
            .is_none()
        );
    }

    #[test]
    fn one_read_can_cover_several_paths_without_hiding_failures() {
        let dir =
            std::env::temp_dir().join(format!("office-codex-rpc-read-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let max = crate::codex_patch::MAX_BYTES;
        for (name, text) in [
            ("메모.txt", "원자료"),
            ("답장.txt", "결과"),
            (".env", "hidden"),
            ("큰글.txt", &"a".repeat(max)),
        ] {
            std::fs::write(dir.join(name), text).unwrap();
        }
        let ask = |args: Value| {
            let reply = read_reply(&dir, &args);
            let texts = reply["contentItems"].as_array().unwrap().iter();
            let texts = texts.map(|v| v["text"].as_str().unwrap().to_owned());
            (reply["success"] == true, texts.collect::<Vec<_>>())
        };

        // 경로가 하나면 예전 답 그대로다. 합계 제한도 끼어들지 않는다.
        for args in [
            json!({"path":"메모.txt"}),
            json!({"path":"메모.txt","more":[]}),
        ] {
            assert_eq!(ask(args), (true, vec!["원자료".into()]));
        }
        assert_eq!(ask(json!({"path":"큰글.txt"})).1[0].len(), max);
        for args in [json!({"path":".env"}), json!({})] {
            assert_eq!(ask(args), (false, vec!["Cannot read this path".into()]));
        }

        assert_eq!(
            ask(json!({"path":"메모.txt","more":["답장.txt"]})),
            (
                true,
                vec![
                    "[1/2 \"메모.txt\"] 9 bytes\n[2/2 \"답장.txt\"] 6 bytes".into(),
                    "[1/2 \"메모.txt\"]\n원자료".into(),
                    "[2/2 \"답장.txt\"]\n결과".into(),
                ]
            )
        );

        // 거절된 경로와 합계를 넘긴 경로는 맨 앞과 제 자리에 모두 적고, 나머지는 그대로 준다.
        let (success, texts) =
            ask(json!({"path":"메모.txt","more":[".env","큰글.txt","답장.txt"]}));
        assert!(!success);
        assert_eq!(texts.len(), 5);
        assert_eq!(texts[0].lines().count(), 4);
        for (i, error) in [(2, "Cannot read this path"), (3, "Over 1 MiB combined")] {
            assert!(texts[0].lines().nth(i - 1).unwrap().contains(error));
            assert!(texts[i].contains("ERROR") && texts[i].contains(error));
        }
        assert!(texts[1].ends_with("원자료") && texts[4].ends_with("결과"));
        assert!(
            texts
                .iter()
                .all(|t| !t.contains("hidden") && t.len() < 1000)
        );
        for path in ["../밖.txt", "/tmp"] {
            assert!(!ask(json!({"path":"메모.txt","more":[path]})).0);
        }

        // 모양이 틀린 요청은 일부만 읽지 않고 통째로 거절한다.
        for more in [
            json!(["a", "b", "c", "d"]),
            json!("답장.txt"),
            json!(["답장.txt", 1]),
        ] {
            let (success, texts) = ask(json!({"path":"메모.txt","more":more}));
            assert!(!success && texts.len() == 1 && texts[0].starts_with("Invalid request"));
        }
        assert!(!ask(json!({"more":["답장.txt"]})).0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn new_threads_offer_and_answer_a_combined_read() {
        let root = std::env::current_dir().unwrap();
        let lines = [
            json!({"id":1,"result":{}}),json!({"id":10,"result":{"data":[{"hooks":[]}]}}),json!({"id":2,"result":policy(&root)}),
            json!({"id":12,"result":{"data":[{"hooks":[]}]}}),json!({"id":3,"result":{"turn":{"id":"now"}}}),
            json!({"id":4,"method":"item/tool/call","params":{"threadId":"t","turnId":"now","tool":"office_read",
                "arguments":{"path":"Cargo.toml","more":["absent.txt"]}}}),
            json!({"method":"turn/completed","params":{"threadId":"t","turn":{"id":"now","status":"completed"}}}),
        ].map(|v| v.to_string()).join("\n");
        let turn = Turn {
            write: false,
            resume: None,
            model: None,
            level: "low".into(),
            images: vec![],
            instructions: String::new(),
        };
        let mut buf = vec![];
        turn.run(
            &root,
            None,
            String::new(),
            lines.as_bytes(),
            &mut buf,
            |_| {},
        )
        .unwrap();
        let sent = String::from_utf8(buf).unwrap();
        let sent = sent
            .lines()
            .map(|s| serde_json::from_str::<Value>(s).unwrap());
        let sent = sent.collect::<Vec<_>>();
        let start = sent.iter().find(|m| m["method"] == "thread/start").unwrap();
        let tools = start["params"]["dynamicTools"].as_array().unwrap();
        assert_eq!(tools.len(), 1);
        assert_eq!(tools[0]["inputSchema"]["required"], json!(["path"]));
        assert_eq!(
            tools[0]["inputSchema"]["properties"]["more"]["type"],
            "array"
        );
        let reply = &sent.last().unwrap()["result"];
        assert_eq!(reply["success"], false);
        assert_eq!(reply["contentItems"].as_array().unwrap().len(), 3);
    }

    #[test]
    fn no_turn_with_unexpected_permissions() {
        let permission = |enabled| json!({"data":[{"hooks":[{"eventName":"permissionRequest","key":"permission","enabled":enabled}]}]});
        assert_eq!(
            permission_hooks(&permission(true)).unwrap()["permission"]["enabled"],
            false
        );
        assert!(permission_hooks(&permission(false)).unwrap().is_empty());
        assert!(permission_hooks(&json!({"data":[]})).is_err());
        let root = std::env::current_dir().unwrap();
        let base = policy(&root);
        for field in [
            "/approvalPolicy",
            "/approvalsReviewer",
            "/sandbox/type",
            "/sandbox/networkAccess",
            "/cwd",
        ] {
            let mut invalid = base.clone();
            *invalid.pointer_mut(field).unwrap() = Value::Null;
            assert!(checked_thread(&invalid, &root, None).is_err());
        }
        assert!(checked_thread(&base, &root, Some("other")).is_err());
    }

    #[test]
    fn only_a_current_single_use_edit_can_be_approved() {
        let root = std::env::current_dir().unwrap();
        let path = root.join("absent-rpc-fixture.txt");
        let start = |op: &str| {
            json!({"method":"item/started","params":{
            "threadId":"t","turnId":"now","item":{"type":"fileChange","id":"i",
                "changes":[{"path":path,"kind":{"type":op},"diff":"example\n"}]}}})
        };
        let request = |id: u32, turn: &str| {
            json!({"id":id,"method":"item/fileChange/requestApproval",
            "params":{"threadId":"t","turnId":turn,"itemId":"i"}})
        };
        let mut grant = request(7, "now");
        grant["params"]["grantRoot"] = json!(root);
        let lines = [
            json!({"id":1,"result":{}}),json!({"id":10,"result":{"data":[{"hooks":[]}]}}),json!({"id":2,"result":policy(&root)}),
            json!({"id":12,"result":{"data":[{"hooks":[]}]}}),json!({"id":3,"result":{"turn":{"id":"now"}}}),
            json!({"method":"item/completed","params":{"threadId":"t","turnId":"old","item":{"type":"agentMessage","text":"stale"}}}),
            start("add"),request(4,"now"),request(5,"now"),
            start("delete"),request(6,"now"),start("add"),grant,
            start("add"),request(8,"old"),
            start("add"),json!({"method":"item/fileChange/patchUpdated","params":{"threadId":"t","turnId":"now","itemId":"i","changes":[]}}),request(11,"now"),
            json!({"id":9,"method":"item/commandExecution/requestApproval","params":{"threadId":"t","turnId":"now"}}),
            json!({"method":"turn/completed","params":{"threadId":"t","turn":{"id":"now","status":"completed"}}}),
        ].map(|v|v.to_string()).join("\n");
        for write in [false, true] {
            let turn = Turn {
                write,
                resume: Some("t".into()),
                model: None,
                level: "low".into(),
                images: vec![],
                instructions: String::new(),
            };
            let mut buf = vec![];
            turn.run(
                &root,
                Some("office-sample".into()),
                String::new(),
                lines.as_bytes(),
                &mut buf,
                |event| assert_ne!(event["item"]["text"], "stale"),
            )
            .unwrap();
            let messages = String::from_utf8(buf)
                .unwrap()
                .lines()
                .map(|s| serde_json::from_str::<Value>(s).unwrap())
                .collect::<Vec<_>>();
            assert_eq!(messages[3]["method"], "thread/resume");
            assert_eq!(messages[3]["params"]["permissions"], "office-sample");
            assert_eq!(messages.len(), 13);
            for reply in &messages[6..] {
                let expected = if write && reply["id"] == 4 {
                    "accept"
                } else {
                    "decline"
                };
                assert_eq!(reply["result"]["decision"], expected);
            }
        }
    }
}
