//! 방별로 승인을 받고, 승인 순서대로 창 작업 하나만 실행한다.
//! 실행 중 취소는 중지 요청이다. 도우미가 끝났다고 확인할 때까지 잠금을 쥔다.
use std::{
    collections::{HashMap, VecDeque},
    fs::File,
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

pub const MAX_STEPS: u8 = 6;
const ANSWER_WINDOW: Duration = Duration::from_secs(90);
pub(super) const LIFETIME: Duration = Duration::from_secs(300);
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Owner {
    pub room: String,
    pub role: String,
    pub ai: String,
    pub run: String,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Target {
    pub app: String,
    pub path: PathBuf,
    pub pid: u32,
    pub started: u64,
    pub window: u64,
    pub title: String,
    pub bounds: [i32; 4],
}

#[derive(Clone, Copy, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Scope {
    View,
    Control,
}

#[derive(serde::Deserialize)]
pub enum Selection {
    #[serde(rename = "all")]
    All,
    #[serde(untagged)]
    Range([u16; 2]),
}

#[derive(serde::Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    Read,
    Click {
        element: u32,
    },
    Point {
        x: u32,
        y: u32,
        value: Option<String>,
        #[serde(default)]
        canvas: bool,
        #[serde(rename = "dragTo")]
        drag_to: Option<[u32; 2]>,
        select: Option<Selection>,
    },
    Set {
        element: u32,
        value: String,
    },
}

struct Request {
    owner: Owner,
    choices: Vec<Target>,
    visual: bool,
    file: Option<(tempfile::TempPath, Arc<image::RgbImage>)>,
    scope: Scope,
    expires: Instant,
    answer_by: Option<Instant>,
    target: Option<Target>,
    step: u8,
    // 직전 관찰에서 확인한 접근성 트리의 지문. 텍스트와 입력값은 보관하지 않는다.
    snapshot: Option<u64>,
}

pub struct Step {
    pub id: u64,
    pub number: u8,
    #[cfg(target_os = "macos")]
    pub lock: File,
    pub target: Target,
    pub visual: bool,
    pub action: Action,
    pub snapshot: Option<u64>,
    pub previous: Option<Arc<image::RgbImage>>,
    pub expires: Instant,
    cancel: Arc<AtomicBool>,
}

impl Step {
    pub fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Acquire) || Instant::now() >= self.expires
    }
}

#[derive(Default)]
pub struct Gate {
    next: u64,
    requests: HashMap<u64, Request>,
    queue: VecDeque<u64>,
    // 첫 작업이 동작 사이에 AI를 기다릴 때도 이 파일을 열어 둔다.
    lock: Option<File>,
    executing: Option<Arc<AtomicBool>>,
    blocked: bool,
}

impl Gate {
    pub fn request(&mut self, owner: Owner, scope: Scope) -> Result<u64> {
        self.expire();
        if self.blocked {
            return Err("ocu_cleanup");
        }
        if self.requests.values().any(|r| {
            r.owner.run == owner.run || (r.owner.room == owner.room && r.owner.role == owner.role)
        }) {
            return Err("ocu_duplicate");
        }
        self.next += 1;
        self.requests.insert(
            self.next,
            Request {
                owner,
                choices: Vec::new(),
                visual: false,
                file: None,
                scope,
                expires: Instant::now() + LIFETIME,
                answer_by: None,
                target: None,
                step: 0,
                snapshot: None,
            },
        );
        Ok(self.next)
    }

    pub fn owner(&mut self, id: u64) -> Result<&Owner> {
        self.expire();
        self.requests.get(&id).map(|r| &r.owner).ok_or("ocu_stale")
    }

    pub fn busy(&mut self) -> bool {
        self.expire();
        !self.requests.is_empty()
    }

    pub fn offer(&mut self, id: u64, choices: Vec<Target>) -> Result<()> {
        let r = self.requests.get_mut(&id).ok_or("ocu_stale")?;
        if r.target.is_some() || !r.choices.is_empty() {
            return Err("ocu_stale");
        }
        r.choices = choices;
        // 화면 타이머가 지연돼도 늦게 도착한 승인을 받지 않는다.
        r.answer_by = Some(Instant::now() + ANSWER_WINDOW);
        Ok(())
    }

    pub fn select(&mut self, id: u64, index: usize, visual: bool) -> Result<()> {
        let r = self.requests.get_mut(&id).ok_or("ocu_stale")?;
        let target = r.choices.get(index).ok_or("ocu_target")?.clone();
        if r.visual && !visual {
            return Err("ocu_denied");
        }
        r.visual = visual;
        r.choices.clear();
        self.approve(id, target)
    }

    // 별도 화면 승인 대기 중에는 잠금을 풀고 원래 고른 창 하나만 다시 제시한다.
    pub fn offer_visual(&mut self, id: u64) -> Result<()> {
        if self.executing.is_some() || self.queue.front() != Some(&id) {
            return Err("ocu_stale");
        }
        let r = self.requests.get_mut(&id).ok_or("ocu_stale")?;
        if r.visual || r.step != 1 {
            return Err("ocu_stale");
        }
        let target = r.target.take().ok_or("ocu_stale")?;
        r.visual = true;
        r.snapshot = None;
        r.step = 0;
        self.queue.pop_front();
        self.unlock();
        self.offer(id, vec![target])
    }

    pub fn keep_frame(
        &mut self,
        id: u64,
        file: tempfile::TempPath,
        pixels: image::RgbImage,
    ) -> Result<()> {
        let r = self.requests.get_mut(&id).ok_or("ocu_stale")?;
        r.file = Some((file, Arc::new(pixels)));
        Ok(())
    }

    fn unlock(&mut self) {
        if let Some(lock) = self.lock.take() {
            let _ = lock.unlock();
        }
    }

    // 대상은 사용자에게 보인 로컬 창 목록에서 Rust가 찾는다. AI가 보낸 경로와 PID는 받지 않는다.
    pub fn approve(&mut self, id: u64, target: Target) -> Result<()> {
        self.expire();
        if self.blocked {
            return Err("ocu_cleanup");
        }
        let r = self.requests.get_mut(&id).ok_or("ocu_stale")?;
        if r.target.is_some() {
            return Err("ocu_stale");
        }
        r.target = Some(target);
        r.answer_by = None;
        self.queue.push_back(id);
        Ok(())
    }

    pub fn begin(
        &mut self,
        id: u64,
        number: u8,
        action: Action,
        lock_file: &Path,
    ) -> Result<Option<Step>> {
        self.expire();
        if self.blocked {
            return Err("ocu_cleanup");
        }
        let r = self.requests.get(&id).ok_or("ocu_stale")?;
        let target = r.target.as_ref().ok_or("ocu_unapproved")?;
        if r.step != number {
            return Err("ocu_stale");
        }
        if number >= MAX_STEPS {
            return Err("ocu_limit");
        }
        if !matches!(action, Action::Read) && (r.scope != Scope::Control || r.snapshot.is_none()) {
            return Err("ocu_denied");
        }
        if !matches!(action, Action::Read) && r.visual != matches!(action, Action::Point { .. }) {
            return Err("ocu_denied");
        }
        if let Action::Point {
            x,
            y,
            value,
            canvas,
            drag_to,
            select,
        } = &action
            && (*x >= 1000
                || *y >= 1000
                || (*canvas
                    && (value.is_some()
                        || !(cfg!(windows) || (cfg!(target_os = "macos") && drag_to.is_some()))))
                || drag_to
                    .is_some_and(|[a, b]| !*canvas || a >= 1000 || b >= 1000 || [*x, *y] == [a, b])
                || (select.is_some()
                    && (!cfg!(any(windows, target_os = "macos")) || *canvas || value.is_some()))
                || matches!(select, Some(Selection::Range([a,b])) if a >= b)
                || value.as_ref().is_some_and(|s| {
                    s.is_empty() || s.len() > 512 || s.chars().any(char::is_control)
                }))
        {
            return Err("ocu_invalid");
        }
        if let Action::Set { value, .. } = &action
            && (value.len() > 4096 || value.contains('\0'))
        {
            return Err("ocu_invalid");
        }
        if self.queue.front() != Some(&id) {
            return Ok(None);
        }
        if self.executing.is_some() {
            return Err("ocu_duplicate");
        }
        if self.lock.is_none() {
            let file = File::options()
                .create(true)
                .read(true)
                .write(true)
                .truncate(false)
                .open(lock_file)
                .map_err(|_| "ocu_lock")?;
            match file.try_lock() {
                Ok(()) => self.lock = Some(file),
                Err(std::fs::TryLockError::WouldBlock) => return Ok(None),
                Err(_) => return Err("ocu_lock"),
            }
        }
        #[cfg(target_os = "macos")]
        let lock = self
            .lock
            .as_ref()
            .unwrap()
            .try_clone()
            .map_err(|_| "ocu_lock")?;
        let cancel = Arc::new(AtomicBool::new(false));
        self.executing = Some(cancel.clone());
        Ok(Some(Step {
            id,
            number,
            #[cfg(target_os = "macos")]
            lock,
            target: target.clone(),
            visual: r.visual,
            action,
            snapshot: r.snapshot,
            previous: r.file.as_ref().map(|(_, pixels)| Arc::clone(pixels)),
            expires: r.expires,
            cancel,
        }))
    }

    // 도구 실행 스레드만 호출한다. 종료 확인에 실패하면 다른 인스턴스에도 잠금을 넘기지 않는다.
    pub fn finish(&mut self, step: Step, stopped: bool, observed: Option<u64>) -> Result<()> {
        if !self
            .executing
            .as_ref()
            .is_some_and(|flag| Arc::ptr_eq(flag, &step.cancel))
        {
            return Err("ocu_stale");
        }
        self.executing = None;
        if !stopped {
            self.blocked = true;
            self.requests.clear();
            self.queue.clear();
            return Err("ocu_cleanup");
        }
        if step.cancelled() || observed.is_none() {
            self.cancel(step.id);
            return Err(if step.cancelled() && matches!(step.action, Action::Read) {
                "ocu_cancelled"
            } else {
                "ocu_unknown"
            });
        }
        let r = self.requests.get_mut(&step.id).ok_or("ocu_stale")?;
        debug_assert_eq!(r.step, step.number);
        r.snapshot = observed;
        r.step += 1;
        Ok(())
    }

    pub fn cancel(&mut self, id: u64) {
        if self.queue.front() == Some(&id) {
            if let Some(flag) = &self.executing {
                flag.store(true, Ordering::Release);
                return;
            }
            // 다른 스레드가 fork한 직후에도 종료를 확인한 작업의 잠금은 바로 푼다.
            self.unlock();
        }
        self.requests.remove(&id);
        self.queue.retain(|n| *n != id);
    }

    pub fn revoke(&mut self, matches: impl Fn(&Owner) -> bool) -> bool {
        let ids: Vec<_> = self
            .requests
            .iter()
            .filter(|(_, r)| matches(&r.owner))
            .map(|(&id, _)| id)
            .collect();
        let found = !ids.is_empty();
        for id in ids {
            self.cancel(id);
        }
        found
    }

    pub fn expire(&mut self) {
        let now = Instant::now();
        let ids: Vec<_> = self
            .requests
            .iter()
            .filter(|(_, r)| r.expires <= now || r.answer_by.is_some_and(|t| t <= now))
            .map(|(&id, _)| id)
            .collect();
        for id in ids {
            self.cancel(id);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Action::{Click, Read, Set};

    fn actor(room: &str, role: &str) -> Owner {
        Owner {
            room: room.into(),
            role: role.into(),
            ai: "gemini".into(),
            run: format!("run-{room}-{role}"),
        }
    }
    fn target() -> Target {
        Target {
            app: "demo".into(),
            path: "/fixture/demo".into(),
            pid: 7,
            started: 22,
            window: 31,
            title: "test".into(),
            bounds: [0, 0, 400, 300],
        }
    }
    fn approve(g: &mut Gate, room: &str, role: &str) -> u64 {
        let id = g.request(actor(room, role), Scope::Control).unwrap();
        g.approve(id, target()).unwrap();
        id
    }
    fn file(case: &str) -> PathBuf {
        std::env::temp_dir().join(format!("office-ocu-{}-{case}.lock", std::process::id()))
    }

    #[test]
    fn visual_fallback_requires_new_consent_and_a_fresh_frame() {
        let mut g = Gate::default();
        let lock = file("visual");
        let a = approve(&mut g, "a", "review");
        let b = approve(&mut g, "b", "build");
        let point = |x| Action::Point {
            x,
            y: 300,
            value: None,
            canvas: false,
            drag_to: None,
            select: None,
        };
        let step = g.begin(a, 0, Action::Read, &lock).unwrap().unwrap();
        g.finish(step, true, Some(1)).unwrap();
        assert!(g.begin(a, 1, point(500), &lock).is_err());
        g.offer_visual(a).unwrap();
        assert_eq!(g.select(a, 0, false), Err("ocu_denied"));
        assert!(g.select(a, 1, true).is_err());
        let other = g.begin(b, 0, Action::Read, &lock).unwrap().unwrap();
        g.finish(other, true, Some(2)).unwrap();
        g.cancel(b);
        g.select(a, 0, true).unwrap();
        assert!(g.begin(a, 0, point(500), &lock).is_err());
        let read = g.begin(a, 0, Action::Read, &lock).unwrap().unwrap();
        assert!(read.visual);
        g.finish(read, true, Some(3)).unwrap();
        assert!(g.begin(a, 1, point(1000), &lock).is_err());
        let mixed = Action::Point {
            x: 300,
            y: 300,
            value: Some("memo".into()),
            canvas: true,
            drag_to: None,
            select: None,
        };
        assert!(matches!(g.begin(a, 1, mixed, &lock), Err("ocu_invalid")));
        for extra in [
            r#""dragTo":[2,3]"#,
            r#""canvas":true,"dragTo":[2,3],"value":"x""#,
            r#""canvas":true,"dragTo":[2,3],"select":"all""#,
            #[cfg(target_os = "macos")]
            r#""canvas":true"#,
            r#""canvas":true,"dragTo":[1,1]"#,
            r#""canvas":true,"dragTo":[1000,2]"#,
            r#""select":[1,1]"#,
            r#""select":[3,1]"#,
            r#""select":"all","value":"x""#,
            r#""select":"all","canvas":true"#,
        ] {
            let action =
                serde_json::from_str(&format!(r#"{{"op":"point","x":1,"y":1,{extra}}}"#)).unwrap();
            assert!(matches!(g.begin(a, 1, action, &lock), Err("ocu_invalid")));
        }
        let click = g.begin(a, 1, point(500), &lock).unwrap().unwrap();
        assert_eq!(click.snapshot, Some(3));
        g.finish(click, true, Some(4)).unwrap();
        assert!(g.begin(a, 1, point(500), &lock).is_err());
        let photo = tempfile::NamedTempFile::new().unwrap().into_temp_path();
        let path = photo.to_path_buf();
        g.keep_frame(a, photo, image::RgbImage::new(1, 1)).unwrap();
        g.cancel(a);
        assert!(!path.exists());
    }

    #[test]
    fn late_choice_expires_but_approved_work_keeps_its_original_deadline() {
        let mut g = Gate::default();
        let a = g.request(actor("a", "review"), Scope::View).unwrap();
        let earliest = Instant::now() + Duration::from_secs(90);
        g.offer(a, vec![target()]).unwrap();
        let latest = Instant::now() + Duration::from_secs(90);
        assert!((earliest..=latest).contains(&g.requests[&a].answer_by.unwrap()));
        g.requests.get_mut(&a).unwrap().answer_by = Some(Instant::now());
        assert_eq!(g.select(a, 0, false), Err("ocu_stale"));
        assert!(!g.busy());

        let b = g.request(actor("a", "review"), Scope::View).unwrap();
        let deadline = g.requests[&b].expires;
        g.offer(b, vec![target()]).unwrap();
        g.select(b, 0, false).unwrap();
        assert_eq!(g.requests[&b].answer_by, None);
        assert_eq!(g.requests[&b].expires, deadline);
    }

    #[test]
    fn only_approved_current_requests_can_act() {
        let path = file("approval");
        let mut g = Gate::default();
        let a = g.request(actor("a", "review"), Scope::View).unwrap();
        assert!(matches!(g.begin(a, 0, Read, &path), Err("ocu_unapproved")));
        assert_eq!(
            g.request(actor("a", "review"), Scope::View),
            Err("ocu_duplicate")
        );
        g.cancel(a);
        let b = g.request(actor("a", "review"), Scope::View).unwrap();
        assert_eq!(g.approve(a, target()), Err("ocu_stale"));
        g.approve(b, target()).unwrap();
        assert_eq!(g.approve(b, target()), Err("ocu_stale"));
        let read = g.begin(b, 0, Read, &path).unwrap().unwrap();
        assert!(matches!(read.action, Read));
        assert_eq!(read.target, target());
        g.finish(read, true, Some(42)).unwrap();
        assert!(matches!(
            g.begin(b, 1, Click { element: 1 }, &path),
            Err("ocu_denied")
        ));
        g.cancel(b);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn independent_process_cannot_start_during_an_approved_operation() {
        const CHILD: &str = "OFFICE_OCU_TEST_LOCK";
        let mut g = Gate::default();
        let id = approve(&mut g, "room", "design");
        if let Some(path) = std::env::var_os(CHILD) {
            assert!(g.begin(id, 0, Read, Path::new(&path)).unwrap().is_none());
            return;
        }
        let path = file("process");
        let read = g.begin(id, 0, Read, &path).unwrap().unwrap();
        g.finish(read, true, Some(10)).unwrap();
        let child=std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact","ocu::control::tests::independent_process_cannot_start_during_an_approved_operation"])
            .env(CHILD,&path).output().unwrap();
        assert!(child.status.success());
        assert!(String::from_utf8_lossy(&child.stdout).contains("1 passed"));
        g.cancel(id);
        std::fs::remove_file(path).unwrap();
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn direct_child_holds_the_lock_until_it_exits_on_eof() {
        use std::process::{Command, Stdio};
        let path = file("parent");
        let mut g = Gate::default();
        let id = approve(&mut g, "one", "lead");
        let step = g.begin(id, 0, Read, &path).unwrap().unwrap();
        let mut cmd = Command::new("/bin/cat");
        let _group = super::super::wire::mac::Group::new(&mut cmd, &step).unwrap();
        let mut child = cmd.stdin(Stdio::piped()).spawn().unwrap();
        drop(step);
        drop(g);
        let mut other = Gate::default();
        let id = approve(&mut other, "two", "build");
        assert!(other.begin(id, 0, Read, &path).unwrap().is_none());
        drop(child.stdin.take());
        assert!(child.wait().unwrap().success());
        assert!(other.begin(id, 0, Read, &path).unwrap().is_some());
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn approved_fifo_includes_ai_wait_and_cleanup_across_rooms_and_roles() {
        let mut g = Gate::default();
        let path = file("fifo");
        let waiting = g.request(actor("a", "lead"), Scope::Control).unwrap();
        let a = approve(&mut g, "a", "build");
        let b = approve(&mut g, "b", "review");
        g.approve(waiting, target()).unwrap();
        let mut other = Gate::default();
        let c = approve(&mut other, "c", "lead");
        assert!(matches!(
            g.begin(a, 0, Click { element: 0 }, &path),
            Err("ocu_denied")
        ));
        let read = g.begin(a, 0, Read, &path).unwrap().unwrap();
        assert!(g.begin(b, 0, Read, &path).unwrap().is_none());
        g.cancel(b);
        assert!(!read.cancelled());
        g.finish(read, true, Some(42)).unwrap();
        assert!(g.begin(waiting, 0, Read, &path).unwrap().is_none());
        assert!(other.begin(c, 0, Read, &path).unwrap().is_none());
        let click = g.begin(a, 1, Click { element: 2 }, &path).unwrap().unwrap();
        assert_eq!(click.snapshot, Some(42));
        assert_eq!(click.number, 1);
        assert!(matches!(click.action, Click { element: 2 }));
        assert!(matches!(
            g.begin(a, 1, Click { element: 2 }, &path),
            Err("ocu_duplicate")
        ));
        g.revoke(|who| who.room == "a" && who.role == "build");
        assert!(click.cancelled());
        assert!(g.begin(waiting, 0, Read, &path).unwrap().is_none());
        assert_eq!(g.finish(click, true, Some(43)), Err("ocu_unknown"));
        assert!(g.owner(a).is_err());
        let next = g.begin(waiting, 0, Read, &path).unwrap().unwrap();
        assert_eq!(next.snapshot, None);
        g.finish(next, true, Some(43)).unwrap();
        g.cancel(waiting);
        let next = other.begin(c, 0, Read, &path).unwrap().unwrap();
        other.finish(next, true, Some(1)).unwrap();
        other.cancel(c);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn no_replay_after_lost_reply_or_out_of_order_step() {
        let path = file("reply");
        let mut g = Gate::default();
        let a = approve(&mut g, "a", "design");
        let read = g.begin(a, 0, Read, &path).unwrap().unwrap();
        g.finish(read, true, Some(1)).unwrap();
        let input = || Set {
            element: 5,
            value: "한글".into(),
        };
        assert!(matches!(g.begin(a, 0, input(), &path), Err("ocu_stale")));
        let write = g.begin(a, 1, input(), &path).unwrap().unwrap();
        assert!(matches!(write.action, Set { element: 5, .. }));
        assert_eq!(g.finish(write, true, None), Err("ocu_unknown"));
        assert!(matches!(g.begin(a, 1, input(), &path), Err("ocu_stale")));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn cleanup_failure_keeps_all_instances_out() {
        let path = file("cleanup");
        let mut g = Gate::default();
        let a = approve(&mut g, "a", "lead");
        let b = approve(&mut g, "b", "lead");
        let step = g.begin(a, 0, Read, &path).unwrap().unwrap();
        assert_eq!(g.finish(step, false, None), Err("ocu_cleanup"));
        g.cancel(a);
        assert!(matches!(g.begin(b, 0, Read, &path), Err("ocu_cleanup")));
        assert_eq!(
            g.request(actor("c", "lead"), Scope::View),
            Err("ocu_cleanup")
        );
        assert!(File::open(&path).unwrap().try_lock().is_err());
        drop(g);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn expires_without_new_approval_and_limits_steps() {
        let path = file("expires");
        let mut g = Gate::default();
        let a = approve(&mut g, "a", "lead");
        for i in 0..MAX_STEPS {
            let step = g.begin(a, i, Read, &path).unwrap().unwrap();
            g.finish(step, true, Some(2)).unwrap();
        }
        assert!(matches!(
            g.begin(a, MAX_STEPS, Read, &path),
            Err("ocu_limit")
        ));
        g.requests.get_mut(&a).unwrap().expires = Instant::now();
        g.expire();
        assert!(g.owner(a).is_err());
        assert!(File::open(&path).unwrap().try_lock().is_ok());
        std::fs::remove_file(path).unwrap();
    }
}
