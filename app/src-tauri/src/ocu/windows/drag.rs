// 창 안의 직선 이동 한 번. 시스템 포인터와 전역 버튼 상태는 바꾸지 않는다.
use super::ax::{self, Result};
use crate::ocu::control::{Step, Target};
use core_foundation::{
    base::{CFType, TCFType},
    boolean::CFBoolean,
};
use core_graphics::{
    display::CGDisplay,
    geometry::{CGPoint, CGSize},
};
use objc2_app_kit::{NSEvent, NSEventModifierFlags, NSEventType, NSWindow};
use objc2_core_graphics::{CGEvent, CGEventField, CGEventFlags};
use objc2_foundation::{NSPoint, NSProcessInfo};
use std::{
    thread::sleep,
    time::{Duration, Instant},
};

type Point = (f64, f64);
const STEPS: usize = 12;

fn path(w: i32, h: i32, start: [u32; 2], end: [u32; 2]) -> Result<[Point; STEPS + 1]> {
    let local = |[x, y]: [u32; 2]| {
        (
            (x as f64 * w as f64 / 1000.).floor(),
            (y as f64 * h as f64 / 1000.).floor(),
        )
    };
    let (x, y) = local(start);
    let (a, b) = local(end);
    if (x - a).hypot(y - b) < 6. {
        return Err("ocu_invalid");
    }
    Ok(std::array::from_fn(|i| {
        let f = i as f64 / STEPS as f64;
        (x + (a - x) * f, y + (b - y) * f)
    }))
}

// 글자나 그림 자체가 버튼, 링크, 입력칸의 일부일 수 있다.
fn canvas_parent(area: &CFType, window: &CFType, pid: i32) -> Result<()> {
    let mut node = area.clone();
    for _ in 0..16 {
        node = ax::element(ax::get(&node, "AXParent")?, pid)?;
        if node == *window {
            return Ok(());
        }
        if !matches!(
            ax::text(&node, "AXRole")?.to_string().as_str(),
            "AXGroup" | "AXScrollArea" | "AXWebArea" | "AXSplitGroup" | "AXLayoutArea"
        ) {
            return Err("ocu_target");
        }
    }
    Err("ocu_target")
}

fn stable(window: &CFType, t: &Target) -> Result<()> {
    let mut pos = CGPoint::new(0., 0.);
    let mut size = CGSize::new(0., 0.);
    // kAXValueTypeCGPoint, kAXValueTypeCGSize
    if !unsafe {
        ax::read_value(&ax::get(window, "AXPosition")?, 1, &mut pos)
            && ax::read_value(&ax::get(window, "AXSize")?, 2, &mut size)
    } || [pos.x, pos.y, size.width, size.height].map(|x| x.round() as i32) != t.bounds
    {
        return Err("ocu_changed");
    }
    Ok(())
}

fn send(step: &Step, deadline: Instant, kind: NSEventType, (x, y): Point) -> Result<()> {
    let t = &step.target;
    let up = kind == NSEventType::LeftMouseUp;
    if !super::process(t.pid).is_some_and(|(_, started)| started == t.started) {
        return Err("ocu_target");
    }
    dispatch2::run_on_main(|mtm| {
        let height = CGDisplay::main().bounds().size.height;
        let global = NSPoint::new(t.bounds[0] as f64 + x, height - t.bounds[1] as f64 - y);
        if !up
            && (NSEvent::pressedMouseButtons() != 0
                || NSWindow::windowNumberAtPoint_belowWindowWithWindowNumber(global, 0, mtm) as u64
                    != t.window)
        {
            return Err("ocu_focus");
        }
        // 다른 프로세스의 창 번호를 지정하면 AppKit은 주 화면 높이에서 Y를 뒤집는다.
        let event = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
            kind, NSPoint::new(x, height - y), NSEventModifierFlags::empty(),
            NSProcessInfo::processInfo().systemUptime(), t.window as isize,
            None, step.id as isize, 1, if up { 0. } else { 1. },
        ).ok_or("ocu_target")?;
        let cg = event.CGEvent().ok_or("ocu_target")?;
        CGEvent::set_flags(Some(&cg), CGEventFlags::empty());
        for field in [
            CGEventField::MouseEventWindowUnderMousePointer,
            CGEventField::MouseEventWindowUnderMousePointerThatCanHandleThisEvent,
        ] {
            CGEvent::set_integer_value_field(Some(&cg), field, t.window as i64);
        }
        if !up && (step.cancelled() || Instant::now() >= deadline) {
            return Err("ocu_cancelled");
        }
        CGEvent::post_to_pid(t.pid as i32, Some(&cg));
        Ok(())
    })
}

pub(in crate::ocu) fn apply(
    step: &Step,
    deadline: Instant,
    start: [u32; 2],
    end: [u32; 2],
) -> Result<()> {
    let t = &step.target;
    let [left, top, w, h] = t.bounds;
    let path = path(w, h, start, end)?;
    super::validate_focus(t, false)?;
    let pid = t.pid as i32;
    let system = ax::system()?;
    let app = ax::application(pid)?;
    let window = ax::element(ax::get(&app, "AXFocusedWindow")?, pid)?;
    let surface = |(x, y): Point| {
        if step.cancelled() || Instant::now() >= deadline {
            return Err("ocu_cancelled");
        }
        let hit = ax::hit(
            &system,
            pid,
            (left as f64 + x) as f32,
            (top as f64 + y) as f32,
        )?;
        if ax::get(&hit, "AXWindow")? != window
            || !matches!(
                ax::text(&hit, "AXRole")?.to_string().as_str(),
                "AXGroup" | "AXImage" | "AXStaticText" | "AXWebArea"
            )
        {
            return Err("ocu_target");
        }
        Ok(hit)
    };
    let area = surface(path[0])?;
    let check = |point| {
        stable(&window, t)?;
        if ax::get(&app, "AXFrontmost")? != CFBoolean::true_value().as_CFType()
            || ax::get(&app, "AXFocusedWindow")? != window
            || surface(point)? != area
        {
            return Err("ocu_focus");
        }
        Ok(())
    };
    for &p in &path[1..] {
        if surface(p)? != area {
            return Err("ocu_target");
        }
    }
    canvas_parent(&area, &window, pid)?;
    let mut last = path[0];
    check(last)?;
    send(step, deadline, NSEventType::LeftMouseDown, last)?;
    let result = path[1..].iter().try_for_each(|&point| {
        sleep(Duration::from_millis(40));
        check(point)?;
        send(step, deadline, NSEventType::LeftMouseDragged, point)?;
        last = point;
        Ok::<_, &'static str>(())
    });
    // 중지나 포커스 변경 후에도 원래 창에서만 마지막 위치에 놓는다.
    let release = ax::get(&window, "AXRole")
        .and_then(|_| send(step, deadline, NSEventType::LeftMouseUp, last));
    result.and(release).map_err(|_| "ocu_unknown")
}

#[test]
fn local_path_preserves_endpoints_and_refuses_accidental_clicks() {
    let points = path(800, 628, [125, 160], [365, 236]).unwrap();
    assert_eq!(points[0], (100., 100.));
    assert_eq!(points[12], (292., 148.));
    assert!(path(800, 628, [125, 160], [126, 160]).is_err());
}
