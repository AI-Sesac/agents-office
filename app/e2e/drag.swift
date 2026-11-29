// 실제 포인터로 (sx,sy)에서 (dx,dy)까지 끌어다 놓는다. 좌표는 화면 전체 기준(주 화면 왼쪽 위가 0,0).
import ApplicationServices
import Foundation
let a = CommandLine.arguments.dropFirst().compactMap { Double($0) }
let s = CGPoint(x: a[0], y: a[1]), d = CGPoint(x: a[2], y: a[3])
let home = CGEvent(source: nil)!.location
func post(_ t: CGEventType, _ p: CGPoint) {
    let e = CGEvent(mouseEventSource: CGEventSource(stateID: .hidSystemState), mouseType: t, mouseCursorPosition: p, mouseButton: .left)!
    e.post(tap: .cghidEventTap)
}
print("trusted=\(AXIsProcessTrusted())")
post(.mouseMoved, s); usleep(250_000)
post(.leftMouseDown, s); usleep(350_000)
let n = 50
for i in 1...n {
    let t = Double(i) / Double(n)
    post(.leftMouseDragged, CGPoint(x: s.x + (d.x - s.x) * t, y: s.y + (d.y - s.y) * t)); usleep(20_000)
}
usleep(400_000); post(.leftMouseDragged, CGPoint(x: d.x + 3, y: d.y + 3)); usleep(400_000)
post(.leftMouseUp, CGPoint(x: d.x + 3, y: d.y + 3)); usleep(200_000)
post(.mouseMoved, home)
