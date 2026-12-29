import { useEscapeLayer } from "@/shared/ui/popover/useEscapeLayer";
import { usePressOutside } from "@/shared/ui/popover/usePressOutside";

type Dismiss = {
  onEscape: () => void;
  onPressOutside: () => void;
  /** 押しても `onPressOutside` を実行しない要素。押した時点で呼び出す。 */
  inside: () => readonly (Element | null)[];
};

/**
 * マウントしている間、閉じる操作（Escape と、外側の押下）を通知する。条件は `useEscapeLayer` と `usePressOutside` と
 * 同じである。
 *
 * 別の場所に描画した子のメニューは、`inside` に加える。
 */
export function useDismiss({ onEscape, onPressOutside, inside }: Dismiss): void {
  useEscapeLayer(onEscape);
  usePressOutside(inside, onPressOutside);
}
