(() => {
  if (globalThis.officeBrowser) return;
  const interactive = 'a[href],button,input,select,textarea,[role=button],[role=link],[role=tab],[role=checkbox],[role=menuitem],[contenteditable]:not([contenteditable=false]),summary';
  const clean = (text, limit) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, limit);
  let refs = [];

  function bounds(element) {
    if (!element.isConnected || !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return null;
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    let { left, top, right, bottom } = rect;
    let win = element.ownerDocument.defaultView;
    while (win) {
      left = Math.max(0, left);
      top = Math.max(0, top);
      right = Math.min(win.innerWidth, right);
      bottom = Math.min(win.innerHeight, bottom);
      if (right <= left || bottom <= top) return null;
      const frame = win.frameElement;
      if (!frame) return win === window ? { x: (left + right) / 2, y: (top + bottom) / 2 } : null;
      if (!frame.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return null;
      const box = frame.getBoundingClientRect();
      const sx = box.width / frame.offsetWidth;
      const sy = box.height / frame.offsetHeight;
      left = box.left + (frame.clientLeft + left) * sx;
      right = box.left + (frame.clientLeft + right) * sx;
      top = box.top + (frame.clientTop + top) * sy;
      bottom = box.top + (frame.clientTop + bottom) * sy;
      win = frame.ownerDocument.defaultView;
    }
    return null;
  }

  function snapshot() {
    refs = [];
    const lines = [];
    const text = [];
    let used = 0;
    let count = 0;
    let textLength = 0;
    function walk(root) {
      if (!root) return;
      for (const element of root.children) {
        if (element.matches('script,style,template,noscript,[hidden]')) continue;
        if (element.matches(interactive) && bounds(element)) {
          count++;
          const password = element.matches('input[type=password]');
          const label = clean(element.getAttribute('aria-label') || element.labels?.[0]?.innerText ||
            element.getAttribute('placeholder') || element.innerText || element.getAttribute('title'), 140);
          const value = !password && element.matches('input:not([type=file]),textarea,select') ? clean(element.value, 100) : '';
          const kind = password ? 'input password' : element.getAttribute('role') || element.localName;
          const line = [count, kind, label && JSON.stringify(label), value && JSON.stringify(value)].filter(Boolean).join(' ');
          if (used + line.length + 1 <= 5500 && refs.length === count - 1) {
            refs.push(element);
            lines.push(line);
            used += line.length + 1;
          }
        }
        if (textLength < 6000 && !element.matches('input,textarea,select') && bounds(element)) {
          for (const node of element.childNodes) {
            if (node.nodeType !== 3) continue;
            const part = clean(node.textContent, 6000 - textLength);
            if (part) {
              text.push(part);
              textLength += part.length + 1;
            }
          }
        }
        walk(element.shadowRoot);
        if (element.localName === 'iframe' && bounds(element)) walk(element.contentDocument);
        walk(element);
      }
    }
    walk(document);
    const omitted = count - refs.length;
    if (omitted) lines.push(`나머지 요소 ${omitted}개`);
    const heading = clean(document.title, 240);
    const outline = [heading && `제목: ${heading}`, ...lines].filter(Boolean).join('\n');
    const body = clean(text.join(' '), Math.max(0, 6000 - outline.length - 4));
    return { title: heading, outline: [outline, body && `글: ${body}`].filter(Boolean).join('\n').slice(0, 6000) };
  }

  function resolve(ref, focus) {
    const element = refs[ref - 1];
    const point = element && bounds(element);
    if (!point) return null;
    if (focus) {
      if (!element.matches('input:not([type=file]),textarea,[contenteditable]:not([contenteditable=false])') ||
          element.disabled || element.readOnly) return null;
      element.focus({ preventScroll: true });
      if (element.getRootNode().activeElement !== element) return null;
      if (typeof element.select === 'function') element.select();
      else if (element.isContentEditable) {
        const selection = element.ownerDocument.getSelection();
        selection.selectAllChildren(element);
      }
    }
    return point;
  }
  globalThis.officeBrowser = { snapshot, resolve };
})()
