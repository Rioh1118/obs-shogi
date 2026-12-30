import { useState } from "react";
import { DEFAULT_HANDICAP, type HandicapPreset } from "@/entities/kifu/model/handicap";
import type { JKFState } from "@/entities/kifu/model/jkf";
import { stateFromPreset, stateFromSfen } from "@/entities/position/lib/positionDraft";
import type { PositionDraft } from "@/features/position-editor/model/usePositionDraft";

/** 元にする局面。`handicap` と `studySfen` は、片方だけに値がある */
type Seed = {
  state: JKFState;
  handicap: HandicapPreset | null;
  /** 課題局面の SFEN */
  studySfen: string | null;
};

const handicapSeed = (handicap: HandicapPreset): Seed => ({
  state: stateFromPreset(handicap),
  handicap,
  studySfen: null,
});

/** SFEN を読み取れない場合は `null` を返す */
function studySeed(sfen: string): Seed | null {
  const state = stateFromSfen(sfen);
  return state && { state, handicap: null, studySfen: sfen };
}

/** 画面を開いた時点の局面を返す。`sfen` がない場合と、読み取れない場合は、平手である */
export function openingSeed(sfen: string | undefined): Seed {
  return (sfen ? studySeed(sfen) : null) ?? handicapSeed(DEFAULT_HANDICAP);
}

/**
 * 元にする局面と、変更する関数を返す。
 *
 * 編集した局面がある場合は、すぐに変更しないで、`pending` に保持する。`confirm` で変更して、`cancel` で取り消す。
 * `onLoaded` は、局面を盤に配置した時点で呼び出す。
 */
export function useSeedChoice(
  opened: Seed,
  { isDirty, loadSeed }: Pick<PositionDraft, "isDirty" | "loadSeed">,
  onLoaded: () => void,
) {
  const [chosen, setChosen] = useState(opened);
  const [pending, setPending] = useState<Seed | null>(null);

  const load = (seed: Seed) => {
    loadSeed(seed.state);
    setChosen(seed);
    onLoaded();
  };

  const choose = (seed: Seed) => {
    if (isDirty) setPending(seed);
    else load(seed);
  };

  return {
    chosen,
    pending,
    chooseHandicap: (preset: HandicapPreset) => choose(handicapSeed(preset)),
    /** SFEN を読み取れない場合は、何も実行しない */
    chooseStudyPosition: (sfen: string) => {
      const seed = studySeed(sfen);
      if (seed) choose(seed);
    },
    confirm: () => {
      if (pending === null) return;
      setPending(null);
      load(pending);
    },
    cancel: () => setPending(null),
  };
}
