/** 課題局面の研究状態と、画面に表示する名前。並びは、画面に表示する順序である */
export const STUDY_POSITION_STATES = [
  { value: "inbox", label: "未整理" },
  { value: "active", label: "研究中" },
  { value: "reference", label: "資料" },
  { value: "done", label: "完了" },
] as const;

export type StudyPositionState = (typeof STUDY_POSITION_STATES)[number]["value"];

export function studyPositionStateLabel(state: StudyPositionState): string {
  return (
    STUDY_POSITION_STATES.find((s) => s.value === state)?.label ?? STUDY_POSITION_STATES[0].label
  );
}

/** 課題局面。`createdAt` と `updatedAt` は ISO 8601 の形式の文字列である */
export type StudyPosition = {
  id: string;
  sfen: string;
  label: string;
  description: string;
  state: StudyPositionState;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};

/**
 * 課題局面のファイルの内容。`positions` 以外のプロパティは、現在のバージョンが定義していない
 * プロパティで、保存する時点で、読み込んだ値のまま書き込む。
 */
export type StudyPositionsFile = {
  positions: StudyPosition[];
  [unknownField: string]: unknown;
};

export type StudyPositionsState = {
  positions: StudyPosition[];
  /** ファイルを読み込んだかどうか。偽で `error` がある場合は、読み込みに失敗している */
  isLoaded: boolean;
  error: string | null;
};

export type CreateStudyPositionInput = {
  sfen: string;
  label: string;
  description: string;
  state: StudyPositionState;
  tags: string[];
};

export type UpdateStudyPositionInput = {
  id: string;
  sfen?: string;
  label?: string;
  description?: string;
  state?: StudyPositionState;
  tags?: string[];
};
