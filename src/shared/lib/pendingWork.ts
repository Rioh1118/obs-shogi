import { useEffect } from "react";

/**
 * ウィンドウを閉じる前に終わらせるか、利用者に断るべき仕事。ウィンドウを閉じる要求を受けた時に `pendingWork` で読む。
 *
 * 書き込みは API の関数が、保存していない入力は描いている部品が届ける。どちらも外れた時に自分で消える。
 */
let lastWriteId = 0;
const writesInFlight = new Set<number>();
const unsavedInputs = new Map<symbol, string>();

/** ファイルへの書き込みを、終わるまで数える。書き込みには始めた順の番号を振る。渡した約束をそのまま返す */
export function trackFileWrite<T>(write: Promise<T>): Promise<T> {
  lastWriteId += 1;
  const id = lastWriteId;
  writesInFlight.add(id);
  return write.finally(() => {
    writesInFlight.delete(id);
  });
}

/**
 * 保存していない入力を、閉じる確認に出す名前で届ける。`null` なら届けない。
 * 部品が外れるか `null` に戻ると消える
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
  /** 終わっていないファイルへの書き込みの番号。始めた順 */
  writes: number[];
  /** 保存していない入力の名前。届いた順で、同じ名前は1つにまとめる */
  unsavedInputs: string[];
};

export function pendingWork(): PendingWork {
  return { writes: [...writesInFlight], unsavedInputs: [...new Set(unsavedInputs.values())] };
}
