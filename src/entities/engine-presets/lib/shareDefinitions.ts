import type { EnginePreset } from "@/entities/engine-presets/model/types";

/**
 * 同じ内容の `definitions` があるプリセットが、1つの配列を共有するように変更する関数を返す。
 * 関数は、以前の呼び出しで受け取った配列も共有の対象にする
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
