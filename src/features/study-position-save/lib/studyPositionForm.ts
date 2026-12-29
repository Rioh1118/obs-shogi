import type { StudyPosition, StudyPositionState } from "@/entities/study-positions/model/types";

/** 入力欄の値 */
export type StudyPositionForm = {
  label: string;
  state: StudyPositionState;
  tags: string[];
  /** タグの入力欄の、確定していない文字列 */
  tagDraft: string;
  description: string;
};

/** 課題局面の値を設定した入力欄の値を返す。`null` の場合は、何も入力していない値を返す。 */
export function formOf(record: StudyPosition | null): StudyPositionForm {
  return {
    label: record?.label ?? "",
    state: record?.state ?? "inbox",
    tags: record?.tags ?? [],
    tagDraft: "",
    description: record?.description ?? "",
  };
}

export function isBlank({ label, state, tags, tagDraft, description }: StudyPositionForm): boolean {
  return (
    label === "" && state === "inbox" && tags.length === 0 && tagDraft === "" && description === ""
  );
}
