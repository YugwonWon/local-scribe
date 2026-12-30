// LocalScribe가 turbo-fieldfare에 더한 파일이다 (desktop/scripts/build-llm.sh). 원본에는 없다.
//
// 이 프로그램을 띄운 쪽이 강제로 종료되면 함께 끝난다. 그러지 않으면 모델을 쥔 서버나 받던 프로그램이
// 주인 없이 남아 메모리를 차지하거나 다음 받기를 막는다.
// TURBO_FIELDFARE_PARENT_PID가 없으면 아무 일도 하지 않는다 — 원본과 똑같이 동작한다.

import Darwin
import Dispatch
import Foundation

func exitWithParent() -> DispatchSourceProcess? {
    guard let text = ProcessInfo.processInfo.environment["TURBO_FIELDFARE_PARENT_PID"],
          let parent = pid_t(text) else { return nil }
    guard getppid() == parent else { exit(0) }
    let source = DispatchSource.makeProcessSource(
        identifier: parent, eventMask: .exit, queue: .global())
    source.setEventHandler { @Sendable in _exit(0) }
    source.resume()
    // 지켜보기 시작하는 사이에 이미 끝났을 수 있다.
    if getppid() != parent { exit(0) }
    return source
}
