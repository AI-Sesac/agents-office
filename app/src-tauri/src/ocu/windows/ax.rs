use core_foundation::{
    base::{CFType, CFTypeID, CFTypeRef, TCFType},
    string::{CFString, CFStringRef},
};
use std::ptr;
pub(super) type Result<T> = std::result::Result<T, &'static str>;
#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn AXUIElementCreateSystemWide() -> CFTypeRef;
    fn AXUIElementCreateApplication(pid: i32) -> CFTypeRef;
    fn AXUIElementGetTypeID() -> CFTypeID;
    fn AXUIElementGetPid(el: CFTypeRef, pid: *mut i32) -> i32;
    fn AXUIElementCopyElementAtPosition(el: CFTypeRef, x: f32, y: f32, out: *mut CFTypeRef) -> i32;
    fn AXUIElementCopyAttributeValue(el: CFTypeRef, key: CFStringRef, out: *mut CFTypeRef) -> i32;
    fn AXUIElementSetAttributeValue(el: CFTypeRef, key: CFStringRef, value: CFTypeRef) -> i32;
    fn AXUIElementSetMessagingTimeout(el: CFTypeRef, timeout: f32) -> i32;
    fn AXValueGetTypeID() -> CFTypeID;
    fn AXValueGetValue(value: CFTypeRef, kind: u32, out: *mut std::ffi::c_void) -> u8;
}

// Create와 Copy가 넘긴 참조만 인수한다.
pub(super) unsafe fn owned(raw: CFTypeRef) -> Result<CFType> {
    if raw.is_null() {
        return Err("ocu_target");
    }
    Ok(unsafe { CFType::wrap_under_create_rule(raw) })
}

pub(super) fn element(el: CFType, pid: i32) -> Result<CFType> {
    let mut owner = 0;
    unsafe {
        if el.type_of() != AXUIElementGetTypeID()
            || AXUIElementGetPid(el.as_CFTypeRef(), &mut owner) != 0
            || owner != pid
            || AXUIElementSetMessagingTimeout(el.as_CFTypeRef(), 0.5) != 0
        {
            return Err("ocu_target");
        }
    }
    Ok(el)
}

pub(super) fn attribute(el: &CFType, key: &str) -> Result<Option<CFType>> {
    let mut out = ptr::null();
    unsafe {
        match AXUIElementCopyAttributeValue(
            el.as_CFTypeRef(),
            CFString::new(key).as_concrete_TypeRef(),
            &mut out,
        ) {
            0 => owned(out).map(Some),
            -25205 | -25212 => Ok(None), // 미지원 또는 값 없음
            _ => Err("ocu_target"),
        }
    }
}

pub(super) fn get(el: &CFType, key: &str) -> Result<CFType> {
    attribute(el, key)?.ok_or("ocu_target")
}

pub(super) fn set(el: &CFType, key: &str, v: &CFType) -> Result<()> {
    if unsafe {
        AXUIElementSetAttributeValue(
            el.as_CFTypeRef(),
            CFString::new(key).as_concrete_TypeRef(),
            v.as_CFTypeRef(),
        )
    } != 0
    {
        return Err("ocu_unknown");
    }
    Ok(())
}

pub(super) fn text(el: &CFType, key: &str) -> Result<CFString> {
    get(el, key)?
        .downcast_into::<CFString>()
        .ok_or("ocu_target")
}

pub(super) fn system() -> Result<CFType> {
    unsafe { owned(AXUIElementCreateSystemWide()) }
}
pub(super) fn application(pid: i32) -> Result<CFType> {
    element(unsafe { owned(AXUIElementCreateApplication(pid))? }, pid)
}
pub(super) fn hit(system: &CFType, pid: i32, x: f32, y: f32) -> Result<CFType> {
    let mut out = ptr::null();
    unsafe {
        if AXUIElementCopyElementAtPosition(system.as_CFTypeRef(), x, y, &mut out) != 0 {
            return Err("ocu_target");
        }
        element(owned(out)?, pid)
    }
}
// kind와 out의 타입은 AXValue.h의 대응 관계를 따른다.
pub(super) unsafe fn read_value<T>(v: &CFType, kind: u32, out: &mut T) -> bool {
    unsafe {
        v.type_of() == AXValueGetTypeID()
            && AXValueGetValue(v.as_CFTypeRef(), kind, std::ptr::from_mut(out).cast()) != 0
    }
}
