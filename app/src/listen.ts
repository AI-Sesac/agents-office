export function listen<K extends keyof WindowEventMap>(target: Window, type: K, fn: (event: WindowEventMap[K]) => void, capture?: boolean): () => void;
export function listen<K extends keyof DocumentEventMap>(target: Document, type: K, fn: (event: DocumentEventMap[K]) => void, capture?: boolean): () => void;
export function listen<K extends keyof MediaQueryListEventMap>(target: MediaQueryList, type: K, fn: (event: MediaQueryListEventMap[K]) => void, capture?: boolean): () => void;
export function listen(target: EventTarget, type: string, fn: EventListenerOrEventListenerObject, capture?: boolean): () => void;
export function listen<E extends Event>(target: EventTarget, type: string, fn: ((event: E) => void) | EventListenerObject, capture?: boolean): () => void {
  const listener = fn as EventListenerOrEventListenerObject;
  // Node 22는 true를 직접 넘기면 캡처 리스너를 해제하지 못한다.
  const options = capture === undefined ? undefined : { capture };
  target.addEventListener(type, listener, options);
  return () => target.removeEventListener(type, listener, options);
}
