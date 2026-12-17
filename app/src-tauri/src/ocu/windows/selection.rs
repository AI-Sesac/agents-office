// 승인된 앞 창의 입력칸에만 접근한다. 글은 범위 계산과 변경 검사에만 쓴다.
use crate::ocu::control::{Selection, Step};
use core_foundation::{
    base::{CFRange, CFTypeRef, TCFType},
    boolean::CFBoolean,
    string::{CFString, CFStringGetCharacters},
};
use std::{
    thread::sleep,
    time::{Duration, Instant},
};

use super::ax::{self, *};
const RANGE: u32 = 4; // kAXValueTypeCFRange
unsafe extern "C" {
    fn AXValueCreate(kind: u32, value: *const CFRange) -> CFTypeRef;
}

fn range(value: &str, selection: &Selection) -> Result<CFRange> {
    let (start, end) = match *selection {
        Selection::All => (0, value.chars().count()),
        Selection::Range([a, b]) => (a as usize, b as usize),
    };
    if start >= end || end > value.chars().count() {
        return Err("ocu_target");
    }
    let units = |n| value.chars().take(n).map(char::len_utf16).sum::<usize>() as isize;
    let location = units(start);
    Ok(CFRange {
        location,
        length: units(end) - location,
    })
}

pub(in crate::ocu) fn apply(
    step: &Step,
    selection: &Selection,
    deadline: Instant,
    x: f64,
    y: f64,
) -> Result<()> {
    let t = &step.target;
    let pid = t.pid as i32;
    let [left, top, w, h] = t.bounds;
    let (x, y) = (
        (left as f64 + x * w as f64) as f32,
        (top as f64 + y * h as f64) as f32,
    );
    let system = ax::system()?;
    let app = application(pid)?;
    let active = || {
        if step.cancelled() || Instant::now() >= deadline {
            Err("ocu_cancelled")
        } else {
            Ok(())
        }
    };
    let hit = || {
        active()?;
        let mut field = ax::hit(&system, pid, x, y)?;
        // WebKit은 입력칸 안의 글을 AXGroup으로 돌려준다.
        if text(&field, "AXRole")? == CFString::new("AXGroup") {
            field = element(get(&field, "AXParent")?, pid)?;
        }
        // 암호와 검색 등 특수 필드를 제외한다. WebKit의 일반 입력칸에는 AXSubrole이 없다.
        if text(&field, "AXRole")? != CFString::new("AXTextField")
            || attribute(&field, "AXSubrole")?.is_some()
            || get(&field, "AXWindow")? != get(&app, "AXFocusedWindow")?
        {
            return Err("ocu_target");
        }
        Ok(field)
    };
    super::validate_focus(t, false)?;
    let field = hit()?;
    let value = text(&field, "AXValue")?;
    let n = value.char_len();
    if !(1..=131072).contains(&n) {
        return Err("ocu_target");
    }
    let mut chars = vec![0; n as usize];
    unsafe {
        CFStringGetCharacters(
            value.as_concrete_TypeRef(),
            CFRange {
                location: 0,
                length: n,
            },
            chars.as_mut_ptr(),
        )
    };
    let wanted = range(
        &String::from_utf16(&chars).map_err(|_| "ocu_target")?,
        selection,
    )?;
    let request = unsafe { owned(AXValueCreate(RANGE, &wanted))? };
    let yes = CFBoolean::true_value().as_CFType();
    active()?;
    if get(&field, "AXFocused")? != yes {
        active()?;
        set(&field, "AXFocused", &yes)?;
        for _ in 0..10 {
            active()?;
            if get(&field, "AXFocused")? == yes {
                break;
            }
            sleep(Duration::from_millis(40));
        }
    }
    let check = || {
        if hit()? != field || get(&field, "AXFocused")? != yes || text(&field, "AXValue")? != value
        {
            return Err("ocu_changed");
        }
        active()
    };
    super::validate_focus(t, false)?;
    check()?;
    set(&field, "AXSelectedTextRange", &request)?;
    for _ in 0..10 {
        check().map_err(|_| "ocu_unknown")?;
        let actual = get(&field, "AXSelectedTextRange").map_err(|_| "ocu_unknown")?;
        let mut found = CFRange {
            location: 0,
            length: 0,
        };
        if unsafe { read_value(&actual, RANGE, &mut found) } && found == wanted {
            super::validate_focus(t, false).map_err(|_| "ocu_unknown")?;
            return active();
        }
        sleep(Duration::from_millis(40));
    }
    Err("ocu_unknown")
}

#[test]
fn uses_utf16_without_clipping() {
    let s = "가😀나";
    assert_eq!(range(s, &Selection::All).unwrap().length, 4);
    assert_eq!(
        range(s, &Selection::Range([1, 2])).unwrap(),
        CFRange {
            location: 1,
            length: 2
        }
    );
    assert!(range(s, &Selection::Range([2, 4])).is_err());
    assert!(range("", &Selection::All).is_err());
}
