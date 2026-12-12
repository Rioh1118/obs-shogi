import type { ComponentType } from "react";
import type { DockViewType } from "@/shared/lib/router/useURLParams";
import type { BoundaryLabel } from "@/shared/ui/AppErrorBoundary";

/** ビュー1枚の部品。素性（見出し、外せるか、既定で出すか）は `entities/dock` が持つ */
export type DockViewBinding = {
  /** ドックの本体に出るもの */
  Body: ComponentType;
  /**
   * タブと同じ行に出る、このビューの中身にだけ効く操作（定跡を開く・閉じるなど）。無いビューもある。
   *
   * **盤・局面・検討・対局に効く操作はここに置かない。** それらはビューの外にあるので、
   * どのタブでも出す操作（`Dock` の `actions`）に置く。ここに置くと、そのタブを離れると押せなくなる。
   * 行の `view` の欄に入る。欄の名前は `Dock.scss` が持つ。
   */
  Controls?: ComponentType;
  /** 本体の添え書き。下の帯か、低いウィンドウではタブの行に出る。無いビューもある */
  Meta?: ComponentType;
  /** 本体が落ちたときの名乗り。**ビューごとに別の綴りを選ぶこと** */
  boundary: BoundaryLabel;
  /** 境界が unmount したときに出す次の一手 */
  fallbackHint: string;
};

/**
 * 綴りからビューの部品へ。`Record` なので、綴りを足して部品を足さないと tsc が落ちる。
 *
 * 中身はここで決めない。決めると `widgets/dock` が全部のビューのスライスを読むことになり、
 * 「widgets に同層横断を1組も作らない」（`src/__tests__/crossSliceImports.test.ts`）を破る。
 * 割り当ての現物は `src/pages/dockViews.ts` が持ち、`Dock` へ渡す。
 */
export type DockViewBindings = Record<DockViewType, DockViewBinding>;
