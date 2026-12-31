/**
 * 1つの変化の選択。`te` は変化が分かれる手数、`forkIndex` はその手の `forks` の添字（0が最初の
 * 変化）である。本譜の選択は、要素がないことで表す
 */
export type ForkPointer = {
  te: number;
  forkIndex: number;
};

declare const tesuuPointerBrand: unique symbol;

/**
 * `KifuPlayer` が到達した位置の識別子。`"<手数>,<選択した変化の JSON>"` の形式の文字列である（例:
 * `7,[{"te":3,"forkIndex":0}]`）。
 *
 * `KifuCursor` の `tesuuPointer` に設定してよいのは、`KifuPlayer` の `getTesuuPointer` が返した
 * 値だけである。要求した位置から作成したキーは `CursorKey` で、同じ形式だが別の型である。
 *
 * 位置を識別できる範囲は、1つの棋譜の中だけである。開始局面は、どの棋譜でも `0,[]` になる。変化を
 * 入れ替えると、同じ値が別の局面を指す。
 */
export type TesuuPointer = string & { readonly [tesuuPointerBrand]: true };

declare const cursorKeyBrand: unique symbol;

/**
 * 要求した位置のキー。`cursorKey` が作成する。
 *
 * `TesuuPointer` と同じ形式だが、`KifuPlayer` がその位置に到達したことを保証しない。`KifuCursor` の
 * `tesuuPointer` に設定しない。`TesuuPointer` との比較には `pointsAtSame` を使用する。
 */
export type CursorKey = string & { readonly [cursorKeyBrand]: true };

declare const kifuCursorBrand: unique symbol;

function formatPointer(tesuu: number, forkPointers: ForkPointer[]): string {
  return `${tesuu},${JSON.stringify(forkPointers)}`;
}

type KifuCursorFields = {
  tesuu: number;

  forkPointers: ForkPointer[];

  tesuuPointer: TesuuPointer;
};

/**
 * `KifuPlayer` が到達した、棋譜の中の位置。作成するのは `cursorFromPlayer` と `ROOT_CURSOR`
 * だけである。
 *
 * - `forkPointers`: `tesuu` までに選択した変化。`te` の昇順で、`te > tesuu` の要素を含まない
 * - `tesuuPointer`: `KifuPlayer` の `getTesuuPointer` が返した値。`tesuu` と `forkPointers` と同じ
 *   位置を指す
 */
export type KifuCursor = KifuCursorFields & { readonly [kifuCursorBrand]: true };

const brandCursor = (fields: KifuCursorFields): KifuCursor => fields as KifuCursor;

/**
 * 棋譜の中の位置の指定。その位置に到達できることを保証しない。`forkPointers` は、`te > tesuu` の
 * 要素を含む場合がある
 */
export type CursorPath = Pick<KifuCursor, "tesuu" | "forkPointers">;

declare const branchPlanBrand: unique symbol;

/**
 * 分岐の計画。カーソルより後の手数（`te > tesuu`）の選択も含む。棋譜に存在しない変化を指す要素を
 * 含む場合がある
 */
export type BranchPlan = ForkPointer[] & { readonly [branchPlanBrand]: true };

/**
 * `forkPointers` を `BranchPlan` として返す。並べ替えと、重複の削除は実行しない。
 *
 * 使用するのは、分岐の計画を作成する処理と、カーソルより後の選択を意図して破棄する処理だけである。
 * `KifuCursor` の `forkPointers` を渡すと、カーソルより後の選択がない計画になる。
 */
export const asBranchPlan = (forkPointers: ForkPointer[]) => forkPointers as BranchPlan;

declare const plannedCursorBrand: unique symbol;

/**
 * 現在の手数と、分岐の計画の組。`forkPointers` がカーソルより後の選択も含むので、1つの局面を
 * 識別しない。作成するのは `plannedCursorFrom` だけである
 */
export type PlannedCursor = {
  tesuu: number;
  forkPointers: BranchPlan;
  readonly [plannedCursorBrand]: true;
};

/** `cursor` の手数と `branchPlan` の組を返す。`cursor` が `null` の場合は `null` を返す */
export function plannedCursorFrom(cursor: KifuCursor, branchPlan: BranchPlan): PlannedCursor;
export function plannedCursorFrom(
  cursor: KifuCursor | null,
  branchPlan: BranchPlan,
): PlannedCursor | null;
export function plannedCursorFrom(
  cursor: KifuCursor | null,
  branchPlan: BranchPlan,
): PlannedCursor | null {
  if (!cursor) return null;
  const path: CursorPath = { tesuu: cursor.tesuu, forkPointers: branchPlan };
  return path as PlannedCursor;
}

/** 開始局面のカーソル。どの棋譜でも同じ値である */
export const ROOT_CURSOR = brandCursor({
  tesuu: 0,
  forkPointers: [],
  tesuuPointer: "0,[]" as TesuuPointer,
});

/**
 * `te` の昇順に並べて、同じ `te` の要素を1つにした配列を返す。同じ `te` では、後の要素を残す。
 * `tesuu` を指定した場合は、`te <= tesuu` の要素だけを残す
 */
export function normalizeForkPointers(forkPointers: ForkPointer[], tesuu?: number): ForkPointer[] {
  const filtered =
    typeof tesuu === "number" ? forkPointers.filter((fp) => fp.te <= tesuu) : [...forkPointers];

  const sorted = [...filtered].sort((a, b) => a.te - b.te);

  const unique: ForkPointer[] = [];
  for (const fp of sorted) {
    const idx = unique.findIndex((x) => x.te === fp.te);
    if (idx >= 0) unique[idx] = fp;
    else unique.push(fp);
  }
  return unique;
}

/**
 * `te` より前の選択だけを、`normalizeForkPointers` と同じ形式に統一して返す。`te` の選択は
 * 含まない。`BranchPointRef` の `forkPointers` の条件を満たす
 */
export function normalizeBefore(fps: ForkPointer[], te: number): ForkPointer[] {
  return normalizeForkPointers(fps, te - 1);
}

/**
 * 2つの配列の要素が、同じ順序で一致するかどうかを返す。引数には、`normalizeForkPointers` または
 * `normalizeBefore` が返した値を渡す。並び順が異なる配列は、一致しないと判定する
 */
export function sameForkPointers(a: ForkPointer[], b: ForkPointer[]) {
  if (a.length !== b.length) return false;
  return a.every((x, i) => x.te === b[i]?.te && x.forkIndex === b[i]?.forkIndex);
}

/**
 * 移動した後の分岐の計画を返す。`te <= cursor.tesuu` の範囲には `cursor` の選択だけを、それより後の
 * 範囲には `prevPlan` と `overridePlan` の選択を使用する。同じ `te` の選択が両方にある場合は、
 * `overridePlan` を使用する
 */
export function mergeBranchPlan(
  cursor: KifuCursor,
  prevPlan: ForkPointer[],
  overridePlan?: ForkPointer[],
): BranchPlan {
  return asBranchPlan(
    normalizeForkPointers([
      ...cursor.forkPointers,
      ...prevPlan.filter((fp) => fp.te > cursor.tesuu),
      ...(overridePlan ?? []).filter((fp) => fp.te > cursor.tesuu),
    ]),
  );
}

/** `te` と、それより後の選択を除いた配列を返す。並べ替えは実行しない */
export function truncateFrom(fps: ForkPointer[], te: number): ForkPointer[] {
  return fps.filter((p) => p.te < te);
}

/**
 * `te` の選択を `forkIndex` に変更した配列を、`te` の昇順で返す。`null` は本譜の選択で、`te` の
 * 要素を削除する。`0` は最初の変化である
 */
export function selectAt(fps: ForkPointer[], te: number, forkIndex: number | null): ForkPointer[] {
  const without = fps.filter((p) => p.te !== te);
  if (forkIndex != null) without.push({ te, forkIndex });
  return without.sort((a, b) => a.te - b.te);
}

/**
 * `te` で選択している変化の `forkIndex` を返す。本譜の場合は `null` を返す。`0` は最初の変化である
 */
export function forkIndexAt(fps: ForkPointer[], te: number): number | null {
  return fps.find((p) => p.te === te)?.forkIndex ?? null;
}

/**
 * `KifuCursor` を作成する。`te > tesuu` の選択は除く。3つの引数は、同じ位置にある1つの `KifuPlayer`
 * から取得する。呼び出すのは `cursorFromPlayer` だけである
 */
export function makeKifuCursor(
  tesuu: number,
  forkPointers: ForkPointer[],
  tesuuPointer: string,
): KifuCursor {
  return brandCursor({
    tesuu,
    forkPointers: normalizeForkPointers(forkPointers, tesuu),
    tesuuPointer: tesuuPointer as TesuuPointer,
  });
}

/**
 * `te` で `forkIndex` の変化を選択した位置を返す。`forkIndex` が `null` の場合は、本譜を選択する。
 * `path` の選択のうち、`te` より前の選択だけを維持する。`path` が `null` の場合は、`te` の
 * 選択だけになる
 */
export function descendTo(
  path: CursorPath | null,
  te: number,
  forkIndex: number | null,
): CursorPath {
  if (!path) return { tesuu: te, forkPointers: selectAt([], te, forkIndex) };
  return { tesuu: te, forkPointers: selectAt(truncateFrom(path.forkPointers, te), te, forkIndex) };
}

/**
 * `path` のキーを返す。`te > tesuu` の選択と、並び順の違いは、キーに影響しない。
 *
 * `KifuPlayer` がその位置に到達することは保証しない。到達したかどうかは `reachedCursor` で
 * 判定する。
 */
export function cursorKey(path: CursorPath): CursorKey {
  return formatPointer(
    path.tesuu,
    normalizeForkPointers(path.forkPointers, path.tesuu),
  ) as CursorKey;
}

/** `KifuPlayer` が到達した位置と、要求した位置が一致するかどうかを返す */
export function pointsAtSame(observed: TesuuPointer, requested: CursorKey): boolean {
  return (observed as string) === (requested as string);
}
