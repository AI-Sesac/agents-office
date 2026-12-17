use super::*;

// 키 입력 없이 UI Automation의 문자 경계를 이동한다. 대조한 글은 밖으로 내보내지 않는다.
pub(super) fn apply(
    edit: &IUIAutomationElement,
    selection: &Selection,
    check: impl Fn() -> Result<(), &'static str>,
) -> Result<(), &'static str> {
    let (pattern, range) = prepare(edit, selection).map_err(|_| "ocu_target")?;
    unsafe {
        check()?;
        let focused = || {
            edit.CurrentHasKeyboardFocus()
                .map(|v| v.as_bool())
                .map_err(|_| "ocu_target")
        };
        if !focused()? {
            edit.SetFocus().map_err(|_| "ocu_target")?;
            for _ in 0..10 {
                check()?;
                if focused()? {
                    break;
                }
                sleep(Duration::from_millis(40));
            }
        }
        check()?;
        if !focused()?
            || edit
                .CurrentIsPassword()
                .map_err(|_| "ocu_target")?
                .as_bool()
        {
            return Err("ocu_target");
        }
        range.Select().map_err(|_| "ocu_unknown")?;
        for _ in 0..10 {
            check().map_err(|_| "ocu_unknown")?;
            if !focused()?
                || edit
                    .CurrentIsPassword()
                    .map_err(|_| "ocu_unknown")?
                    .as_bool()
            {
                return Err("ocu_unknown");
            }
            if verified(&pattern, &range).unwrap_or(false) {
                return Ok(());
            }
            sleep(Duration::from_millis(40));
        }
    }
    Err("ocu_unknown")
}

fn prepare(
    edit: &IUIAutomationElement,
    selection: &Selection,
) -> ::windows::core::Result<(IUIAutomationTextPattern, IUIAutomationTextRange)> {
    let start = TextPatternRangeEndpoint_Start;
    let end = TextPatternRangeEndpoint_End;
    unsafe {
        let pattern: IUIAutomationTextPattern = edit.GetCurrentPatternAs(UIA_TextPatternId)?;
        let range = pattern.DocumentRange()?;
        if let Selection::Range([from, to]) = *selection {
            // WebView2의 문자 이동은 입력칸 끝을 지나서도 성공할 수 있다.
            let original = range.GetText(131072)?;
            let original = String::from_utf16(&original).map_err(|_| Error::empty())?;
            let length = original.chars().count();
            if from >= to || to as usize > length {
                return Err(Error::empty());
            }
            let count = i32::from(to) - i32::from(from);
            if from > 0
                && range.MoveEndpointByUnit(start, TextUnit_Character, from.into())?
                    != i32::from(from)
            {
                return Err(Error::empty());
            }
            if (to as usize) < length {
                range.MoveEndpointByRange(end, &range, start)?;
                if range.MoveEndpointByUnit(end, TextUnit_Character, count)? != count {
                    return Err(Error::empty());
                }
            }
            let wanted = original
                .chars()
                .skip(from as usize)
                .take(count as usize)
                .collect::<String>();
            if !range
                .GetText(131072)?
                .iter()
                .copied()
                .eq(wanted.encode_utf16())
            {
                return Err(Error::empty());
            }
        }
        if range.CompareEndpoints(start, &range, end)? >= 0 {
            return Err(Error::empty());
        }
        Ok((pattern, range))
    }
}

// WebView2는 마지막 글자 뒤의 같은 위치를 서로 다른 끝점으로 보고할 수 있다.
fn verified(
    pattern: &IUIAutomationTextPattern,
    expected: &IUIAutomationTextRange,
) -> ::windows::core::Result<bool> {
    unsafe {
        let spans = pattern.GetSelection()?;
        if spans.Length()? != 1 {
            return Ok(false);
        }
        let actual = spans.GetElement(0)?;
        if expected.Compare(&actual)?.as_bool() {
            return Ok(true);
        }
        let start = TextPatternRangeEndpoint_Start;
        if expected.CompareEndpoints(start, &actual, start)? != 0 {
            return Ok(false);
        }
        let text = expected.GetText(65536)?;
        Ok(!text.is_empty() && text.len() < 65536 && text == actual.GetText(65536)?)
    }
}
