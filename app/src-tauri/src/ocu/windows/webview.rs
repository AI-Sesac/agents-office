// WRY 안에서는 일반 요소와 사용자가 지정한 캔버스 좌표를 구분한다.
use super::super::control::{Action, Selection, Step, Target};
use ::windows::{
    Win32::{
        Foundation::{HWND, LPARAM, POINT, RECT, WPARAM},
        System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
            CoUninitialize,
        },
        UI::{Accessibility::*, WindowsAndMessaging::*},
    },
    core::{BSTR, Error},
};
use std::{
    mem,
    thread::sleep,
    time::{Duration, Instant},
};

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

fn inside(r: RECT, p: POINT) -> bool {
    r.left < p.x && p.x < r.right && r.top < p.y && p.y < r.bottom
}

fn child(parent: HWND, pt: POINT) -> Result<(HWND, POINT), &'static str> {
    let mut info = WINDOWINFO {
        cbSize: mem::size_of::<WINDOWINFO>() as u32,
        ..Default::default()
    };
    unsafe {
        GetWindowInfo(parent, &mut info).map_err(|_| "ocu_target")?;
        let r = info.rcClient;
        if !(r.left..r.right).contains(&pt.x) || !(r.top..r.bottom).contains(&pt.y) {
            return Err("ocu_target");
        }
        let local = POINT {
            x: pt.x - r.left,
            y: pt.y - r.top,
        };
        Ok((
            ChildWindowFromPointEx(parent, local, CWP_SKIPINVISIBLE),
            local,
        ))
    }
}

fn class(hwnd: HWND) -> Result<String, &'static str> {
    let mut name = [0u16; 128];
    let n = unsafe { GetClassNameW(hwnd, &mut name) };
    if n == 0 {
        return Err("ocu_target");
    }
    Ok(String::from_utf16_lossy(&name[..n as usize]))
}

fn pid(hwnd: HWND) -> u32 {
    let mut id = 0;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut id)) };
    id
}

// false일 때만 기존 app_post를 쓴다. WRY에서 실패하면 다른 방식으로 다시 누르지 않는다.
pub(in crate::ocu) fn point(
    step: &Step,
    x: u32,
    y: u32,
    deadline: Instant,
) -> Result<bool, &'static str> {
    let Action::Point {
        value,
        canvas,
        drag_to,
        select,
        ..
    } = &step.action
    else {
        return Err("ocu_invalid");
    };
    let t = &step.target;
    let root = HWND(t.window as _);
    let pt = POINT {
        x: t.bounds[0] + x as i32,
        y: t.bounds[1] + y as i32,
    };
    let wry = child(root, pt)?.0;
    if class(wry)? != "WRY_WEBVIEW" {
        return if *canvas || select.is_some() {
            Err("ocu_target")
        } else {
            Ok(false)
        };
    }
    let mut moves = Vec::new();
    if let Some([a, b]) = drag_to {
        let dx = (*a * t.bounds[2] as u32 / 1000) as i32 - x as i32;
        let dy = (*b * t.bounds[3] as u32 / 1000) as i32 - y as i32;
        if dx == 0 && dy == 0 {
            return Err("ocu_invalid");
        }
        for n in 1..=12 {
            moves.push(POINT {
                x: pt.x + dx * n / 12,
                y: pt.y + dy * n / 12,
            });
        }
    }
    let stopped = || step.cancelled() || Instant::now() >= deadline;
    let check = || {
        if stopped()
            || pid(wry) != t.pid
            || child(root, pt)?.0 != wry
            || unsafe { GetAncestor(WindowFromPoint(pt), GA_ROOT) } != root
        {
            return Err("ocu_target");
        }
        Ok(())
    };
    check()?;
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED)
            .ok()
            .map_err(|_| "ocu_failed")?;
        let _apartment = Apartment;
        let hit = resolve(root, pt, *canvas, &moves, &stopped).map_err(|_| "ocu_changed")?;
        super::validate(t)?;
        check()?;
        match (hit, value, select) {
            (Hit::Button(button), None, None) => button.Invoke().map_err(|_| "ocu_unknown")?,
            (Hit::Field(edit), None, Some(selection)) => {
                selection::apply(&edit, selection, &check)?;
            }
            (Hit::Field(edit), Some(text), None) => {
                let field: IUIAutomationValuePattern = edit
                    .GetCurrentPatternAs(UIA_ValuePatternId)
                    .map_err(|_| "ocu_target")?;
                if field
                    .CurrentIsReadOnly()
                    .map_err(|_| "ocu_target")?
                    .as_bool()
                    || !field.CurrentValue().map_err(|_| "ocu_target")?.is_empty()
                {
                    return Err("ocu_target");
                }
                check()?;
                let text = BSTR::from(text.as_str());
                field.SetValue(&text).map_err(|_| "ocu_unknown")?;
                // WebView2는 값 반영이 늦을 수 있다. 입력은 한 번만 한다.
                for _ in 0..10 {
                    if stopped() {
                        break;
                    }
                    if field.CurrentValue().map_err(|_| "ocu_unknown")? == text {
                        return Ok(true);
                    }
                    sleep(Duration::from_millis(50));
                }
                return Err("ocu_unknown");
            }
            (Hit::Canvas, None, None) => canvas_action(t, wry, pt, &moves, check)?,
            _ => return Err("ocu_target"),
        }
        Ok(true)
    }
}

enum Hit {
    Button(IUIAutomationInvokePattern),
    Field(IUIAutomationElement),
    Canvas,
}

fn resolve(
    root: HWND,
    pt: POINT,
    canvas: bool,
    moves: &[POINT],
    stopped: impl Fn() -> bool,
) -> ::windows::core::Result<Hit> {
    unsafe {
        let ui: IUIAutomation2 = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
        ui.SetConnectionTimeout(1500)?;
        ui.SetTransactionTimeout(1500)?;
        let condition = ui.CreateOrCondition(
            &ui.CreatePropertyCondition(
                UIA_ControlTypePropertyId,
                &UIA_ButtonControlTypeId.0.into(),
            )?,
            &ui.CreatePropertyCondition(
                UIA_ControlTypePropertyId,
                &UIA_EditControlTypeId.0.into(),
            )?,
        )?;
        let elements = ui
            .ElementFromHandle(root)?
            .FindAll(TreeScope_Descendants, &condition)?;
        let mut found = None;
        for i in 0..elements.Length()? {
            if stopped() {
                return Err(Error::empty());
            }
            let element = elements.GetElement(i)?;
            let rect = element.CurrentBoundingRectangle()?;
            if !std::iter::once(&pt).chain(moves).any(|p| {
                p.x >= rect.left && p.x <= rect.right && p.y >= rect.top && p.y <= rect.bottom
            }) {
                continue;
            }
            if canvas || found.is_some() || !inside(rect, pt) {
                return Err(Error::empty());
            }
            found = Some((element, rect));
        }
        let mut hit = ui.ElementFromPoint(pt)?;
        // 첫 조회는 편집 요소 대신 문서만 반환하기도 한다. 실제 입력 전 한 번 재확인한다.
        if hit.CurrentControlType()? == UIA_DocumentControlTypeId {
            sleep(Duration::from_millis(75));
            if stopped() {
                return Err(Error::empty());
            }
            hit = ui.ElementFromPoint(pt)?;
        }
        if canvas {
            let kind = hit.CurrentControlType()?;
            if (kind != UIA_ImageControlTypeId && kind != UIA_DocumentControlTypeId)
                || !inside(hit.CurrentBoundingRectangle()?, pt)
                || !hit.CurrentIsEnabled()?.as_bool()
                || hit.CurrentIsOffscreen()?.as_bool()
                || hit.CurrentIsPassword()?.as_bool()
            {
                return Err(Error::empty());
            }
            let bounds = hit.CurrentBoundingRectangle()?;
            for &p in moves {
                if stopped()
                    || !inside(bounds, p)
                    || !ui
                        .CompareElements(&hit, &ui.ElementFromPoint(p)?)?
                        .as_bool()
                {
                    return Err(Error::empty());
                }
            }
            return Ok(Hit::Canvas);
        }
        let (element, rect) = found.ok_or_else(Error::empty)?;
        let hit = ui.CreateTreeWalker(&condition)?.NormalizeElement(&hit)?;
        if !ui.CompareElements(&element, &hit)?.as_bool()
            || element.CurrentBoundingRectangle()? != rect
            || !element.CurrentIsEnabled()?.as_bool()
            || element.CurrentIsOffscreen()?.as_bool()
            || element.CurrentIsPassword()?.as_bool()
        {
            return Err(Error::empty());
        }
        let kind = element.CurrentControlType()?;
        if kind == UIA_ButtonControlTypeId {
            Ok(Hit::Button(
                element.GetCurrentPatternAs(UIA_InvokePatternId)?,
            ))
        } else if kind == UIA_EditControlTypeId {
            Ok(Hit::Field(element))
        } else {
            Err(Error::empty())
        }
    }
}

mod selection;

fn canvas_action(
    t: &Target,
    wry: HWND,
    pt: POINT,
    moves: &[POINT],
    check: impl Fn() -> Result<(), &'static str>,
) -> Result<(), &'static str> {
    let root = HWND(t.window as _);
    let host = child(wry, pt)?.0;
    let widget = child(host, pt)?.0;
    let (render, local) = child(widget, pt)?;
    let browser = pid(widget);
    if class(host)? != "Chrome_WidgetWin_0"
        || pid(host) != t.pid
        || class(widget)? != "Chrome_WidgetWin_1"
        || class(render)? != "Chrome_RenderWidgetHostHWND"
        || pid(render) != browser
        || local.x > 32767
        || local.y > 32767
    {
        return Err("ocu_target");
    }
    if !super::win::webview_child(t, browser) {
        return Err("ocu_target");
    }
    unsafe {
        let position = |p: POINT| {
            check()?;
            let (leaf, at) = child(widget, p)?;
            if GetForegroundWindow() != root
                || WindowFromPoint(p) != render
                || child(root, p)?.0 != wry
                || child(wry, p)?.0 != host
                || child(host, p)?.0 != widget
                || leaf != render
                || pid(render) != browser
                || pid(host) != t.pid
                || at.x > 32767
                || at.y > 32767
                || at.x - local.x != p.x - pt.x
                || at.y - local.y != p.y - pt.y
            {
                return Err("ocu_target");
            }
            Ok(LPARAM((at.x | at.y << 16) as isize))
        };
        let send = |msg, keys, at| {
            if pid(widget) != browser
                || GetAncestor(widget, GA_ROOT) != root
                || GetParent(widget).ok() != Some(host)
                || SendMessageTimeoutW(
                    widget,
                    msg,
                    WPARAM(keys),
                    at,
                    SMTO_BLOCK | SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT,
                    500,
                    None,
                )
                .0 == 0
            {
                return Err("ocu_unknown");
            }
            Ok(())
        };
        for &p in moves {
            position(p)?;
        }
        let mut last = position(pt)?;
        // 누른 뒤에는 중지, 창 전환이나 전송 실패 때도 원래 창에만 마지막 위치에서 놓기를 시도한다.
        let result = (|| {
            send(WM_LBUTTONDOWN, 1, last)?;
            for &p in moves {
                sleep(Duration::from_millis(35));
                super::validate(t)?;
                let next = position(p)?;
                send(WM_MOUSEMOVE, 1, next)?;
                last = next;
            }
            Ok::<_, &'static str>(())
        })();
        send(WM_LBUTTONUP, 0, last)?;
        result.map_err(|_| "ocu_unknown")
    }
}
