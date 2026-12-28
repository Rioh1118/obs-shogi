import type { EngineCandidate, Launchability } from "@/entities/ai-library/api/aiLibrary";
import { isEngineForThisMachine } from "@/entities/ai-library/lib/engineCandidate";
import { isFileKind } from "@/features/settings/lib/fileChoices";
import { getBaseName } from "@/shared/lib/path";

const LAUNCHABILITY_NOTE: Record<Launchability, string | null> = {
  ready: null,
  notExecutable: "実行権限がありません",
  quarantined: "macOS がまだ開くのを許可していません",
  unreadable: "読めません",
  wrongPlatform: "別の OS か CPU 向けです",
};

type PresetEngineOption = {
  value: string;
  label: string;
  disabled: boolean;
  note: string | null;
};

export function isSelectableEngine(candidate: EngineCandidate): boolean {
  return isEngineForThisMachine(candidate) && isFileKind(candidate.kind);
}

/** エンジンの選択肢を返す。起動できない候補も含めて、ラベルに理由を付ける。 */
export function presetEngineOptions(engines: EngineCandidate[]): PresetEngineOption[] {
  return engines.map((e) => {
    const note = LAUNCHABILITY_NOTE[e.launchability];
    return {
      value: e.path,
      label: note ? `${e.entry}（${note}）` : e.entry,
      disabled: !isSelectableEngine(e),
      note,
    };
  });
}

/** `current` が候補にない場合に、現在の選択として先頭に追加する。 */
export function keepCurrentEngine(
  options: PresetEngineOption[],
  current: string,
): PresetEngineOption[] {
  const path = current.trim();
  if (!path || options.some((o) => o.value === path)) return options;
  return [
    { value: path, label: `${getBaseName(path)}（現在の選択）`, disabled: false, note: null },
    ...options,
  ];
}
