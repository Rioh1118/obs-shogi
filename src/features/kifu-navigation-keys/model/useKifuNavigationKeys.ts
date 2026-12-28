import { useEffect, useEffectEvent, useRef } from "react";
import { useGame } from "@/entities/game";
import { useCommandHandlers, type CommandHandler, type CommandPress } from "@/entities/keybinding";
import { focusKifuList } from "@/features/kifu-navigation-keys/lib/kifuListMarker";
import {
  listNavigationOf,
  type KifuNavigation,
} from "@/features/kifu-navigation-keys/lib/navigationKey";

/** 棋譜の中を移動する4つの操作を、割り当ての範囲 `workspace` に登録して、指し手の一覧の矢印キーをリッスンする。 */
export function useKifuNavigationKeys(): void {
  const { view, goToStart, previousMove, nextMove, goToEnd } = useGame();
  const { hasKifu } = view;

  const drawnRef = useRef(true);

  const navigate = (navigation: KifuNavigation, press: CommandPress) => {
    if (press.repeat && !drawnRef.current) return;

    focusKifuList();
    const run = { start: goToStart, previous: previousMove, next: nextMove, end: goToEnd };
    run[navigation]();

    drawnRef.current = false;
    requestAnimationFrame(() => {
      drawnRef.current = true;
    });
  };

  const handlerOf = (navigation: KifuNavigation): CommandHandler => ({
    run: (press) => navigate(navigation, press),
    canRun: () => hasKifu,
  });

  useCommandHandlers("workspace", {
    "kifu.start": handlerOf("start"),
    "kifu.previous": handlerOf("previous"),
    "kifu.next": handlerOf("next"),
    "kifu.end": handlerOf("end"),
  });

  const onListKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const navigation = listNavigationOf(event);
    if (navigation === null) return;
    event.preventDefault();
    navigate(navigation, event);
  });

  useEffect(() => {
    if (!hasKifu) return;
    document.addEventListener("keydown", onListKeyDown);
    return () => document.removeEventListener("keydown", onListKeyDown);
  }, [hasKifu]);
}
