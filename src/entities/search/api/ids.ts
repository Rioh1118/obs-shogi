export type FileId = number;
type Gen = number;
type NodeId = number;
/** 局面検索の番号。Rust が、検索のたびに大きい値を割り当てる */
export type RequestId = number;

export type ForkPointer = {
  te: number;
  forkIndex: number;
};

export type Occurrence = {
  fileId: FileId;
  gen: Gen;
  nodeId: NodeId;
};

export type FilePathEntry = {
  fileId: FileId;
  absPath: string;
};

/**
 * 索引に記録した、棋譜の中の位置。棋譜の位置に移動する場合は {@link cursorFromLite} で変換する。
 */
export type CursorLite = {
  tesuu: number;
  forkPointers: ForkPointer[];
};

/**
 * 局面検索のヒット。`cursor` は索引を作成した時点の棋譜の位置なので、現在のファイルでは、同じ
 * 局面ではない場合がある。
 */
export type PositionHit = {
  occ: Occurrence;
  cursor: CursorLite;
};
