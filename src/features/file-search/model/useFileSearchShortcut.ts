import { useEffect, useEffectEvent } from "react";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { DoubleShiftDetector, keyEventOf } from "../lib/doubleShift";

/** 開いている間は、下の画面へキーを渡さないもの（`features/kifu-navigation-keys` と同じ） */
const COVERING = '[aria-modal="true"], [role="menu"]';

/**
 * Shift を2回押したら、棋譜検索を開く。何を2回押しと数えるかは `DoubleShiftDetector`。
 *
 * **ページの根で1回だけ使う。** フォーカスがどこにあっても受けるので、`window` で聞く。
 * 別のモーダルやメニューが開いている間は開かない。開くと、そのモーダルの `modal=` を
 * 書き換えて黙って閉じることになる。
 */
export function useFileSearchShortcut(): void {
  const { openModal } = useURLParams();
  const open = useEffectEvent(() => openModal("file-search"));

  useEffect(() => {
    const detector = new DoubleShiftDetector();

    const onKey = (event: KeyboardEvent) => {
      if (!detector.feed(keyEventOf(event))) return;
      if (document.querySelector(COVERING)) return;
      open();
    };
    // 別のウィンドウへ移って戻ると、離した出来事が届かないまま押した状態が残る
    const onBlur = () => detector.reset();

    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
}
