export type OpenProjectInput = {
  rootDir: string;
};

export type OpenProjectOutput = {
  totalFiles: number;
};

/**
 * 局面検索の条件。`chunkSize` は、1回のイベントで受け取るヒットの最大の数である。Rust は1から
 * 10,000までの範囲に変更して使用する。
 */
export type SearchPositionInput = {
  sfen: string;
  chunkSize: number;
};

export type SearchPositionOutput = {
  requestId: number;
};

export type CancelSearchInput = {
  requestId: number;
};
