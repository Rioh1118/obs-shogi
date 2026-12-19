import { useEffect, useEffectEvent, useRef } from "react";
import { useGame } from "@/entities/game";
import { useCommandHandlers, type CommandHandler, type CommandPress } from "@/entities/keybinding";
import { focusKifuList } from "@/features/kifu-navigation-keys/lib/kifuListMarker";
import {
  listNavigationOf,
  type KifuNavigation,
} from "@/features/kifu-navigation-keys/lib/navigationKey";

/**
 * キーで棋譜の中を移動する。することは `GameControls` のボタンと同じ。
 *
 * 作業画面の ← → Home End はレジストリの操作として置き、棋譜の一覧の ↑ ↓ は一覧の固定のキーとして `document` で聞く。
 * **ページのルートで1回だけ使う。**
 */
export function useKifuNavigationKeys(): void {
  const { view, goToStart, previousMove, nextMove, goToEnd } = useGame();
  const { hasKifu } = view;

  /** 動かした局面を描き終えたか */
  const drawnRef = useRef(true);

  const navigate = (navigation: KifuNavigation, press: CommandPress) => {
    // 押し続けた分は、1回描くごとに1手まで。描くより速く届いた分を溜めると、離した後も動き続ける
    if (press.repeat && !drawnRef.current) return;

    // 動くのは棋譜なので、フォーカスも棋譜に置く。押した場所に残すと、動いていない部品に輪が出る
    focusKifuList();
    const run = { start: goToStart, previous: previousMove, next: nextMove, end: goToEnd };
    run[navigation]();

    drawnRef.current = false;
    requestAnimationFrame(() => {
      drawnRef.current = true;
    });
  };

  // 最初の局面の ← も受ける（何もしない）。受けないと、押した場所が流れる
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
