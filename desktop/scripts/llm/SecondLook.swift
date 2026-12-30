// LocalScribe가 turbo-fieldfare에 더한 파일이다 (desktop/scripts/build-llm.sh). 원본에는 없다.
//
// 4비트로 줄인 Gemma 4 26B는 드물게 길을 잃는다(긴 회의 요약에서 글자 조각 100~300개에 하나쯤). 그 자리에서만
// 모든 낱말의 점수가 바닥으로 떨어져 "2월 2일"이 "2월 s일"이, "재논의"가 "재논합"이 되고, 그럴듯한 틀린
// 숫자가 되기도 한다("1월 15일"이 "1월 5일"로). 공식 구현(mlx_lm)으로 32비트로 계산해도 같은 자리에서
// 무너지므로 계산이 틀린 것은 아니다.
//
// 쓰던 낱말 앞에 빈칸을 하나 넣고 낱말을 다시 읽히면 점수가 돌아온다. 그래도 무너져 있으면 마지막 글자를 한 번
// 더 읽힌다. 다음 글자를 고르는 데만 쓰고 원래대로 되돌리므로 답의 글과 읽어 둔 대화가 어긋나지 않고, 이어
// 묻기도 그대로 된다.

import Foundation
import Metal

enum SecondLook {
    /// 최고 점수가 이보다 낮고 2순위와도 가까우면 무너진 것이다. 보통은 최고 점수가 30점 안팎이고, 드물게
    /// 낮더라도 2순위와는 멀리 떨어져 있다.
    private static let lowest: Float16 = 11
    private static let margin: Float16 = 5

    /// `history`까지 읽은 점수가 무너졌으면 다시 읽은 점수로 바꾼다. `position`은 다음 글자의 자리다.
    ///
    /// 이 함수 안에서는 클로저를 받는 함수(`Data.withUnsafeBytes` 등)를 부르지 않는다. Swift 6.3.3이 비동기 함수에서
    /// 그런 코드를 잘못 만드는 일이 있다. 오류가 없는데도 있는 줄 알고 빠져나가, 답이 영영 끝나지 않았다.
    static func recover(_ producer: any LogitProducer, tokenizer: GFTokenizer, history: [Int32], position: Int,
                        scratch: RawCompletionScratch) async throws {
        let logits = scratch.logits
        guard isLost(logits), let last = history.last,
              let runner = producer as? RealForwardRunner, !runner.usesFusedGreedyHead,
              position < runner.maxContext
        else { return }
        let word = lastWord(history, tokenizer), space = tokenizer.encode(" ", addBOS: false)
        let start = position - word.count, before = best(logits)
        guard space.count == 1, runner.kv?.canRewind(to: start) == true else { return }

        try runner.rewind(to: start)
        try await runner.produce(token: space[0], position: start, into: logits)
        for (offset, piece) in word.enumerated() {
            try await runner.produce(token: piece, position: start + 1 + offset, into: logits)
        }
        // 빈칸을 빼고 원래 자리에 다시 적는다. 이때 나온 점수는 쓰지 않는다.
        try runner.rewind(to: start)
        for (offset, piece) in word.enumerated() {
            try await runner.produce(token: piece, position: start + offset, into: scratch.probs)
        }
        if isLost(logits), canRepeat(last, tokenizer) {
            try await runner.produce(token: last, position: position, into: scratch.probs)
            try runner.rewind(to: position)
            // 여기서도 무너져 있으면 믿을 수 없다. "next Mon"이 "next Fri"가 되었다.
            if !isLost(scratch.probs) {
                logits.contents().copyMemory(from: scratch.probs.contents(), byteCount: logits.length)
            }
        }
        note(position, before, best(logits))
    }

    private static func isLost(_ logits: MTLBuffer) -> Bool {
        let first = best(logits)
        return first < lowest && first - runnerUp(logits) < margin
    }

    /// 두 번 읽히면 뜻이 달라지는 글자는 그대로 둔다. 숫자는 "1"이 "11"이 되고, 줄바꿈은 다음 묶음으로 넘어간다.
    private static func canRepeat(_ token: Int32, _ tokenizer: GFTokenizer) -> Bool {
        let text = tokenizer.decode([token])
        for scalar in text.unicodeScalars where scalar == "\n" || ("0"..."9") ~= scalar { return false }
        return !text.isEmpty
    }

    /// 쓰던 낱말의 조각들. 빈칸이나 줄바꿈으로 시작하는 조각부터 마지막 조각까지다.
    private static func lastWord(_ history: [Int32], _ tokenizer: GFTokenizer) -> [Int32] {
        var start = history.count - 1
        while start > 0, history.count - start < 8 {
            let piece = tokenizer.decode([history[start]])
            if piece.hasPrefix(" ") || piece.hasPrefix("\n") { break }
            if tokenizer.decode([history[start - 1]]).hasSuffix("\n") { break }
            start -= 1
        }
        return Array(history[start...])
    }

    /// 회의 내용은 적지 않는다.
    private static func note(_ position: Int, _ first: Float16, _ again: Float16) {
        FileHandle.standardError.write(Data("second look at \(position): \(first) -> \(again)\n".utf8))
    }

    /// 글자마다 26만 개를 훑으므로 32개씩 묶어 본다.
    private static func best(_ logits: MTLBuffer) -> Float16 {
        let scores = logits.contents(), row = MemoryLayout<SIMD32<Float16>>.size
        var top = SIMD32<Float16>(repeating: -.infinity)
        for offset in stride(from: 0, to: logits.length, by: row) {
            let next = scores.load(fromByteOffset: offset, as: SIMD32<Float16>.self)
            top.replace(with: next, where: next .> top)
        }
        return top.max()
    }

    /// 두 번째로 높은 점수
    private static func runnerUp(_ logits: MTLBuffer) -> Float16 {
        let scores = logits.contents(), one = MemoryLayout<Float16>.size
        var top = -Float16.infinity, second = -Float16.infinity
        for offset in stride(from: 0, to: logits.length, by: one) {
            let next = scores.load(fromByteOffset: offset, as: Float16.self)
            if next > top { (top, second) = (next, top) } else if next > second { second = next }
        }
        return second
    }
}
