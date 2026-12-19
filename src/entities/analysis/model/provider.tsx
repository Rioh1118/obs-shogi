import { isTauri } from "@tauri-apps/api/core";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import { runtimeKeyOf, useEngine, type AnalysisResult } from "@/entities/engine";
import {
  isAnalysisStartNoEngine,
  isAnalysisStartUnreachable,
  startAnalysis as startAnalysisCore,
  stopAnalysis as stopAnalysisCore,
  type AnalysisSessionId,
  type DiscardReleasePoint,
  type QuietReleasePoint,
} from "@/entities/analysis/api/tauri";
import { setupAnalysisEventListeners } from "@/entities/analysis/api/events";
import { createCandidateCache, type CandidateCache } from "@/entities/analysis/lib/candidateCache";
import { rememberCandidates } from "@/entities/analysis/lib/rememberCandidates";
import { AnalysisContext, AnalysisStatusContext } from "@/entities/analysis/model/context";
import { analysisReducer, initialState } from "@/entities/analysis/model/reducer";
import {
  LISTENERS_FAILED_MESSAGE,
  RESTART_FAILED_MESSAGE,
  START_REFUSED_MESSAGE,
} from "@/entities/analysis/model/refusals";
import type {
  AnalysisContextType,
  AnalysisStatusContextType,
} from "@/entities/analysis/model/types";
import { useResultFlush } from "@/entities/analysis/model/useResultFlush";
import { waits } from "@/entities/analysis/model/waits";

type Props = {
  children: ReactNode;
  /** 盤の局面の SFEN。棋譜を開いていなければ `null` */
  currentSfen: string | null;
};

/**
 * 開始を頼んだ結末。ほかの断りは投げる（文は経路ごとに違う）。
 *
 * - `held`: セッションを持った
 * - `finished`: 開始の応答より先に探索の完了が届いた。セッションはもう Rust に無いので持たない
 * - `superseded`: 往復の間に要らなくなった（■、次の要求、読む局面の消失、アンマウント）
 * - `engine-gone`: 往復の間にエンジンが入れ替わった。読み直せば次のエンジンが読む
 * - `no-engine`: エンジンが無いと断られた。起動が通るまで待つ
 * - `unreachable`: エンジンへ書けなかった。`応答なし` から戻るまで待つ
 *
 * `Promise` で受ける値を読まずに捨てるなら理由を書く（`src/__tests__/asyncResultUse.test.ts`）。
 */
type AnalysisStartOutcome =
  "held" | "finished" | "superseded" | "engine-gone" | "no-engine" | "unreachable";

/**
 * 手放したセッションを覚えておく本数。
 *
 * 遅れた `info` が届くのはセッションを手放してから停止が Rust に届くまでで、その間に重なるセッションは
 * たかだか数本（開始は1本ずつ順に頼む）。桁1つぶん余裕を取ってこの値。
 */
const RELEASED_SESSION_LIMIT = 32;

/**
 * Rust が渡したセッション（`active_session` に入る1つ）の帳簿。持っているセッションと、手放したセッションを持つ。
 *
 * 手放したセッションを覚えるのは、停止の応答が返るまで Rust がそのセッションの `info` を配り続けるため。
 * 上限で切るのは、`AnalysisProvider` は普通アンマウントされず、検討を繰り返すぶんだけ育つため。
 */
function createSessionLedger() {
  let held: AnalysisSessionId | null = null;
  const released = new Set<AnalysisSessionId>();

  const markReleased = (sessionId: AnalysisSessionId) => {
    // 入れ直して最後尾へ。`Set` は挿入順を保つので、先頭が最も古い
    released.delete(sessionId);
    released.add(sessionId);
    while (released.size > RELEASED_SESSION_LIMIT) {
      const oldest = released.values().next();
      if (oldest.done) break;
      released.delete(oldest.value);
    }
  };

  const close = (sessionId: AnalysisSessionId) => {
    if (held === sessionId) held = null;
    markReleased(sessionId);
  };

  return {
    held: () => held,
    isHeld: () => held !== null,
    /**
     * 届いた通知を採ってよいか。手放したセッションは落とし、持っていれば一致するときだけ通す。
     * 持っていなければ通すのは、開始の応答より先に届く `info` を落とさないため
     */
    accepts: (sessionId: AnalysisSessionId) =>
      !released.has(sessionId) && (held === null || held === sessionId),
    wasReleased: (sessionId: AnalysisSessionId) => released.has(sessionId),
    hold: (sessionId: AnalysisSessionId) => {
      held = sessionId;
    },
    /** 手放したセッションとして覚える。持っていたセッションなら欄も空ける */
    close,
    /** 持っているセッションを手放す。Rust がもう空けたセッションか、これから停止を送るセッション */
    forget: () => {
      if (held !== null) close(held);
    },
    /** 停止が落ちたセッションを持ち直す。別のセッションを持っていれば触らない */
    restore: (sessionId: AnalysisSessionId) => {
      held ??= sessionId;
    },
  };
}

/**
 * 解析の状態を子へ渡し、Rust のセッションの生死を持つ。
 *
 * 画面が頼むのは「この局面を読んで」（`startAnalysis`）と「止めて」（`stopAnalysis`）だけで、
 * 前の探索の停止、局面の送信、エンジンの起動の待ち合わせは Rust が持つ（`coordinator.rs` の `start_analysis`）。
 * 開始は1本ずつ順に頼む。同時に2本を頼むと、Rust がどちらを先に読むかで、生きているセッションと
 * 画面が持つセッションが食い違う。
 *
 * 棋譜の有無でアンマウントされない位置に置くこと（`RuntimeProviders`）。棋譜を閉じるたびにアンマウント
 * すると、セッションを指して返す機会が無くなり、アンマウントのセッションを指さない停止が別の経路のセッションまで空ける。
 *
 * 遷移の表は `docs/state-transitions/analysis.md`。
 */
export function AnalysisProvider({ children, currentSfen }: Props) {
  const [state, dispatch] = useReducer(analysisReducer, initialState);

  const engine = useEngine();
  const { notReadyReason, reportUnreachable } = engine;
  /** 起動が通ったエンジンが動いているか。`応答なし` と起動し直しの間は偽 */
  const engineUp = engine.state.phase === "ready";

  const ledgerRef = useRef<ReturnType<typeof createSessionLedger> | null>(null);
  ledgerRef.current ??= createSessionLedger();
  const sessions = ledgerRef.current;

  // `useMemo` は覚えた値を捨てうる。捨てられるとキャッシュが空に戻り、読み手より長生きするという
  // 置き場の目的（`lib/candidateCache.ts`）が崩れる。
  const candidateCacheRef = useRef<CandidateCache | null>(null);
  candidateCacheRef.current ??= createCandidateCache();
  const candidateCache = candidateCacheRef.current;

  useEffect(() => {
    rememberCandidates(candidateCache, {
      analyzedSfen: state.analyzedSfen,
      analyzedEngineKey: state.analyzedEngineKey,
      candidates: state.candidates,
    });
  }, [candidateCache, state.analyzedSfen, state.analyzedEngineKey, state.candidates]);

  const unlistenRef = useRef<UnlistenFn | null>(null);

  /**
   * 最後に届いた完了の結果。開始の応答より先に完了が届いたとき、応答の側が読む。
   * ▶ の経路はその時点で `isAnalyzing` が立っておらず、reducer が完了を捨てるため。
   */
  const finishedResultRef = useRef<AnalysisResult | null>(null);

  /** 結果の購読に失敗した。張り直す経路はマウント時の1回だけなので、以後の ▶ は断りを立て直して降りる */
  const listenersFailedRef = useRef(false);

  /** 動いているエンジンの起動の設定。セッションが返った時点の値を、そのセッションの候補手を出したエンジンとして記す */
  const activeRuntime = engine.state.activeRuntime;
  const activeRuntimeRef = useRef(activeRuntime);
  const currentSfenRef = useRef<string | null>(currentSfen);
  const analyzingRef = useRef(state.isAnalyzing);

  /**
   * エンジンが落ちた回数。往復の前に読み、返ってから見直す。
   * 往復の間に進んでいたら、返ったセッションはもう無いエンジンのもので、届かなかった失敗は前のエンジンのもの
   */
  const engineGenRef = useRef(0);
  /** 起動が通った回数。エンジンが無いと断られた往復の間に進んでいたら、待たずにもう一度頼む */
  const engineUpsRef = useRef(0);
  /**
   * エンジンが無い、または書けないと断られた。起動が通るか `応答なし` から戻るまで、局面の追従で頼まない。
   * 頼んでも同じ断りが返る
   */
  const waitingForEngineRef = useRef(false);

  /** 要求の世代。■、局面の消失、次の要求で進み、往復の後に見直す */
  const seqRef = useRef(0);
  const unmountedRef = useRef(false);
  /** 開始を1本ずつ順に頼むための列。前の開始が返り、捨てる停止を送り終えてから次を頼む */
  const turnRef = useRef<Promise<unknown>>(Promise.resolve());
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startInFlightRef = useRef<Promise<void> | null>(null);

  const results = useResultFlush(dispatch, analyzingRef, sessions.isHeld);

  useEffect(() => {
    currentSfenRef.current = currentSfen;
  }, [currentSfen]);

  useEffect(() => {
    analyzingRef.current = state.isAnalyzing;
  }, [state.isAnalyzing]);

  useEffect(() => {
    activeRuntimeRef.current = activeRuntime;
  }, [activeRuntime]);

  const clearDebounceTimer = useCallback(() => {
    if (debounceTimerRef.current === null) return;
    clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = null;
  }, []);

  /** 往復の間に要求が要らなくなったか。返ってきたセッションの持ち主が居なくなる */
  const supersededSince = useCallback(
    (seq: number) => unmountedRef.current || seqRef.current !== seq,
    [],
  );

  /** 走っている要求を全部捨て、次の要求の世代を返す */
  const supersede = useCallback(() => {
    clearDebounceTimer();
    waitingForEngineRef.current = false;
    return ++seqRef.current;
  }, [clearDebounceTimer]);

  /** 前の開始が返ってから `run` を走らせる */
  const inTurn = useCallback(<T,>(run: () => Promise<T>): Promise<T> => {
    const next = turnRef.current.then(run);
    turnRef.current = next.catch(() => {});
    return next;
  }, []);

  /** アンマウントの後に、セッションを指さない停止を送る。持っていなければ送らない */
  const sweepOnUnmount = useCallback(() => {
    if (!sessions.isHeld()) return;
    sessions.forget();
    stopAnalysisCore(undefined, "unmount").catch((e: unknown) => {
      console.warn("[ANALYSIS] failed to release the engine session", { by: "unmount" }, e);
    });
  }, [sessions]);

  /**
   * 応答を待てない場所から停止を送る。落ちたらログを残してセッションを持ち直し、後の停止で返せるようにする。
   * アンマウントの後に落ちたら、セッションを指さない停止を1本だけ送る（画面が無いので effect は再走しない）
   */
  const sendStopQuietly = useCallback(
    async (by: QuietReleasePoint | DiscardReleasePoint, sessionId: AnalysisSessionId) => {
      const generation = engineGenRef.current;
      try {
        await stopAnalysisCore(sessionId, by);
      } catch (e) {
        console.warn("[ANALYSIS] failed to release the engine session", { by, sessionId }, e);
        // エンジンが替わっていたら、そのセッションはもう Rust に無い
        if (engineGenRef.current !== generation) return;
        sessions.restore(sessionId);
        if (unmountedRef.current) sweepOnUnmount();
      }
    },
    [sessions, sweepOnUnmount],
  );

  /**
   * 局面を渡して開始を頼んで、結末を返す。▶ と局面の追従の両方が通る。`inTurn` の中で呼ぶこと。
   *
   * 要らなくなった要求のセッションは、停止を送り終えてから返る。送り終える前に次の開始を頼むと、
   * Rust が次の開始を先に読んだとき、この停止が新しいセッションに当たって断られる。
   */
  const requestStart = useCallback(
    async (
      seq: number,
      sfen: string,
      discardBy: DiscardReleasePoint,
    ): Promise<AnalysisStartOutcome> => {
      if (supersededSince(seq)) return "superseded";

      // `clear_results` は `error` も消すので、要らなくなった要求を除いてから呼ぶ
      results.discardShown();
      // Rust は読み始める前に走っている検討を止める。持ったままだと、応答より先に届く新しいセッションの
      // `info` を `accepts` が落とす
      sessions.forget();

      const generation = engineGenRef.current;
      const ups = engineUpsRef.current;
      let sessionId: AnalysisSessionId;
      try {
        sessionId = await startAnalysisCore(sfen);
      } catch (e) {
        results.dropPending();
        if (isAnalysisStartNoEngine(e)) {
          if (engineUpsRef.current !== ups) return "engine-gone";
          if (!supersededSince(seq)) waitingForEngineRef.current = true;
          return "no-engine";
        }
        if (isAnalysisStartUnreachable(e)) {
          // 例外にならず呼び出し側の `console.error` に届かないので、Rust の文をここで残す
          console.warn("[ANALYSIS] the engine could not be reached", e);
          if (engineGenRef.current === generation) reportUnreachable();
          if (!supersededSince(seq)) waitingForEngineRef.current = true;
          return "unreachable";
        }
        if (engineGenRef.current !== generation) {
          console.warn("[ANALYSIS] start refused while the engine was away", e);
          return "engine-gone";
        }
        throw e;
      }

      // エンジンを先に見る。往復の間に落ちていたら、要求が生きていてもそのセッションは死んでいる。
      // 停止は送らない。送ると、セッションが空の Rust は次のエンジンの探索を止める
      if (engineGenRef.current !== generation) {
        sessions.close(sessionId);
        results.dropPending();
        return "engine-gone";
      }

      if (supersededSince(seq)) {
        results.dropPending();
        // 先に完了が届いたセッションは、もう Rust に無い
        if (sessions.wasReleased(sessionId)) return "superseded";
        sessions.close(sessionId);
        await sendStopQuietly(discardBy, sessionId);
        return "superseded";
      }

      const runtime = activeRuntimeRef.current;
      dispatch({
        type: "start_analysis",
        payload: { sfen, engineKey: runtime ? runtimeKeyOf(runtime) : null },
      });

      if (sessions.wasReleased(sessionId)) {
        results.dropPending();
        const finished = finishedResultRef.current;
        if (finished) dispatch({ type: "finish_analysis", payload: finished });
        return "finished";
      }

      sessions.hold(sessionId);
      results.schedule();
      return "held";
    },
    [results, sessions, reportUnreachable, sendStopQuietly, supersededSince],
  );

  /** 局面の追従とエンジンの戻りで、盤の局面の開始を頼む。断られたら検討を切って断りを立てる */
  const follow = useCallback(
    (sfen: string) => {
      const seq = supersede();
      // 持てなかった理由では振る舞いを変えない。待つ理由は `requestStart` が `waitingForEngineRef` に残す
      inTurn(() => requestStart(seq, sfen, "late-restart")).catch((e: unknown) => {
        if (supersededSince(seq)) return;
        // `e` は Rust の英文で、`state.error` は画面へ出す欄なのでそのまま載せない
        console.error("[ANALYSIS] restart failed", e);
        dispatch({ type: "set_error", payload: RESTART_FAILED_MESSAGE });
        dispatch({ type: "stop_analysis" });
      });
    },
    [inTurn, supersede, supersededSince, requestStart],
  );

  // アンマウントで追従のタイマーと Rust のセッションを片付ける
  useEffect(() => {
    // cleanup で立てるフラグは setup で戻す。StrictMode の setup → cleanup → setup で true のまま残ると、
    // 以後の開始が全部要らなくなった要求として捨てられる
    unmountedRef.current = false;

    return () => {
      unmountedRef.current = true;
      clearDebounceTimer();
      sweepOnUnmount();
    };
  }, [clearDebounceTimer, sweepOnUnmount]);

  useEffect(() => {
    let alive = true;

    const safeUnlisten = () => {
      const fn = unlistenRef.current;
      unlistenRef.current = null;
      if (!fn) return;
      try {
        fn();
      } catch (e) {
        console.debug("[ANALYSIS] unlisten failed (ignored)", e);
      }
    };

    const setup = async () => {
      safeUnlisten();

      if (!isTauri()) return;

      try {
        const unlisten = await setupAnalysisEventListeners({
          onUpdate: (sessionId: AnalysisSessionId, result: AnalysisResult) => {
            if (!sessions.accepts(sessionId)) return;
            results.receive(result);
          },
          onComplete: (sessionId: AnalysisSessionId, result: AnalysisResult) => {
            // 通さないと、古いセッションの完了通知で走っている検討が終わったことになる
            if (!sessions.accepts(sessionId)) return;

            // 終わった探索のセッションは Rust が消し終えている（`SessionStream::next`）
            sessions.close(sessionId);

            finishedResultRef.current = result;
            results.dropPending();
            dispatch({ type: "finish_analysis", payload: result });
          },
        });

        if (!alive) {
          unlisten();
          return;
        }
        unlistenRef.current = unlisten;
        // StrictMode の setup → cleanup → setup でフラグを戻す。戻さないと、1度の失敗が以後の ▶ を断り続ける
        listenersFailedRef.current = false;
      } catch (e) {
        // アンマウント済みの setup の失敗で、生きているインスタンスのフラグと `state.error` を汚さない
        if (!alive) return;

        // この effect はマウント1回きりで、落ちると結果が二度と届かない。断りだけでは ▶ の
        // `clear_results` に消されて `go` が出るので、フラグを残して以後の ▶ を断る
        console.error("[ANALYSIS] Failed to setup listeners:", e);
        listenersFailedRef.current = true;
        dispatch({ type: "set_error", payload: LISTENERS_FAILED_MESSAGE });
      }
    };

    void setup();

    return () => {
      alive = false;
      results.dropPending();
      safeUnlisten();
    };
  }, [results, sessions]);

  // 検討中に盤が動いたら、間引いてから新しい局面で頼む。止めている間と、エンジンを待っている間は頼まない
  useEffect(() => {
    if (!state.isAnalyzing || state.stopping) return;
    if (!currentSfen) return;
    if (state.analyzedSfen === currentSfen) return;
    if (waitingForEngineRef.current) return;

    clearDebounceTimer();
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      follow(currentSfen);
    }, waits().restartDebounceMs);

    return clearDebounceTimer;
  }, [
    currentSfen,
    state.isAnalyzing,
    state.stopping,
    state.analyzedSfen,
    follow,
    clearDebounceTimer,
  ]);

  // エンジンが落ちたら持っているセッションを手放す。Rust はエンジンを止める前にセッションを全部空けるので、停止は送らない。
  // 起動が通ったら、検討の意思があれば盤の局面でもう一度頼む。移った回だけ動く（StrictMode の張り直しではもう一度頼まない）
  const lastEngineUpRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (lastEngineUpRef.current === engineUp) return;
    lastEngineUpRef.current = engineUp;

    if (!engineUp) {
      engineGenRef.current++;
      sessions.forget();
      return;
    }

    engineUpsRef.current++;
    waitingForEngineRef.current = false;
    // エンジンが戻ったら、エンジンの不調についての断りはもう当たらない
    dispatch({ type: "engine_restored" });

    const sfen = currentSfenRef.current;
    if (analyzingRef.current && sfen) follow(sfen);
  }, [engineUp, sessions, follow]);

  // 選択が外れたときと起動を中止したときは検討の意思を下ろす。利用者がエンジンから離れたので、
  // 次に動いたエンジンに読ませない
  useEffect(() => {
    if (notReadyReason !== "no-engine" && notReadyReason !== "cancelled") return;
    if (!state.isAnalyzing) return;

    supersede();
    dispatch({ type: "stop_analysis" });
  }, [notReadyReason, state.isAnalyzing, supersede]);

  /** 持っているセッションを、応答を待たずに返す。持っていなければ何もしない */
  const releaseHeldQuietly = useCallback(
    (by: QuietReleasePoint) => {
      const held = sessions.held();
      if (held === null) return;
      sessions.forget();
      void sendStopQuietly(by, held);
    },
    [sessions, sendStopQuietly],
  );

  // 読む局面が無くなったら止める。棋譜を閉じると `AnalysisPane` ごと ▶ と ■ が消えるが、provider は
  // 残るので、放っておくとエンジンは閉じた棋譜を読み続け、止めるボタンも無い（※14）
  useEffect(() => {
    if (currentSfen) return;

    // 下の判定より先に世代を上げる。応答待ちの開始は `isAnalyzing` が false なので、後ろに置くと
    // 閉じた棋譜のセッションを持つ
    supersede();

    // 停止が落ちてセッションを持ち直した回は `isAnalyzing` が false のままセッションだけ残るので、セッションも見る
    if (!state.isAnalyzing && !sessions.isHeld()) return;

    releaseHeldQuietly("no-position");
    dispatch({ type: "stop_analysis" });
  }, [currentSfen, state.isAnalyzing, sessions, supersede, releaseHeldQuietly]);

  /**
   * 断りを立てて投げる。▶ の経路で断るときはどの段階もここを通る。
   * 例外は読む局面が無いときで、断りを立てずに投げる
   */
  const failStart = useCallback((message: string, e: unknown): never => {
    dispatch({ type: "set_error", payload: message });
    throw e;
  }, []);

  /** ▶ の本体。盤の局面で開始を頼んで、持てなかった理由ごとに検討の意思を残すか断る */
  const startAnalysis = useCallback(async () => {
    if (state.isAnalyzing) return;

    // 結果を受け取れないなら `go` を出さない。候補手は届かず Rust のセッションだけが埋まる
    if (listenersFailedRef.current) {
      failStart(LISTENERS_FAILED_MESSAGE, new Error("Analysis event listeners are not registered"));
    }

    // 局面が無いとき ▶ は `disabled` で、文が画面に出る操作が無いので断りを立てない
    const sfen = currentSfenRef.current;
    if (!sfen) throw new Error("No position available for analysis");

    const seq = supersede();

    // `failStart` は `never` を返すが、tsc は `useCallback` 越しにはそれを読まないので初期値を置く
    let taken: AnalysisStartOutcome = "superseded";
    try {
      taken = await inTurn(() => requestStart(seq, sfen, "late-start"));
    } catch (e) {
      if (supersededSince(seq)) return;
      failStart(START_REFUSED_MESSAGE, e);
    }
    if (supersededSince(seq)) return;

    // エンジンが無い、書けない、入れ替わった回は断らず、検討の意思を残す。
    // 入れ替わった回は局面の追従が、ほかの2つはエンジンの戻りがもう一度頼む
    if (taken === "no-engine" || taken === "unreachable" || taken === "engine-gone") {
      dispatch({ type: "hold_intent" });
    }
  }, [state.isAnalyzing, failStart, supersede, inTurn, requestStart, supersededSince]);

  // 応答待ちの間に呼ばれても1本にする。2本目を頼むと、1本目のセッションを Rust が止める
  const startAnalysisOnce = useCallback(async () => {
    const running = startInFlightRef.current;
    if (running) return running;

    // 語は押した時点で変える。エンジンの起動を待つ間、画面が動かないと失敗に見える
    dispatch({ type: "begin_start" });
    const started = startAnalysis().finally(() => {
      startInFlightRef.current = null;
      dispatch({ type: "end_start" });
    });
    startInFlightRef.current = started;
    return started;
  }, [startAnalysis]);

  const stopAnalysis = useCallback(async () => {
    // 世代は返却より先に上げる。上げないと、応答待ちの開始が返ったセッションを持ち、止めたのに走り続ける
    supersede();
    dispatch({ type: "begin_stop" });

    // 応答待ちの開始があれば持っているセッションは無い。その開始のセッションは、返った側が捨てる
    const held = sessions.held();
    const generation = engineGenRef.current;
    try {
      if (held !== null) {
        await stopAnalysisCore(held, "stop");
        if (sessions.held() === held) sessions.forget();
      }
    } catch (e) {
      // `待機中` にしない。エンジンは探索を回し続けているかもしれない
      if (engineGenRef.current === generation) reportUnreachable();
      throw e;
    } finally {
      dispatch({ type: "stop_analysis" });
      results.dropPending();
    }
  }, [reportUnreachable, results, sessions, supersede]);

  const value = useMemo<AnalysisContextType>(
    () => ({
      state,
      candidateCache,
      startAnalysis: startAnalysisOnce,
      stopAnalysis,
    }),
    [state, candidateCache, startAnalysisOnce, stopAnalysis],
  );

  const { isAnalyzing, analyzedSfen, analyzedEngineKey, finished, stopping, starting, error } =
    state;
  const statusValue = useMemo<AnalysisStatusContextType>(
    () => ({
      state: { isAnalyzing, analyzedSfen, analyzedEngineKey, finished, stopping, starting, error },
      startAnalysis: startAnalysisOnce,
      stopAnalysis,
    }),
    [
      isAnalyzing,
      analyzedSfen,
      analyzedEngineKey,
      finished,
      stopping,
      starting,
      error,
      startAnalysisOnce,
      stopAnalysis,
    ],
  );

  return (
    <AnalysisStatusContext.Provider value={statusValue}>
      <AnalysisContext.Provider value={value}>{children}</AnalysisContext.Provider>
    </AnalysisStatusContext.Provider>
  );
}
