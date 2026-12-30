// LocalScribe가 turbo-fieldfare에 더한 파일이다 (desktop/scripts/build-llm.sh). 원본에는 없다.
//
// 1시간 회의는 답을 쓰기 전에 전사를 읽는 데만 10분이 넘게 걸린다. 엔진은 어디까지 읽었는지 알지만 밖으로
// 알리지 않으므로, 기다리는 동안 보내는 신호(": ping")에 "읽은 토큰/읽을 토큰"을 함께 싣는다.
// 앞의 대화에 이어 물으면 이미 읽은 부분은 빼고 센다. 서버는 요청을 하나씩 처리하므로 값은 하나면 된다.

import os
import TurboFieldfare

enum PrefillProgress {
    private struct State {
        var cached = 0
        var done = 0
        var total = 0
    }

    private static let state = OSAllocatedUnfairLock(initialState: State())

    static func begin(_ start: RawCompletionStart, total: Int) {
        let cached = if case .resume(let tokens) = start { tokens } else { 0 }
        state.withLock { $0 = State(cached: cached, done: cached, total: total) }
    }

    static func set(done: Int) {
        state.withLock { $0.done = done }
    }

    /// 신호 뒤에 붙일 글. 아직 읽을 것이 없으면 비어 있다.
    static var suffix: String {
        let now = state.withLock { $0 }
        return now.total > now.cached ? " \(now.done - now.cached)/\(now.total - now.cached)" : ""
    }
}
