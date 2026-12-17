// 고정된 로컬 스크립트다. 창 목록은 승인 화면에서만 사용한다.
ObjC.import("AppKit");
ObjC.import("CoreGraphics");
function run(args) {
  const unwrap = ref => ObjC.deepUnwrap(ObjC.castRefToObject(ref));
  const session = unwrap($.CGSessionCopyCurrentDictionary());
  if (!session.kCGSSessionOnConsoleKey || !session.kCGSessionLoginDoneKey || session.CGSSessionScreenIsLocked)
    throw new Error("locked");
  const front = $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier;
  const list = [];
  // 화면에 보이는 창에서 바탕 화면은 제외한다.
  for (const w of unwrap($.CGWindowListCopyWindowInfo(17, 0))) {
    const pid = w.kCGWindowOwnerPID;
    if (w.kCGWindowLayer !== 0 || !w.kCGWindowAlpha || (args.length && Number(args[0]) !== pid)) continue;
    const proc = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
    if (!proc || proc.isNil() || Number(proc.activationPolicy) !== 0) continue;
    const path = ObjC.unwrap(proc.executableURL.path);
    const app = ObjC.unwrap(proc.bundleIdentifier);
    if (!app || !path) continue;
    const b = w.kCGWindowBounds;
    list.push({ app, path, pid, started: 0, window: w.kCGWindowNumber, title: (w.kCGWindowName || "").slice(0, 200),
      bounds: [b.X, b.Y, b.Width, b.Height].map(Math.round) });
  }
  const top = list.find(w => w.pid === front);
  return JSON.stringify({front, window: top ? top.window : 0, list});
}
