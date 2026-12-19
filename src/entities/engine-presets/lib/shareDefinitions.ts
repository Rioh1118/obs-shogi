import type { EnginePreset } from "@/entities/engine-presets/model/types";

/**
 * 同じ中身のオプションの定義を、プリセットどうしで1つの配列にまとめる。保存ファイルの形は変えない
 * （書くときは各プリセットに同じ中身を書き出す）。
 *
 * 同じエンジンを指すプリセットは同じ定義を持つので、500件でも中身はエンジンの数だけになる。
 * まとめるのは読み込んだときだけ。複製は元と配列を分けて作る（`duplicatePreset`）ので、保存のたびにはまとめない
 */
export function createDefinitionsSharer() {
  const byContent = new Map<string, NonNullable<EnginePreset["definitions"]>>();
  const shared = new WeakSet<object>();

  return (presets: EnginePreset[]): EnginePreset[] =>
    presets.map((preset) => {
      const definitions = preset.definitions;
      if (!definitions || shared.has(definitions)) return preset;
      const content = JSON.stringify(definitions);
      const known = byContent.get(content);
      if (known) return { ...preset, definitions: known };
      byContent.set(content, definitions);
      shared.add(definitions);
      return preset;
    });
}
