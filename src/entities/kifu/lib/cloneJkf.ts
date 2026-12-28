import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";

/** 棋譜、またはその一部を、`structuredClone` で複製する。値が `undefined` のプロパティも維持する */
export function cloneJkf<T extends JKFData | JKFMove | JKFMove[] | JKFMove[][]>(value: T): T {
  return structuredClone(value);
}
