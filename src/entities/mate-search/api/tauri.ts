import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toOptionValues, type EngineRuntimeConfig } from "@/entities/engine";
import { subscribeAll } from "@/shared/api/event/subscribeAll";
import {
  EVT_MATE_SEARCH_ENGINE_ENDED,
  EVT_MATE_SEARCH_FINISHED,
  EVT_MATE_SEARCH_UPDATE,
  type MateSearchFinished,
  type MateSearchUpdate,
  type MateStartFailure,
} from "@/shared/api/wire.gen";

/** 詰み探索の番号。`startMateSearch` の戻り値と、途中経過と完了のイベントを照合する */
export type MateSessionId = MateSearchUpdate["sessionId"];

export type MateStartFailureKind = MateStartFailure["kind"];

type StartMateSearchArgs = {
  engine: EngineRuntimeConfig;
  position: string;
  limitMs: number | null;
};

/**
 * 詰み探索を開始して、探索の番号を返す。検討の探索を実行している場合は、Rust が先に中断する。
 * `position` は盤の局面の SFEN で、`limitMs` の `null` は上限時間がないことを表す。
 *
 * 途中経過と完了のイベントは、この関数の完了より先に届く場合がある。失敗の種類は {@link
 * asMateStartFailureKind} で取得する。
 */
export async function startMateSearch({
  engine,
  position,
  limitMs,
}: StartMateSearchArgs): Promise<MateSessionId> {
  return await invoke("start_mate_search", {
    enginePath: engine.enginePath,
    values: toOptionValues(engine),
    evalPath: engine.evalPath,
    book: engine.book,
    position,
    limitMs,
  });
}

/**
 * 詰み探索を中止する。完了のイベントを発行した後に完了する。探索を実行していない場合は、何も
 * 実行しない。
 */
export async function stopMateSearch(): Promise<void> {
  return await invoke("stop_mate_search");
}

const START_FAILURE_KINDS = {
  analysisUnresponsive: true,
  engineFailed: true,
  superseded: true,
  refused: true,
} satisfies Record<MateStartFailureKind, true>;

/** `startMateSearch` が失敗した原因を返す。Rust が返した値ではない場合は `refused` を返す */
export function asMateStartFailureKind(error: unknown): MateStartFailureKind {
  const kind =
    typeof error === "object" && error !== null && "kind" in error ? error.kind : undefined;
  return typeof kind === "string" && Object.prototype.hasOwnProperty.call(START_FAILURE_KINDS, kind)
    ? (kind as MateStartFailureKind)
    : "refused";
}

type MateEventListeners = {
  onUpdate: (update: MateSearchUpdate) => void;
  onFinished: (finished: MateSearchFinished) => void;
  onEngineEnded: () => void;
};

/**
 * 詰み探索のイベントをリッスンして、解除する関数を返す。全部の探索のイベントを受け取るので、
 * 受け取る側で `sessionId` を照合する。`onEngineEnded` は、使用されていない詰将棋エンジンの
 * プロセスを Rust が終了した場合に呼び出す。
 */
export function setupMateEventListeners({
  onUpdate,
  onFinished,
  onEngineEnded,
}: MateEventListeners): Promise<() => void> {
  return subscribeAll([
    () => listen<MateSearchUpdate>(EVT_MATE_SEARCH_UPDATE, (e) => onUpdate(e.payload)),
    () => listen<MateSearchFinished>(EVT_MATE_SEARCH_FINISHED, (e) => onFinished(e.payload)),
    () => listen<null>(EVT_MATE_SEARCH_ENGINE_ENDED, () => onEngineEnded()),
  ]);
}
