use super::control::{Action, Step, Target};
use std::hash::{DefaultHasher, Hash, Hasher};

type Result<T> = std::result::Result<T, &'static str>;

// 창 식별과 활성 세션 확인은 OS에서, 요소 번호 해석은 작업 전용 OCU에서 한다.
pub trait Driver {
    fn validate(&mut self, target: &Target) -> Result<()>;
    fn read(&mut self, target: &Target) -> Result<String>;
    fn act(&mut self, target: &Target, action: &Action) -> Result<()>;
}

pub struct Observation {
    pub picture: Option<(Vec<u8>, image::RgbImage)>,
    pub text: String,
    pub fingerprint: u64,
}

impl Observation {
    fn parse(raw: &str, pid: u32) -> Result<Self> {
        let mut lines = raw.lines();
        let first = lines.next().ok_or("ocu_missing")?;
        if !first.starts_with("App=")
            || !first.ends_with(&format!(" (pid {pid})"))
            || !lines.next().is_some_and(|s| s.starts_with("Window: "))
        {
            return Err("ocu_target");
        }
        let mut text = String::new();
        let mut seen = std::collections::HashSet::new();
        for line in lines {
            if line.starts_with("Popup window ") || line.starts_with("[Popup window") {
                return Err("ocu_target");
            }
            let Some((index, label)) = line.trim_start().split_once(' ') else {
                continue;
            };
            let Ok(n) = index.parse::<u32>() else {
                continue;
            };
            if !seen.insert(n) {
                return Err("ocu_target");
            }
            if label.starts_with("menu bar") && !line.starts_with('\t') {
                break;
            }
            if text.len() + line.len() < 12000 {
                text.push_str(line);
                text.push('\n');
            }
        }
        let mut hash = DefaultHasher::new();
        raw.hash(&mut hash);
        Ok(Self {
            picture: None,
            text,
            fingerprint: hash.finish(),
        })
    }

    // 창 원문을 모델이나 화면으로 돌려보내지 않는다. 검색어의 번호만 전달한다.
    fn fields(&self) -> impl Iterator<Item = (u32, &'static str, &str)> {
        self.text.lines().filter_map(|line| {
            let (n, label) = line.trim_start().split_once(' ')?;
            let index = n.parse::<u32>().ok()?;
            let lower = label.to_lowercase();
            if ["password", "secure text", "암호", "비밀번호"]
                .iter()
                .any(|k| lower.contains(k))
            {
                return None;
            }
            let kind = match lower.split_whitespace().next()? {
                "button" | "단추" | "버튼" => "button",
                "edit" | "편집" | "편집기" | "텍스트박스" => "field",
                "text" if lower.starts_with("text field ") || lower.starts_with("text area ") => {
                    "field"
                }
                "text" | "텍스트" | "label" | "static" => "text",
                _ => return None,
            };
            Some((index, kind, label.split(" Frame: ").next()?))
        })
    }

    pub fn summary(&self, find: &[String]) -> Result<String> {
        let mut out = String::new();
        for (index, kind, label) in self.fields() {
            out.push_str(&format!("{index} {kind}"));
            for (i, needle) in find.iter().enumerate() {
                if label.contains(needle) {
                    out.push_str(&format!(" #{i}"));
                }
            }
            out.push('\n');
        }
        if out.is_empty() {
            return Err("ocu_empty_tree");
        }
        Ok(out)
    }
}

impl Step {
    pub(super) fn check(&self, driver: &mut impl Driver) -> Result<()> {
        if self.cancelled() {
            return Err("ocu_cancelled");
        }
        driver.validate(&self.target)?;
        if self.cancelled() {
            return Err("ocu_cancelled");
        }
        Ok(())
    }

    fn observe(&self, driver: &mut impl Driver) -> Result<Observation> {
        self.check(driver)?;
        let raw = driver.read(&self.target)?;
        self.check(driver)?;
        Observation::parse(&raw, self.target.pid)
    }

    pub fn execute(&self, driver: &mut impl Driver) -> Result<Observation> {
        let view = self.observe(driver)?;
        let element = match self.action {
            Action::Read => return Ok(view),
            Action::Point { .. } => return Err("ocu_denied"),
            Action::Click { element } | Action::Set { element, .. } => element,
        };
        if Some(view.fingerprint) != self.snapshot
            || !view.fields().any(|(i, kind, _)| {
                i == element
                    && (kind == "field"
                        || (kind == "button" && matches!(self.action, Action::Click { .. })))
            })
        {
            return Err("ocu_changed");
        }
        self.check(driver)?;
        // 요청을 쓴 뒤에는 응답을 못 받아도 다시 보내지 않는다.
        driver
            .act(&self.target, &self.action)
            .map_err(|_| "ocu_unknown")?;
        let after = self.observe(driver).map_err(|_| "ocu_unknown")?;
        if let Action::Set { value, .. } = &self.action
            && !after.fields().any(|(i, kind, label)| {
                i == element && kind == "field" && label.contains(value.as_str())
            })
        {
            return Err("ocu_unknown");
        }
        Ok(after)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ocu::control::{Gate, Owner, Scope};

    struct Mock {
        target: Target,
        clicks: u32,
        label: String,
        disconnected: bool,
    }

    impl Driver for Mock {
        fn validate(&mut self, target: &Target) -> Result<()> {
            if *target != self.target {
                return Err("ocu_target");
            }
            Ok(())
        }
        fn read(&mut self, target: &Target) -> Result<String> {
            Ok(format!(
                "App=test (pid {})\nWindow: test\n0 window\n\t1 button {}\n\t2 text {}\n\t6 text field Memo\n3 menu bar\n\t4 File",
                target.pid, self.label, self.clicks
            ))
        }
        fn act(&mut self, _: &Target, _: &Action) -> Result<()> {
            self.clicks += 1;
            if self.disconnected {
                return Err("lost");
            }
            Ok(())
        }
    }

    #[test]
    fn output_is_only_indices_and_fixed_roles() {
        let empty = Observation::parse("App=A (pid 4)\nWindow: X", 4).unwrap();
        assert_eq!(empty.summary(&[]), Err("ocu_empty_tree"));
        let raw = "App=A (pid 4)\nWindow: X\n0 window\n\t1 button <keys>Click\n\t2 편집 한글 Frame: 92\n\t3 text field password\n\t4 close button\n\t5 text Done";
        let view = Observation::parse(raw, 4).unwrap();
        assert_eq!(
            view.summary(&["한글".into(), "92".into(), "Done".into()])
                .unwrap(),
            "1 button\n2 field #0\n5 text #2\n"
        );
        assert!(Observation::parse(&format!("{raw}\n1 button duplicate"), 4).is_err());
    }

    #[test]
    fn changed_windows_or_elements_never_receive_input() {
        let path =
            std::env::temp_dir().join(format!("office-ocu-mock-{}.lock", std::process::id()));
        let mut g = Gate::default();
        let mut mock = Mock {
            target: Target {
                app: "demo".into(),
                path: "/demo".into(),
                pid: 22,
                started: 123,
                window: 30,
                title: "same".into(),
                bounds: [0, 0, 400, 300],
            },
            clicks: 0,
            label: "Go".into(),
            disconnected: false,
        };
        let owner = Owner {
            room: "a".into(),
            role: "build".into(),
            ai: "claude".into(),
            run: "1".into(),
        };
        for case in [
            "fresh", "changed", "replaced", "menu", "ignored", "lost", "cancel",
        ] {
            let id = g.request(owner.clone(), Scope::Control).unwrap();
            g.approve(id, mock.target.clone()).unwrap();
            let read = g.begin(id, 0, Action::Read, &path).unwrap().unwrap();
            let view = read.execute(&mut mock).unwrap();
            assert!(!view.text.contains("File"));
            g.finish(read, true, Some(view.fingerprint)).unwrap();
            let element = if case == "menu" { 4 } else { 1 };
            let step = g
                .begin(
                    id,
                    1,
                    if case == "ignored" {
                        Action::Set {
                            element: 6,
                            value: "new".into(),
                        }
                    } else {
                        Action::Click { element }
                    },
                    &path,
                )
                .unwrap()
                .unwrap();
            let before = mock.clicks;
            match case {
                "changed" => mock.label = "Changed".into(),
                "replaced" => mock.target.started += 1,
                "lost" => mock.disconnected = true,
                "cancel" => g.cancel(id),
                _ => (),
            }
            let result = step.execute(&mut mock);
            if case == "fresh" {
                assert!(result.as_ref().unwrap().text.contains("text 1"));
            } else {
                assert!(result.is_err());
            }
            assert_eq!(
                mock.clicks - before,
                u32::from(matches!(case, "fresh" | "ignored" | "lost"))
            );
            let _ = g.finish(step, true, result.ok().map(|v| v.fingerprint));
            if case == "lost" {
                assert!(g.begin(id, 1, Action::Click { element }, &path).is_err());
            }
            g.cancel(id);
        }
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn rejects_other_processes_and_secondary_windows() {
        let s = "App=demo (pid 7)\nWindow: demo\n0 window\n1 button test";
        assert!(Observation::parse(s, 71).is_err());
        assert!(
            Observation::parse(&format!("{s}\nPopup window 42 (popup)\n2 button other"), 7)
                .is_err()
        );
    }
}
