import type { ProbeOutcome } from "@/entities/engine";
import {
  type EnginePreset,
  fitValues,
  type UsiOptionMap,
  withDefinitions,
} from "@/entities/engine-presets";
import type { FitNote } from "@/features/settings/lib/fitNote";
import type { ProbeFailure } from "@/features/settings/lib/probeStatus";

/**
 * プリセット編集の下書きと取得の状態。判定表は `docs/state-transitions/engine-preset-dialog.md`。
 *
 * 取得の結果を当てるのは、その取得がいまの取得で、下書きのエンジンが取得したエンジンのときだけ。
 * 別々の state に持つと、どれか1つだけが古いまま残る形が組める
 */
export type PresetDialogState = {
  draft: EnginePreset | null;
  /**
   * 定義に当てる元の値。開いたときのプリセットの値に、この画面で利用者が変えた値を重ねたもの。
   * 当てた後の下書きから当て直すと、あるエンジンで外した値が、その値を受ける別のエンジンへ戻らなくなる
   */
  baseline: UsiOptionMap;
  /** 進んでいる取得。`null` なら取得していない（やめた回も） */
  probe: { token: number; enginePath: string } | null;
  probeFailure: ProbeFailure | null;
  fitNote: FitNote | null;
  /**
   * 開いてから利用者が下書きを変えたか。ウィンドウを閉じる前の確認に出す。
   * 取得と空欄の補完も下書きを変えるので、下書きを開いたときの値と比べては決めない
   */
  touched: boolean;
};

export const initialPresetDialogState: PresetDialogState = {
  draft: null,
  baseline: {},
  probe: null,
  probeFailure: null,
  fitNote: null,
  touched: false,
};

export type PresetDialogAction =
  /** プリセットから下書きを作る（開いたとき・プリセットが読み直されたとき） */
  | { type: "opened"; preset: EnginePreset }
  /** 値以外の欄の編集 */
  | { type: "edited"; update: (cur: EnginePreset) => EnginePreset }
  /** 開いたときの空欄の補完。利用者の編集に数えない */
  | { type: "autofilled"; update: (cur: EnginePreset) => EnginePreset }
  /** オプションの値を変える。`null` で消す */
  | { type: "optionSet"; name: string; value: string | null }
  /** 挙げた名前のオプションの値を消す。呼び出し側は「エンジン設定」の画面に出ている行だけを渡す */
  | { type: "optionsCleared"; names: string[] }
  | { type: "probeStarted"; token: number; enginePath: string }
  /** `token` がいま待っている取得でなければ捨てる。やめた回と撃ち直した回の結果がここへ来る */
  | { type: "probeSucceeded"; token: number; outcome: ProbeOutcome; probedAt: string }
  /** 捨てる条件は `probeSucceeded` と同じ */
  | { type: "probeFailed"; token: number; failure: Omit<ProbeFailure, "enginePath"> }
  /** 待ちをやめる。後から返った結果は `token` が合わずに捨てる */
  | { type: "probeAbandoned" };

function withOption(options: UsiOptionMap, name: string, value: string | null): UsiOptionMap {
  const next = { ...options };
  if (value == null) delete next[name];
  else next[name] = value;
  return next;
}

export function presetDialogReducer(
  state: PresetDialogState,
  action: PresetDialogAction,
): PresetDialogState {
  switch (action.type) {
    case "opened":
      // 取得中のフラグは残す。読み直しで下書きを作り直しても取得は進んでいて、下ろすと取得中に保存が開く
      return {
        ...state,
        draft: action.preset,
        baseline: { ...action.preset.options },
        fitNote: null,
        touched: false,
      };

    case "edited":
    case "autofilled": {
      if (!state.draft) return state;
      const draft = action.update(state.draft);
      if (draft === state.draft) return state;
      return { ...state, draft, touched: state.touched || action.type === "edited" };
    }

    case "optionSet":
      if (!state.draft) return state;
      // 当てる元の値にも重ね、定義に当て直しても残す
      return {
        ...state,
        draft: {
          ...state.draft,
          options: withOption(state.draft.options, action.name, action.value),
        },
        baseline: withOption(state.baseline, action.name, action.value),
        touched: true,
      };

    case "optionsCleared": {
      if (!state.draft) return state;
      let options = state.draft.options;
      let baseline = state.baseline;
      for (const name of action.names) {
        options = withOption(options, name, null);
        baseline = withOption(baseline, name, null);
      }
      // 消した値について「保存すると確定します」と言い続けない
      return {
        ...state,
        draft: { ...state.draft, options },
        baseline,
        fitNote: null,
        touched: true,
      };
    }

    case "probeStarted":
      return {
        ...state,
        probe: { token: action.token, enginePath: action.enginePath },
        probeFailure: null,
      };

    case "probeSucceeded": {
      if (state.probe?.token !== action.token) return state;
      const fitted = fitValues(state.baseline, action.outcome.definitions, action.outcome.reserved);
      const note: FitNote = {
        enginePath: action.outcome.enginePath,
        clamped: fitted.clamped,
        dropped: fitted.dropped,
      };
      const cur = state.draft;
      const withDefs = cur ? withDefinitions(cur, action.outcome, action.probedAt) : cur;
      // 取得を撃たずにパスが変わっていた（`withDefinitions` が同じ参照を返した）なら当てない。
      // 一覧はそのパスには出ない（`fitNoteLines`）
      const draft = withDefs && withDefs !== cur ? { ...withDefs, options: fitted.options } : cur;
      return { ...state, draft, probe: null, fitNote: note };
    }

    case "probeFailed":
      if (state.probe?.token !== action.token) return state;
      return {
        ...state,
        probe: null,
        probeFailure: { ...action.failure, enginePath: state.probe.enginePath },
      };

    case "probeAbandoned":
      return { ...state, probe: null };
  }
}
