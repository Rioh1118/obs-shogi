import type { JKFMove } from "@/entities/kifu/model/jkf";
import { isUsableFork } from "@/entities/kifu/model/jkf";
import type { JKFData } from "@/entities/kifu/model/jkf";
import {
  branchIndexFromSelection,
  forkIndexFromBranchIndex,
  MAIN_LINE,
  branchIndexAfterRemoval,
  type BranchEditResult,
  type BranchIndex,
  type BranchPointRef,
  type DeleteQuery,
  type SwapQuery,
} from "@/entities/kifu/model/branch";
import {
  normalizeBefore,
  normalizeForkPointers,
  forkIndexAt,
  sameForkPointers,
  selectAt,
  truncateFrom,
  type CursorPath,
  type ForkPointer,
} from "@/entities/kifu/model/cursor";
import { resolveLine, type LineRef } from "@/entities/kifu/lib/resolveLine";

function normalizeRef<T extends BranchPointRef>(ref: T): T {
  return {
    ...ref,
    forkPointers: normalizeBefore(ref.forkPointers, ref.te),
  };
}

function sameStreamPrefix(a: ForkPointer[], b: ForkPointer[], te: number): boolean {
  return sameForkPointers(normalizeBefore(a, te), normalizeBefore(b, te));
}

function getChosenBranchIndex(forkPointers: ForkPointer[], te: number): BranchIndex {
  return branchIndexFromSelection(forkIndexAt(forkPointers, te));
}

function setBranchIndex(
  forkPointers: ForkPointer[],
  te: number,
  branchIndex: BranchIndex,
): ForkPointer[] {
  return selectAt(
    forkPointers,
    te,
    branchIndex === MAIN_LINE ? null : forkIndexFromBranchIndex(branchIndex),
  );
}

type BranchPointHandle = LineRef & { index: number; move: JKFMove };

function resolveBranchPoint(kifu: JKFData, ref0: BranchPointRef): BranchPointHandle {
  if (ref0.te < 1) throw new Error(`No move at te=${ref0.te}`);

  const ref = normalizeRef(ref0);
  const { line, startTe } = resolveLine(kifu, ref.forkPointers, ref.te);
  const index = ref.te - startTe;
  const move = line[index];
  if (!move) throw new Error(`No move at te=${ref.te} (startTe=${startTe})`);
  return { line, startTe, index, move };
}

function privatizeHead(fork: JKFMove[]): JKFMove[] {
  if (!isUsableFork(fork)) throw new Error("empty fork");
  return [{ ...fork[0] }, ...fork.slice(1)];
}

declare const candidatesBrand: unique symbol;

type Candidates = JKFMove[][] & { readonly [candidatesBrand]: true };

function assertBranchIndex(b: BranchIndex, candidates: Candidates): void {
  if (!Number.isInteger(b)) throw new Error(`branchIndex ${b} is not an integer`);
  if (b < MAIN_LINE || b >= candidates.length) {
    throw new Error(`branchIndex ${b} is out of range (0..${candidates.length - 1})`);
  }
}

function readCandidates(h: BranchPointHandle): Candidates {
  const tail = h.line.slice(h.index);
  if (tail.length === 0) throw new Error("main tail is empty");

  const head = { ...tail[0] };
  const forks = head.forks ?? [];
  delete head.forks;
  tail[0] = head;

  const candidates: JKFMove[][] = [tail, ...forks.map(privatizeHead)];

  let changed = true;
  while (changed) {
    changed = false;
    const extra: JKFMove[][] = [];
    for (const seg of candidates) {
      const segHead = seg[0];
      if (segHead.forks?.length) {
        extra.push(...segHead.forks.map(privatizeHead));
        delete segHead.forks;
        changed = true;
      }
    }
    if (extra.length) candidates.push(...extra);
  }

  return candidates as Candidates;
}

function writeCandidates(h: BranchPointHandle, candidates: Candidates): void {
  if (candidates.length === 0) {
    h.line.splice(h.index);
    return;
  }

  const main = candidates[0];
  if (main.length === 0) throw new Error("candidate is empty");

  const forkSegs = candidates.slice(1);

  if (forkSegs.length) main[0].forks = forkSegs;
  else delete main[0].forks;

  h.line.splice(h.index, h.line.length - h.index, ...main);
}

function swapInPlace<T>(arr: T[], i: number, j: number) {
  const t = arr[i];
  arr[i] = arr[j];
  arr[j] = t;
}

function deleteCandidate(c: Candidates, target: BranchIndex): Candidates {
  const next = c.slice() as JKFMove[][];
  next.splice(target, 1);
  return next as Candidates;
}

function reindexForkPointersAfterDelete(
  fps: ForkPointer[],
  te: number,
  target: BranchIndex,
): ForkPointer[] {
  const chosen = getChosenBranchIndex(fps, te);

  if (target === MAIN_LINE) {
    if (chosen === MAIN_LINE) return fps;
    return setBranchIndex(fps, te, branchIndexAfterRemoval(chosen));
  } else {
    if (chosen === MAIN_LINE) return fps;
    if (chosen > target) return setBranchIndex(fps, te, branchIndexAfterRemoval(chosen));
    return fps;
  }
}

function relocateCursorOnDelete(
  cursor: CursorPath,
  ref: BranchPointRef,
  candidatesAfter: Candidates,
): CursorPath {
  const kept = truncateFrom(cursor.forkPointers, ref.te);
  const tesuu = candidatesAfter.length === 0 ? Math.max(0, ref.te - 1) : ref.te;
  return { tesuu, forkPointers: normalizeForkPointers(kept, tesuu) };
}

/**
 * 分岐の候補の `a` と `b` を入れ替える。`kifu` を直接変更するので、`cloneJkf` で複製した棋譜を
 * 渡す。
 *
 * `cursor` が分岐を通過している場合は、入れ替えた後も同じ手を指す位置を返す。変化の最初の手にある
 * 変化は、同じ階層の候補に展開するので、入れ替えていない変化の `forkIndex` も変わる場合がある。
 *
 * @throws {Error} `te` の手がない場合、`a` または `b` が候補の範囲の外、または整数ではない値の
 *   場合、`forkPointers` が存在しない変化を指す場合、`cursor` の `te` の変化の番号が無効な場合、
 *   最初の手がない変化がある場合。棋譜は変更しない
 */
export function swapBranchesInKifu(
  kifu: JKFData,
  q0: SwapQuery,
  cursor: CursorPath | null,
): BranchEditResult {
  const q = normalizeRef(q0);
  const h = resolveBranchPoint(kifu, q);
  const candidates = readCandidates(h);

  assertBranchIndex(q.a, candidates);
  assertBranchIndex(q.b, candidates);
  if (q.a === q.b) return { changed: false, nextCursor: cursor };

  const chosen =
    cursor && sameStreamPrefix(cursor.forkPointers, q.forkPointers, q.te)
      ? getChosenBranchIndex(cursor.forkPointers, q.te)
      : null;

  swapInPlace(candidates, q.a, q.b);
  writeCandidates(h, candidates);

  if (!cursor) return { changed: true, nextCursor: null };
  if (chosen === null) return { changed: true, nextCursor: cursor };

  const fps = setBranchIndex(
    cursor.forkPointers,
    q.te,
    chosen === q.a ? q.b : chosen === q.b ? q.a : chosen,
  );
  const next: CursorPath = {
    tesuu: cursor.tesuu,
    forkPointers: normalizeForkPointers(fps),
  };
  return { changed: true, nextCursor: next };
}

function countMovesDeep(line: JKFMove[]): number {
  return line.reduce(
    (total, move) =>
      total + 1 + (move.forks ?? []).reduce((sub, fork) => sub + countMovesDeep(fork), 0),
    0,
  );
}

/**
 * `deleteBranchInKifu` が削除する手の数を返す。削除する手順の途中から分かれる変化の手も含む。`kifu`
 * は変更しない。
 *
 * @throws {Error} `deleteBranchInKifu` が `target` または `forkPointers` を拒否する場合
 */
export function countMovesToDelete(kifu: JKFData, q0: DeleteQuery): number {
  const q = normalizeRef(q0);
  const h = resolveBranchPoint(kifu, q);
  const candidates = readCandidates(h);
  assertBranchIndex(q.target, candidates);
  return countMovesDeep(candidates[q.target]);
}

/**
 * 分岐の候補を1つ削除する。`kifu` を直接変更するので、`cloneJkf` で複製した棋譜を渡す。本譜を
 * 削除した場合は、最初の変化が本譜になる。
 *
 * `cursor` が削除した手順の中にある場合は、`te` の手の位置を返す。候補が1つも残らない場合は、
 * `te - 1` の位置を返す。変化の最初の手にある変化は、同じ階層の候補に展開するので、削除していない
 * 変化の `forkIndex` も変わる場合がある。
 *
 * @throws {Error} `te` の手がない場合、`target` が候補の範囲の外、または整数ではない値の場合、
 *   `forkPointers` が存在しない変化を指す場合、`cursor` の `te` の変化の番号が無効な場合、最初の
 *   手がない変化がある場合。棋譜は変更しない
 */
export function deleteBranchInKifu(
  kifu: JKFData,
  q0: DeleteQuery,
  cursor: CursorPath | null,
): BranchEditResult {
  const q = normalizeRef(q0);
  const h = resolveBranchPoint(kifu, q);
  const candidatesBefore = readCandidates(h);

  assertBranchIndex(q.target, candidatesBefore);

  const chosen =
    cursor && sameStreamPrefix(cursor.forkPointers, q.forkPointers, q.te)
      ? getChosenBranchIndex(cursor.forkPointers, q.te)
      : null;

  const candidatesAfter = deleteCandidate(candidatesBefore, q.target);
  writeCandidates(h, candidatesAfter);

  if (!cursor) return { changed: true, nextCursor: null };
  if (chosen === null) return { changed: true, nextCursor: cursor };

  if (chosen === q.target) {
    if (cursor.tesuu >= q.te) {
      return {
        changed: true,
        nextCursor: relocateCursorOnDelete(cursor, q, candidatesAfter),
      };
    }

    const fps = setBranchIndex(cursor.forkPointers, q.te, MAIN_LINE);
    return {
      changed: true,
      nextCursor: {
        tesuu: cursor.tesuu,
        forkPointers: normalizeForkPointers(fps),
      },
    };
  }

  const fps = reindexForkPointersAfterDelete(cursor.forkPointers, q.te, q.target);
  const next: CursorPath = {
    tesuu: cursor.tesuu,
    forkPointers: normalizeForkPointers(fps),
  };
  return { changed: true, nextCursor: next };
}
