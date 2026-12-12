import fs from 'node:fs';
import path from 'node:path';

// 사용자가 넣었거나 이전 언어로 저장된 값은 바뀌지 않는다.
const userText = [
  '#rooms .room b', '#topic', '[aria-labelledby="delete-title"] strong', // 방 이름
  '#rooms .room small', '.map-list .text', // 이전 대화의 미리보기
  '#log .bubble', '#log [data-app-line]', '#log .quote span', '#log .blocked pre', // 기존 대화와 도구 원문
  '.chip b', '#at-list', '#new-folder', '#settings-base', '#file-details li', // 파일 이름과 경로
  '#cards .card > b span', '#cards pre', '#cards .files', // AI가 쓴 요약과 실행 원문
  '#log .note', '#problem pre', // AI 작업과 Rust/CLI 오류 원문
].join(', ');

// 언어 이름은 그 언어로 쓴다. 영어 화면에서도 한국어를 찾아 돌아갈 수 있다.
const nativeLanguageLabel = '#settings-lang [data-item="ko"]';

export const hasHangul = value => /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(value);

// 켜진 화면에서 차지해야 하는 최소 높이를 검사한다.
const requiredHeight = [
  ['.side:not([data-rail]):has(.room)', '#rooms', '.room'],
  ['#part-talk:not(:has(.sample-actions))', '#msg'],
  ['.sheet', 'button.primary'],
];

export async function inspectScreen(p, filename, { scope = 'body', checkHangul = true, required = [] } = {}) {
  await p.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  // 방 주제는 권한 목록의 제목이나 버튼 이름(`<주제>: Revoke ...`)에도 섞여 나온다. 글에서 지우고 본다.
  const topics = checkHangul ? (await p.evaluate("window.__TAURI__.core.invoke('room_list')")).map(room => room.topic).filter(Boolean).sort((a, b) => b.length - a.length) : [];
  const issues = await p.evaluate(`(() => {
    const excluded = ${JSON.stringify(userText)};
    const topics = ${JSON.stringify(topics)};
    const withoutTopics = value => topics.reduce((text, topic) => text.split(topic).join(''), value ?? '');
    const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible'
      && !el.closest('dialog:not([open])');
    const selector = el => el.id ? '#' + CSS.escape(el.id)
      : (el.parentElement?.closest('[id]')?.id ? '#' + CSS.escape(el.parentElement.closest('[id]').id) + ' ' : '')
        + el.localName + [...el.classList].map(c => '.' + CSS.escape(c)).join('');
    const direct = el => [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join(' ').trim();
    const results = [];
    const root = document.querySelector(${JSON.stringify(scope)});
    for (const el of root.querySelectorAll('*')) {
      if (!visible(el) || el.closest(excluded) || el.closest('svg, canvas')) continue;
      const label = direct(el);
      const fields = [label, el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('placeholder')];
      if (${checkHangul} && !el.closest(${JSON.stringify(nativeLanguageLabel)})) {
        for (const value of new Set(fields)) {
          if ((${hasHangul.toString()})(withoutTopics(value))) results.push(selector(el) + ' Hangul: ' + value);
        }
      }
      const text = el.matches('button, label, summary, select') ? el.selectedOptions?.[0]?.textContent ?? el.innerText?.trim() : label;
      if (!text || el.closest('.sr-only')) continue;
      const style = getComputedStyle(el);
      const range = document.createRange();
      const words = [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      const lines = words.flatMap(node => {
        range.selectNodeContents(node);
        return [...range.getClientRects()];
      });
      // 안쪽 요소 자체가 맞아도 상태 줄처럼 바깥 칸에서 자를 수 있다.
      let scrolledX = false;
      let scrolledY = false;
      for (let parent = el; parent && parent !== document.body; parent = parent.parentElement) {
        const css = getComputedStyle(parent);
        const bounds = parent.getBoundingClientRect();
        const left = bounds.left + parent.clientLeft;
        const top = bounds.top + parent.clientTop;
        scrolledX ||= /auto|scroll/.test(css.overflowX);
        scrolledY ||= /auto|scroll/.test(css.overflowY);
        const cutX = !scrolledX && parent.clientWidth && /hidden|clip/.test(css.overflowX);
        const cutY = !scrolledY && parent.clientHeight && /hidden|clip/.test(css.overflowY);
        if (lines.some(line => (cutX && (line.left < left - 1 || line.right > left + parent.clientWidth + 1)) ||
                               (cutY && (line.top < top - 1 || line.bottom > top + parent.clientHeight + 1)))) {
          results.push(selector(el) + ' clipped by ' + selector(parent) + ': ' + text);
          break;
        }
      }
      if ((el.clientWidth && el.scrollWidth > el.clientWidth + 1) ||
          (el.clientHeight && (el.matches('button, label, select') || /hidden|clip/.test(style.overflowY))
            && el.scrollHeight > el.clientHeight + 1)) {
        results.push(selector(el) + ' overflow [' + el.clientWidth + 'x' + el.clientHeight +
          ' → ' + el.scrollWidth + 'x' + el.scrollHeight + ']: ' + text);
      }
    }
    // 넓어진 칸이 창 전체를 가로로 밀어도 글 하나하나는 맞아 보인다. 창과 시트의 가로 스크롤을 따로 본다.
    const panels = 'dialog[open], .sheet, .sheet .new-cols' + (${Boolean(required.length)} ? ', .tour-card, #log, #info, #map-list ul' : '');
    for (const el of [document.scrollingElement, root, ...root.querySelectorAll(panels)]) {
      if (el && visible(el) && el.scrollWidth > el.clientWidth + 1) {
        results.push(selector(el) + ' horizontal scroll [' + el.clientWidth + ' → ' + el.scrollWidth + ']');
      }
    }
    const visibleHeight = el => {
      if (!visible(el)) return 0;
      const rect = el.getBoundingClientRect();
      if (rect.width < 1) return 0;
      let top = Math.max(rect.top, 0);
      let bottom = Math.min(rect.bottom, innerHeight);
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowY === 'visible') continue;
        const edge = parent.getBoundingClientRect().top + parent.clientTop;
        top = Math.max(top, edge);
        bottom = Math.min(bottom, edge + parent.clientHeight);
      }
      return Math.max(0, bottom - top);
    };
    for (const target of ${JSON.stringify(required)}) {
      const els = [...root.querySelectorAll(target)];
      if (!els.length) results.push(target + ' missing');
      if (${checkHangul} && target === '#live .note' && els.some(el => (${hasHangul.toString()})(el.textContent))) {
        results.push(target + ' Hangul: ' + els[0].textContent);
      }
      if (els.length && !els.some(el => visibleHeight(el) >= el.getBoundingClientRect().height - 1 && visibleHeight(el) >= 1)) {
        results.push(target + ' is outside the visible area');
      }
    }
    for (const [container, target, row] of ${JSON.stringify(requiredHeight)}) {
      for (const area of document.querySelectorAll(container)) {
        if (!root.contains(area) || area.closest('dialog:not([open])')) continue;
        const elements = [...area.querySelectorAll(target)].filter(el => !el.closest('dialog:not([open])'));
        if (!elements.length && container !== '.sheet') results.push(target + ' missing in ' + container);
        const firstRow = row && area.querySelector(row);
        // 미리보기가 붙은 방도 제목 한 줄과 행의 여백을 기준으로 본다.
        const rowStyle = firstRow && getComputedStyle(firstRow);
        const rowHeight = firstRow && (firstRow.querySelector('b').getBoundingClientRect().height
          + parseFloat(rowStyle.paddingTop) + parseFloat(rowStyle.paddingBottom));
        for (const el of elements) {
          const style = getComputedStyle(el);
          const textHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize);
          const minimum = rowHeight || textHeight;
          const height = visibleHeight(el);
          if (height < 1 || height < minimum - 1) {
            results.push(selector(el) + ' visible height [' + height.toFixed(1) + ' < ' + minimum.toFixed(1) + ']');
          }
        }
      }
    }
    return [...new Set(results)];
  })()`);
  const shotDir = process.env.OFFICE_SHOT_DIR ?? 'e2e';
  fs.mkdirSync(shotDir, { recursive: true });
  await p.screenshot({ path: path.join(shotDir, filename) });
  return issues;
}
