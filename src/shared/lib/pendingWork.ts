import { useEffect } from "react";

let lastWriteId = 0;
const writesInFlight = new Set<number>();
const unsavedInputs = new Map<symbol, string>();

/** ファイルの書き込みを、完了または失敗するまで `pendingWork` の `writes` に含める。結果は `write` と同じである。 */
export function trackFileWrite<T>(write: Promise<T>): Promise<T> {
  lastWriteId += 1;
  const id = lastWriteId;
  writesInFlight.add(id);
  return write.finally(() => {
    writesInFlight.delete(id);
  });
}

/**
 * コンポーネントがマウントされている間、保存していない入力の名前を `pendingWork` の `unsavedInputs` に含める。
 *
 * @param name 利用者に表示する名前。保存していない入力がない場合は `null`
 */
export function useUnsavedInput(name: string | null): void {
  useEffect(() => {
    if (name == null) return;
    const key = Symbol(name);
    unsavedInputs.set(key, name);
    return () => {
      unsavedInputs.delete(key);
    };
  }, [name]);
}

export type PendingWork = {
  /** 完了していない書き込みの番号。開始した順である */
  writes: number[];
  /** 保存していない入力の名前。重複を含まない */
  unsavedInputs: string[];
};

export function pendingWork(): PendingWork {
  return { writes: [...writesInFlight], unsavedInputs: [...new Set(unsavedInputs.values())] };
}
