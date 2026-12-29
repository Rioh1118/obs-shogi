import type { EnginePreset, PresetId } from "@/entities/engine-presets";

/** 適用中のプリセットを先頭にして、残りを名前の順に並べた配列を返す。`presets` は変更しない。 */
export function presetsForList(
  presets: readonly EnginePreset[],
  selectedId: PresetId | null,
): EnginePreset[] {
  return [...presets].sort((a, b) => {
    if (a.id === selectedId) return -1;
    if (b.id === selectedId) return 1;
    return a.label.localeCompare(b.label);
  });
}

export function chunksOf<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

export type RowMoveKey = "ArrowUp" | "ArrowDown" | "Home" | "End";

const MOVE_KEYS: readonly string[] = ["ArrowUp", "ArrowDown", "Home", "End"] satisfies RowMoveKey[];

export function isRowMoveKey(key: string): key is RowMoveKey {
  return MOVE_KEYS.includes(key);
}

/** `at` 番目の行でキーを押した場合の、移動先の行の番号を返す。一覧の端で停止する。 */
export function movedRow(at: number, count: number, key: RowMoveKey): number {
  const last = count - 1;
  switch (key) {
    case "Home":
      return 0;
    case "End":
      return last;
    case "ArrowDown":
      return Math.min(last, at + 1);
    case "ArrowUp":
      return Math.max(0, at - 1);
  }
}
