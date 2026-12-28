type AnalysisWaits = {
  restartDebounceMs: number;
  resultFlushMs: number;
};

const PRODUCTION: AnalysisWaits = {
  restartDebounceMs: 100,
  resultFlushMs: 80,
};

let current: AnalysisWaits = PRODUCTION;

/** 現在の待ち時間を返す。単位はミリ秒である。`shortenWaits` を呼び出した後は、短縮した値を返す */
export const waits = (): AnalysisWaits => current;

const TEST_SCALE = 4;

/** テスト用に、全部の待ち時間を同じ比率で短縮して、元の値に戻す関数を返す */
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
