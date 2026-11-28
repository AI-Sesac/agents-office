// 실제 포인터로 좌표들을 차례로 클릭한다. 인자: x1 y1 x2 y2 ...
import ApplicationServices
import Foundation
let a = CommandLine.arguments.dropFirst().compactMap { Double($0) }
let home = CGEvent(source: nil)!.location
func post(_ t: CGEventType, _ p: CGPoint) {
    CGEvent(mouseEventSource: CGEventSource(stateID: .hidSystemState), mouseType: t, mouseCursorPosition: p, mouseButton: .left)!.post(tap: .cghidEventTap)
}
for i in stride(from: 0, to: a.count - 1, by: 2) {
    let p = CGPoint(x: a[i], y: a[i + 1])
    post(.mouseMoved, p); usleep(200_000); post(.leftMouseDown, p); usleep(80_000); post(.leftMouseUp, p); usleep(700_000)
}
post(.mouseMoved, home)
