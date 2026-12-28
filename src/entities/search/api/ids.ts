import type { FilePathEntry, SearchPositionOutput } from "@/shared/api/wire.gen";

export type FileId = FilePathEntry["fileId"];
/** 局面検索の番号。Rust が、検索のたびに大きい値を割り当てる */
export type RequestId = SearchPositionOutput["requestId"];
