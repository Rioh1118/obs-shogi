import { useState } from "react";
import { DEFAULT_HANDICAP, type HandicapPreset } from "@/entities/kifu/model/handicap";
import type { JKFState } from "@/entities/kifu/model/jkf";
import { stateFromPreset, stateFromSfen } from "@/entities/position/lib/positionDraft";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import type { PositionDraft } from "@/features/position-editor/model/usePositionDraft";

type Seed = {
  /** 確認の文に表示する名前 */
  name: string;
  state: JKFState;
  /** 課題局面の場合は `null` */
  handicap: HandicapPreset | null;
};

/**
 * 元にする局面と、変更する関数を返す。
 *
 * 編集した局面がある場合は、すぐに変更しないで、`pending` に保持する。`confirm` で変更して、`cancel` で取り消す。
 * `onLoaded` は、局面を盤に配置した時点で呼び出す。
 */
export function useSeedChoice(
  { isDirty, loadSeed }: Pick<PositionDraft, "isDirty" | "loadSeed">,
  onLoaded: () => void,
) {
  const [handicap, setHandicap] = useState<HandicapPreset | null>(DEFAULT_HANDICAP);
  const [pending, setPending] = useState<Seed | null>(null);

  const load = (seed: Seed) => {
    loadSeed(seed.state);
    setHandicap(seed.handicap);
    onLoaded();
  };

  const choose = (seed: Seed) => {
    if (isDirty) setPending(seed);
    else load(seed);
  };

  return {
    /** 選択した手合割。課題局面を選択した場合は `null` */
    handicap,
    pending,
    chooseHandicap: (preset: HandicapPreset) =>
      choose({ name: "別の手合割", state: stateFromPreset(preset), handicap: preset }),
    /** SFEN を読み取れない課題局面の場合は、何も実行しない */
    chooseStudyPosition: ({ sfen }: StudyPosition) => {
      const state = stateFromSfen(sfen);
      if (state) choose({ name: "この課題局面", state, handicap: null });
    },
    confirm: () => {
      if (pending === null) return;
      setPending(null);
      load(pending);
    },
    cancel: () => setPending(null),
  };
}
