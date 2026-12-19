import { bookInUse, type EnginePreset } from "@/entities/engine-presets";
import {
  bookChoices,
  bookReadAsDb,
  evalChoices,
  evalTypeOf,
} from "@/features/settings/lib/fileChoices";
import type { ProbeFailure } from "@/features/settings/lib/probeStatus";
import type { AiRootIndexState } from "@/features/settings/model/useAiRootIndex";
import { SField, SSection, SSelect } from "@/features/settings/ui/kit";
import EngineField from "@/features/settings/ui/engine-preset-dialog/sections/EngineField";
import EnginesDirBand from "@/features/settings/ui/engine-preset-dialog/sections/EnginesDirBand";

type Props = {
  draft: EnginePreset;
  enginePathError: string | undefined;
  library: AiRootIndexState;
  onEngineChosen: (enginePath: string) => void;
  /** `folder` はライブラリから選んだときのフォルダ。「指定しない」と現在の選択は `null` */
  onEvalChosen: (path: string, folder: string | null) => void;
  /** `null` は「使わない」 */
  onBookChosen: (path: string | null) => void;
  onRetry: () => void;
  onStop: () => void;
  probing: boolean;
  probeFailure: ProbeFailure | null;
};

/** 「使うもの」の節。エンジン、評価関数、定跡を選ぶ。 */
export default function UsedFilesSection({
  draft,
  enginePathError,
  library,
  onEngineChosen,
  onEvalChosen,
  onBookChosen,
  onRetry,
  onStop,
  probing,
  probeFailure,
}: Props) {
  const profiles = library.index?.profiles ?? [];
  const evals = evalChoices(profiles, draft.evalFilePath);
  const evalType = evalTypeOf(profiles, draft.evalFilePath);
  const bookUsed = bookInUse(draft);
  const books = bookChoices(profiles, bookUsed ? draft.bookFilePath : null);
  const readAsDb = bookUsed && bookReadAsDb(profiles, draft.bookFilePath);

  return (
    <SSection title="使うもの">
      {!library.hasRoot && (
        <div className="presetDialog__hintWarn">
          {/* プリセット編集はエンジン管理タブから開くので、利用者はもうそのタブにいる */}
          エンジンのフォルダが選択されていません。この画面を閉じ、「エンジン管理」の一番上の「エンジンのフォルダ」で選択してください。
        </div>
      )}
      <EnginesDirBand library={library} />

      <div className="presetDialog__stack">
        <EngineField
          draft={draft}
          error={enginePathError}
          library={library}
          onChosen={onEngineChosen}
          onRetry={onRetry}
          onStop={onStop}
          probing={probing}
          probeFailure={probeFailure}
        />

        <SField label="評価関数" hint={evalType ? `型: ${evalType}` : undefined}>
          <SSelect
            value={draft.evalFilePath}
            aria-label="評価関数"
            onChange={(e) =>
              onEvalChosen(
                e.target.value,
                evals.find((c) => c.value === e.target.value)?.folder ?? null,
              )
            }
            options={evals}
          />
        </SField>

        <SField
          label="定跡"
          description="選んだ定跡を検討で使い、定跡ビューにも出します。"
          hint={
            readAsDb
              ? "同じ名前の .db があると、エンジンは .ybb でなく .db を読み込みます。.ybb を使うには、.db を book フォルダの外へ移動してください。やねうら王 V9.00 など .ybb を読み込めない版では、.db を残してください（移動すると定跡なしで検討します）。"
              : undefined
          }
        >
          <SSelect
            value={bookUsed ? (draft.bookFilePath ?? "") : ""}
            aria-label="定跡"
            onChange={(e) => onBookChosen(e.target.value === "" ? null : e.target.value)}
            options={books}
          />
        </SField>
      </div>
    </SSection>
  );
}
