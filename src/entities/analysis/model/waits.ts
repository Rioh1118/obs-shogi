/**
 * 解析の待ちの寸法
 *
 * どれも実時計で測る。偽タイマーは `act` と本物の `Promise` が噛み合わず待ちが進まないので、
 * テストは `shortenWaits` で縮める。
 */
type AnalysisWaits = {
  /** 盤が動いてから次の局面で始めるまでの猶予。連打を1本にまとめる */
  restartDebounceMs: number;
  /** 結果を画面へ反映する間引き。`info` は数十 ms 間隔で届くので、1周期に1回へまとめる */
  resultFlushMs: number;
};

/** 現物の値。アプリはこれだけを使う */
const PRODUCTION: AnalysisWaits = {
  restartDebounceMs: 100,
  resultFlushMs: 80,
};

let current: AnalysisWaits = PRODUCTION;

/** いま使う寸法を返す。読み込み時に値を取ると `shortenWaits` が効かないので、使うたびに呼ぶ。 */
export const waits = (): AnalysisWaits => current;

/** 縮める割合 */
const TEST_SCALE = 4;

/**
 * 寸法を `TEST_SCALE` 分の1に縮め、元へ戻す関数を返す。
 *
 * テストからだけ呼ぶ（`src/__tests__/testWaits.test.ts`）。全部を同じ比で縮めるので、大小の順序
 * （間引き < 猶予）は現物と同じ。後始末で必ず戻すこと。戻さないと後続のテストが縮んだ寸法で走る。
 */
export function shortenWaits(): () => void {
  const previous = current;
  current = {
    restartDebounceMs: PRODUCTION.restartDebounceMs / TEST_SCALE,
    resultFlushMs: PRODUCTION.resultFlushMs / TEST_SCALE,
  };

  return () => {
    current = previous;
  };
}
