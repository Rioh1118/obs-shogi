import { useEffect, useMemo, useRef, useState } from "react";
import { useFileTree } from "@/entities/file-tree";
import { gameInfoOf, readKifuHeaders, type HeaderRead } from "@/entities/kifu-headers";
import { collectKifuFiles, type KifuFile } from "@/features/file-search/lib/collectKifuFiles";
import { catalogEntryOf, type CatalogEntry } from "@/features/file-search/lib/searchCatalog";

/** 読んだ結果。`unchanged` は覚えず、前に読んだ結果をそのまま使う */
type Snapshot = Exclude<HeaderRead, { status: "unchanged" }>;

/** 覚えたヘッダ。`seq` はそれを読みに行った要求の番号 */
type Remembered = { seq: number; read: Snapshot };

/** 組んだ1本と、組むときに使ったもの。同じなら組み直さない */
type Built = { relPath: string; read: Snapshot | null; entry: CatalogEntry };

function sameFields(a: readonly [string, string][], b: readonly [string, string][]): boolean {
  return a.length === b.length && a.every(([k, v], i) => k === b[i][0] && v === b[i][1]);
}

/** 組む材料として同じか。stat の値が変わっても欄が同じなら同じ（指し手だけを足して保存した棋譜） */
function sameHeaders(a: Snapshot | null, b: Snapshot | null): boolean {
  if (a === b) return true;
  if (a?.status === "read" && b?.status === "read") return sameFields(a.fields, b.fields);
  return a?.status === "failed" && b?.status === "failed";
}

export type CatalogState = {
  entries: CatalogEntry[];
  /** ヘッダを読んでいる最中の棋譜の数。0 なら読み終えている */
  pending: number;
  /** ヘッダを読めなかった棋譜の数。名前とフォルダ名では当たる */
  failed: number;
  /** 読みに行くこと自体が失敗した。名前とフォルダ名では当たる */
  loadError: boolean;
  /** ツリーがまだ無い。棋譜を1本も持っていない */
  treeMissing: boolean;
};

/**
 * 棋譜検索が引く棋譜の一覧。名前とフォルダ名はツリーからすぐに、ヘッダは読めた分から当たる。
 *
 * **索引は作らない。** 開くたびに全部の棋譜を Rust へ問い合わせ、前に読んだときの stat の値を添える。
 * Rust はその場で stat し、stat の値が同じ棋譜は読まずに `unchanged` を返す。前に読んだヘッダは、
 * 問い合わせが返るまでの間の照合に使い、返ったら読み直した分を置き換える。
 *
 * ツリーの更新時刻とバイト数では絞らない。ツリーは形が同じなら差し替わらない
 * （`entities/file-tree` の `isSameTree` は2つを比べない）ので、アプリの外で中身だけを
 * 書き換えた棋譜を見落とす。
 *
 * 覚えておく場所は `ref`。このフックはモーダルごと常時マウントされている（`AppModalLayer`）ので、
 * 閉じても消えない。
 */
export function useKifuCatalog(isOpen: boolean): CatalogState {
  const { fileTree } = useFileTree();
  const remembered = useRef(new Map<string, Remembered>());
  const built = useRef(new Map<string, Built>());
  const inFlight = useRef(new Set<string>());
  const nextSeq = useRef(0);
  /** この開いている間に、全部を読みに行ったか。閉じると下ろす */
  const reloadedThisOpen = useRef(false);
  // 読み終えた分を描き直すための目印。中身は `remembered` が持つ
  const [version, setVersion] = useState(0);
  const [pending, setPending] = useState(0);
  const [loadError, setLoadError] = useState(false);

  const files: KifuFile[] = useMemo(
    () => (isOpen && fileTree ? collectKifuFiles(fileTree) : []),
    [isOpen, fileTree],
  );

  useEffect(() => {
    if (!isOpen) {
      reloadedThisOpen.current = false;
      return;
    }
    if (!fileTree) return;
    // 開いた直後は全部を読み直す。開いている間にツリーが変わったら、増えた棋譜だけを読む
    const targets = reloadedThisOpen.current
      ? files.filter((f) => !remembered.current.has(f.path) && !inFlight.current.has(f.path))
      : files;
    reloadedThisOpen.current = true;
    if (targets.length === 0) return;

    const seq = nextSeq.current++;
    const paths = targets.map((f) => f.path);
    const requests = paths.map((path) => {
      const known = remembered.current.get(path)?.read;
      return { path, stamp: known?.status === "read" ? known.stamp : null };
    });
    for (const path of paths) inFlight.current.add(path);
    setPending((n) => n + paths.length);
    setLoadError(false);

    // 閉じても待つ。読み終えた分は次に開いたときに使える
    readKifuHeaders(fileTree.path, requests)
      .then((reads) => {
        for (const read of reads) {
          if (read.status === "unchanged") continue;
          // 後から出した要求の結果を、先に出した要求の結果で上書きしない
          const known = remembered.current.get(read.path);
          if (!known || known.seq <= seq) remembered.current.set(read.path, { seq, read });
        }
      })
      .catch(() => setLoadError(true))
      .finally(() => {
        for (const path of paths) inFlight.current.delete(path);
        setPending((n) => n - paths.length);
        setVersion((v) => v + 1);
      });
  }, [isOpen, fileTree, files]);

  return useMemo(() => {
    let failed = 0;
    const entries = files.map((f) => {
      const known = remembered.current.get(f.path);
      const read = known?.read ?? null;
      if (read?.status === "failed") failed += 1;
      const cached = built.current.get(f.path);
      if (cached && cached.relPath === f.relPath && sameHeaders(cached.read, read)) {
        return cached.entry;
      }
      const info = read?.status === "read" ? gameInfoOf(read.fields) : null;
      const entry = catalogEntryOf(f.path, f.relPath, info);
      built.current.set(f.path, { relPath: f.relPath, read, entry });
      return entry;
    });
    return { entries, pending, failed, loadError, treeMissing: fileTree === null };
    // `version` は ref の中身が変わったことを知らせるためだけに依存に入れる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, pending, loadError, fileTree, version]);
}
