import { isUsableFork } from "@/entities/kifu/model/jkf";
import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";
import { normalizeBefore, type ForkPointer } from "@/entities/kifu/model/cursor";

export type LineRef = { line: JKFMove[]; startTe: number };

/**
 * `forkPointers` の変化をたどって、`uptoTe` の手を含む手順（`line`）と、`line[0]` の
 * 手数（`startTe`）を返す。`line` は `kifu` の配列そのもので、複製ではない。
 *
 * `uptoTe` の変化は選択しない。`te` で選択している手を取得する場合は、`uptoTe` に `te + 1` を渡す。
 * `te` を渡した場合は、`te` で変化を選択していても、分岐の元の手順を返す。
 *
 * @throws {Error} `forkPointers` が、存在しない変化、または最初の手がない変化を指す場合
 */
export function resolveLine(kifu: JKFData, forkPointers: ForkPointer[], uptoTe: number): LineRef {
  let line = kifu.moves as JKFMove[];
  let startTe = 0;

  for (const p of normalizeBefore(forkPointers, uptoTe)) {
    const idx = p.te - startTe;
    const mv = line[idx];
    if (!isUsableFork(mv?.forks?.[p.forkIndex])) {
      throw new Error(`resolveLine failed at te=${p.te} forkIndex=${p.forkIndex}`);
    }
    line = mv!.forks![p.forkIndex];
    startTe = p.te;
  }

  return { line, startTe };
}
