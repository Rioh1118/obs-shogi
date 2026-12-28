import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { listenToGameEvents } from "@/entities/game-session/api/events";
import {
  abortGame,
  closeGame,
  continueGame,
  endGameByRule,
  resignGame,
  startGame,
  submitGameMove,
  ALREADY_OVER,
} from "@/entities/game-session/api/tauri";
import type { GameEvent, GameId, Side } from "@/entities/game-session/api/rust-types";
import {
  GameSessionContext,
  type GameSessionContextValue,
} from "@/entities/game-session/model/context";
import {
  bestCandidateOf,
  createSession,
  IDLE,
  isHeld,
  requireGameId,
  toView,
  type Session,
} from "@/entities/game-session/model/session";
import type {
  GameRuling,
  GameSessionView,
  GameStartRequest,
  RulingAdapter,
  StartRefusal,
} from "@/entities/game-session/model/types";

async function attempt(run: () => Promise<void>): AsyncResult<void> {
  try {
    await run();
    return Ok(undefined);
  } catch (error) {
    return Err(messageOf(error));
  }
}

function messageOf(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;

  try {
    const json = JSON.stringify(error);
    if (json !== undefined && json !== "{}") return json;
  } catch {
    // 循環参照がある値は JSON に変換できない。次の固定の文を返す
  }
  return "原因を取得できませんでした";
}

/**
 * 対局の状態と操作を `useGameSession` に提供して、指し手が決定するたびに `ruling` の裁定を Rust に
 * 返す。保持する対局は1つだけである。
 *
 * アプリに1つだけ配置する。複数配置すると、1つの指し手に複数の裁定を返す。対局中に
 * アンマウントすると、裁定が返らないので、対局がアプリの異常で終局する。
 */
export function GameSessionProvider({
  children,
  ruling,
}: {
  children: ReactNode;
  ruling: RulingAdapter;
}) {
  const sessionRef = useRef<Session | null>(null);

  const [view, setView] = useState<GameSessionView>(IDLE);

  const pendingEventsRef = useRef<GameEvent[]>([]);

  const rulingRef = useRef(ruling);
  rulingRef.current = ruling;

  const [eventsUnavailable, setEventsUnavailable] = useState<string | null>(null);
  const eventsUnavailableRef = useRef<string | null>(null);

  const listenSettledRef = useRef<Promise<void> | null>(null);

  const publish = useCallback(() => {
    setView(toView(sessionRef.current, eventsUnavailableRef.current));
  }, []);

  const answerRuling = useCallback(
    async (session: Session, gameId: GameId) => {
      let verdict: GameRuling;
      try {
        verdict = rulingRef.current.judge({
          startSfen: session.startSfen,
          usiMoves: session.usiMoves,
        });
      } catch (error) {
        verdict = {
          kind: "over",
          ending: "judgeFailed",
          winner: null,
          detail: "判定できなかったため終局にしました",
        };
        if (sessionRef.current?.gameId === gameId) {
          sessionRef.current.rulingFailure = messageOf(error);
          publish();
        }
      }

      try {
        if (verdict.kind === "continue") {
          await continueGame(gameId, [...session.usiMoves]);
        } else {
          if (sessionRef.current?.gameId === gameId)
            sessionRef.current.ruledEnding = verdict.ending;
          await endGameByRule(gameId, verdict.winner, verdict.detail);
        }
        return;
      } catch (error) {
        if (sessionRef.current?.gameId !== gameId) return;

        if (messageOf(error) === ALREADY_OVER) return;

        sessionRef.current.rulingFailure = messageOf(error);
        publish();
      }
    },
    [publish],
  );

  const retireEngines = useCallback(
    async (session: Session, gameId: GameId) => {
      try {
        await closeGame(gameId);
        if (sessionRef.current !== session) return;
        session.engineClosed = true;
      } catch (error) {
        if (sessionRef.current !== session) return;
        session.closeFailure = messageOf(error);
      }
      publish();
    },
    [publish],
  );

  const applyEvent = useCallback(
    (event: GameEvent) => {
      const session = sessionRef.current;
      if (session === null) return;

      if (session.gameId === null) {
        pendingEventsRef.current.push(event);
        return;
      }
      if (event.gameId !== session.gameId) return;

      switch (event.type) {
        case "turnChanged":
          session.toMove = event.side;
          session.clocks = event.clocks;
          session.awaitingRuling = false;
          session.rulingFailure = null;
          break;

        case "clockUpdated":
          session.clocks = event.clocks;
          break;

        case "moveDecided": {
          session.usiMoves = [...session.usiMoves, event.usiMove];
          session.decidedMoves = [
            ...session.decidedMoves,
            {
              usiMove: event.usiMove,
              elapsedMs: event.elapsedMs,
              search: session.latestSearch[event.side],
            },
          ];
          session.latestSearch = { ...session.latestSearch, [event.side]: null };
          session.clocks = event.clocks;
          session.awaitingRuling = true;
          publish();
          void answerRuling(session, session.gameId);
          return;
        }

        case "over":
          session.over = { result: event.result, clocks: event.clocks };
          void retireEngines(session, session.gameId);
          break;

        case "searchInfo": {
          const best = bestCandidateOf(event.result);
          if (best !== null) session.latestSearch = { ...session.latestSearch, [event.side]: best };
          return;
        }
      }

      publish();
    },
    [answerRuling, publish, retireEngines],
  );

  const applyEventRef = useRef(applyEvent);
  applyEventRef.current = applyEvent;

  useEffect(() => {
    let unlisten: UnlistenFn | null = null;
    let disposed = false;

    listenSettledRef.current = listenToGameEvents((event) => {
      applyEventRef.current(event);
    })
      .then((fn) => {
        if (disposed) {
          fn();
          return;
        }
        unlisten = fn;
        eventsUnavailableRef.current = null;
        setEventsUnavailable(null);
      })
      .catch((error: unknown) => {
        if (disposed) return;
        eventsUnavailableRef.current = messageOf(error);
        setEventsUnavailable(eventsUnavailableRef.current);
      });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    publish();
  }, [eventsUnavailable, publish]);

  const startRefusal = useCallback(async (): Promise<StartRefusal | null> => {
    await listenSettledRef.current;

    if (isHeld(sessionRef.current)) return "held";

    if (eventsUnavailableRef.current !== null) return "events-unavailable";

    return null;
  }, []);

  const start = useCallback(
    async (request: GameStartRequest): Promise<StartRefusal | null> => {
      const refusal = await startRefusal();
      if (refusal !== null) return refusal;

      const mine = createSession(request);
      sessionRef.current = mine;
      pendingEventsRef.current = [];
      publish();

      let gameId: GameId;
      try {
        gameId = await startGame(request.settings);
      } catch (error) {
        if (sessionRef.current !== mine) return null;
        mine.startFailure = messageOf(error);
        pendingEventsRef.current = [];
        publish();
        return null;
      }

      if (sessionRef.current !== mine) {
        void closeGame(gameId);
        return null;
      }

      mine.gameId = gameId;

      const buffered = pendingEventsRef.current;
      pendingEventsRef.current = [];
      for (const event of buffered) applyEvent(event);

      publish();
      return null;
    },
    [applyEvent, publish, startRefusal],
  );

  const submitMove = useCallback(async (side: Side, usiMove: string): AsyncResult<void> => {
    return await attempt(() => submitGameMove(requireGameId(sessionRef.current), side, usiMove));
  }, []);

  const resign = useCallback(async (side: Side): AsyncResult<void> => {
    return await attempt(() => resignGame(requireGameId(sessionRef.current), side));
  }, []);

  const abort = useCallback(async (): AsyncResult<void> => {
    return await attempt(() => abortGame(requireGameId(sessionRef.current)));
  }, []);

  const closeSession = useCallback(async (): AsyncResult<void> => {
    const session = sessionRef.current;
    if (session === null) return Ok(undefined);

    const { gameId } = session;

    if (gameId !== null && !session.engineClosed) {
      const closed = await attempt(() => closeGame(gameId));
      if (!closed.success) return closed;
    }

    sessionRef.current = null;
    pendingEventsRef.current = [];
    publish();
    return Ok(undefined);
  }, [publish]);

  const value = useMemo<GameSessionContextValue>(
    () => ({
      view,
      start,
      startRefusal,
      submitMove,
      resign,
      abort,
      closeSession,
    }),
    [view, start, startRefusal, submitMove, resign, abort, closeSession],
  );

  return <GameSessionContext.Provider value={value}>{children}</GameSessionContext.Provider>;
}
