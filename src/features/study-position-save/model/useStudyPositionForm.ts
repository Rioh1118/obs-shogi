import { useState } from "react";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";
import { MAX_TAGS, tagsWithDraft } from "@/shared/lib/tags";
import {
  formOf,
  isBlank,
  type StudyPositionForm,
} from "@/features/study-position-save/lib/studyPositionForm";

/**
 * `sfen` の局面の入力欄の値と、保存と削除の操作を返す。
 *
 * `record` は編集する課題局面で、新しく保存する場合は `null` である。マウントした後に届いた課題局面は、
 * 何も入力していない場合だけ `record` にする。
 * `onDone` は、保存または削除に成功した時点で呼び出す。呼び出した後も、`isBusy` は真のままである。
 */
export function useStudyPositionForm(sfen: string | null, onDone: () => void) {
  const { findBySfen, addPosition, updatePosition, deletePosition } = useStudyPositions();
  const listed = findBySfen(sfen);

  const [record, setRecord] = useState(listed);
  const [form, setForm] = useState(() => formOf(listed));
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isReplaced = listed?.id !== record?.id;
  if (isReplaced && !isBusy && (record !== null || isBlank(form))) {
    setRecord(listed);
    setForm(formOf(listed));
    setError(null);
  }

  const change = (patch: Partial<StudyPositionForm>) => setForm((prev) => ({ ...prev, ...patch }));

  const commit = async (action: () => Promise<unknown>, failureText: string) => {
    setIsBusy(true);
    setError(null);
    try {
      await action();
      onDone();
    } catch (e) {
      console.error("[study-position-save]", failureText, e);
      setError(e instanceof Error ? e.message : failureText);
      setIsBusy(false);
    }
  };

  const save = async () => {
    if (sfen === null || isBusy) return;
    const { label, state, description } = form;
    const tags = tagsWithDraft(form.tags, form.tagDraft, MAX_TAGS);
    change({ tags, tagDraft: "" });

    const values = { label, state, tags, description };
    await commit(
      () =>
        record ? updatePosition({ id: record.id, ...values }) : addPosition({ sfen, ...values }),
      "保存に失敗しました",
    );
  };

  const remove = async () => {
    if (record === null) return;
    await commit(() => deletePosition(record.id), "削除に失敗しました");
  };

  return { record, form, change, isBusy, error, save, remove };
}
