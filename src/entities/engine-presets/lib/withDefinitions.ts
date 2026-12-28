import type { ProbeOutcome, UsiOptionDef } from "@/entities/engine";
import type { EnginePreset } from "@/entities/engine-presets/model/types";

/**
 * 保存する形式の定義を返す。Rust がエンジンの情報を読み込むたびに設定する値（`label`、`group`、
 * `sentWithBook`）を含まない
 */
export function storedDefinitions(defs: UsiOptionDef[] | null | undefined): UsiOptionDef[] | null {
  if (!defs) return null;
  return defs.map((d) => {
    const { label: _label, group: _group, sentWithBook: _sentWithBook, ...stored } = d;
    return stored as UsiOptionDef;
  });
}

/** エンジンの情報の読み込みと、`definitionsFor` の比較に使用するパスを返す */
export function probePathOf(enginePath: string): string {
  return enginePath.trim();
}

/**
 * プリセットの `definitions` が、現在の `enginePath` のエンジンの定義である場合に真を返す。
 * `reservedNames` がない場合は偽を返す。
 *
 * `enginePath` を変更しても、前のエンジンの `definitions` は残る。`definitions` を読み取る前に、
 * この関数で判定する。
 */
export function hasCurrentDefinitions(
  preset: Pick<EnginePreset, "enginePath" | "definitions" | "definitionsFor" | "reservedNames">,
): boolean {
  return (
    Boolean(preset.definitions) &&
    preset.reservedNames != null &&
    preset.definitionsFor === probePathOf(preset.enginePath)
  );
}

/**
 * 読み込んだエンジンの情報を設定したプリセットを返す。`options` は変更しない。`outcome` が、現在の
 * `enginePath` と異なるエンジンの情報の場合は、`cur` をそのまま返す
 */
export function withDefinitions(
  cur: EnginePreset,
  outcome: ProbeOutcome,
  probedAt: string,
): EnginePreset {
  if (probePathOf(cur.enginePath) !== outcome.enginePath) return cur;
  return {
    ...cur,
    definitions: outcome.definitions,
    reservedNames: outcome.reserved,
    definitionsFor: outcome.enginePath,
    probedAt,
    engineName: outcome.name,
    engineAuthor: outcome.author,
  };
}
