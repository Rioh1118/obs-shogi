import { useEffect, useMemo, useRef, useState } from "react";
import { useFileTree } from "@/entities/file-tree";
import { gameInfoOf, readKifuHeaders, type HeaderRead } from "@/entities/kifu-headers";
import { collectKifuFiles, type KifuFile } from "@/features/file-search/lib/collectKifuFiles";
import { catalogEntryOf, type CatalogEntry } from "@/features/file-search/lib/searchCatalog";

type Snapshot = Exclude<HeaderRead, { status: "unchanged" }>;

type Remembered = { seq: number; read: Snapshot };

type Built = { relPath: string; read: Snapshot | null; entry: CatalogEntry };

function sameFields(a: readonly [string, string][], b: readonly [string, string][]): boolean {
  return a.length === b.length && a.every(([k, v], i) => k === b[i][0] && v === b[i][1]);
}

function sameHeaders(a: Snapshot | null, b: Snapshot | null): boolean {
  if (a === b) return true;
  if (a?.status === "read" && b?.status === "read") return sameFields(a.fields, b.fields);
  return a?.status === "failed" && b?.status === "failed";
}

/** 棋譜検索の対象と、棋譜の情報の読み込みの状態 */
export type CatalogState = {
  entries: CatalogEntry[];
  /** 棋譜の情報を読み込んでいる棋譜の数 */
  pending: number;
  /** 棋譜の情報を読み込めなかった棋譜の数 */
  failed: number;
  /** 棋譜の情報を読み込む呼び出しの全体が失敗したかどうか */
  loadError: boolean;
  /** ファイルツリーを読み込んでいないかどうか */
  treeMissing: boolean;
};

/**
 * ファイルツリーの全部の棋譜を、照合に使用できる形で返す。
 *
 * `isOpen` が `true` になるたびに、変更された棋譜の情報を読み込む。読み込んだ情報は、`isOpen` が `false` になっても保持する。
 */
export function useKifuCatalog(isOpen: boolean): CatalogState {
  const { fileTree } = useFileTree();
  const remembered = useRef(new Map<string, Remembered>());
  const built = useRef(new Map<string, Built>());
  const inFlight = useRef(new Set<string>());
  const nextSeq = useRef(0);
  const reloadedThisOpen = useRef(false);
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

    readKifuHeaders(fileTree.path, requests)
      .then((reads) => {
        for (const read of reads) {
          if (read.status === "unchanged") continue;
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` は、`remembered` を更新したことを示す
  }, [files, pending, loadError, fileTree, version]);
}
