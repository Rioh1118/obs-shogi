import { useEffect, useRef, useState } from "react";
import { causeOf } from "@/entities/study-positions/lib/causeOf";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";
import { MAX_TAGS, tagsWithDraft } from "@/shared/lib/tags";
import {
  formOf,
  isBlank,
  type StudyPositionForm,
} from "@/entities/study-positions/lib/studyPositionForm";

export type StudyPositionChange = "saved" | "deleted";

/**
 * `sfen` の局面の入力欄の値と、保存と削除の操作を返す。
 *
 * `editingId` を指定した場合は、その課題局面を編集する。指定しない場合は、`sfen` と同じ局面の課題局面を編集する。
 * 読み取れない `sfen` では、同じ局面を検索できないので、課題局面を選択して編集する場合は `editingId` を指定する。
 *
 * `record` は編集する課題局面で、新しく保存する場合は `null` である。マウントした後に届いた課題局面は、
 * 何も入力していない場合だけ `record` にする。
 * `onDone` は、保存または削除に成功した時点で呼び出す。呼び出した後も、`isBusy` は真のままである。完了する前に
 * アンマウントした場合は、呼び出さない。
 */
export function useStudyPositionForm(
  sfen: string | null,
  onDone: (change: StudyPositionChange) => void,
  editingId?: string,
) {
  const { state, findBySfen, addPosition, updatePosition, deletePosition } = useStudyPositions();
  const listed =
    editingId === undefined
      ? findBySfen(sfen)
      : (state.positions.find((p) => p.id === editingId) ?? null);

  const [record, setRecord] = useState(listed);
  const [form, setForm] = useState(() => formOf(listed));
  const [running, setRunning] = useState<StudyPositionChange | null>(null);
  const isBusy = running !== null;
  const [error, setError] = useState<string | null>(null);

  const isMounted = useRef(false);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const isReplaced = listed?.id !== record?.id;
  if (isReplaced && !isBusy && (record !== null || isBlank(form))) {
    setRecord(listed);
    setForm(formOf(listed));
    setError(null);
  }

  const change = (patch: Partial<StudyPositionForm>) => setForm((prev) => ({ ...prev, ...patch }));

  const commit = async (
    action: () => Promise<unknown>,
    change: StudyPositionChange,
    failureText: string,
  ) => {
    setRunning(change);
    setError(null);
    try {
      await action();
      if (isMounted.current) onDone(change);
    } catch (e) {
      console.error("[study-position-save]", failureText, e);
      setError(`${failureText}\n${causeOf(e)}`);
      setRunning(null);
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
      "saved",
      "保存できませんでした。入力した内容は残っています。",
    );
  };

  const remove = async () => {
    if (record === null) return;
    await commit(() => deletePosition(record.id), "deleted", "削除できませんでした。");
  };

  const isChanged = JSON.stringify(form) !== JSON.stringify(formOf(record));

  return {
    record,
    form,
    change,
    isChanged,
    isBusy,
    isSaving: running === "saved",
    error,
    save,
    remove,
  };
}
