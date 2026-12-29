import { useState } from "react";
import type {
  KifuHeaderChanges,
  KifuHeaderField,
  KifuHeaderForm,
} from "@/entities/kifu/lib/kifuHeaderFields";
import { MAX_TAGS, sameTags, tagsWithDraft } from "@/shared/lib/tags";
import { checkHeaderInput, hasHeaderChanges } from "@/features/edit-kifu-header/lib/headerInput";

type Refusals = Partial<Record<KifuHeaderField, string>>;

type SubmitResult =
  | { status: "refused"; first: KifuHeaderField }
  | { status: "accepted"; changes: KifuHeaderChanges };

/** 棋譜の情報の入力の値と、変更する関数を返す。`opened` は、モーダルを開いた時点の値である。 */
export function useKifuHeaderForm(opened: KifuHeaderForm, savesAsCsa: boolean) {
  const [values, setValues] = useState(opened.values);
  const [tags, setTags] = useState(opened.tags);
  const [tagDraft, setTagDraft] = useState("");
  const [refusals, setRefusals] = useState<Refusals>({});

  const tagsToSave = tagsWithDraft(tags, tagDraft, MAX_TAGS);
  const isTagsChanged = !sameTags(opened.tags, tagsToSave);

  const edit = (field: KifuHeaderField, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setRefusals((prev) => ({ ...prev, [field]: undefined }));
  };

  /** 入力の途中のタグを確定して、保存する変更を返す。書き込めない値がある場合は、理由を `refusals` に設定する */
  const submit = (): SubmitResult => {
    setTags(tagsToSave);
    setTagDraft("");

    const { changes, refusals: refused } = checkHeaderInput(opened.values, values, savesAsCsa);
    setRefusals(Object.fromEntries(refused));
    if (refused.length > 0) return { status: "refused", first: refused[0][0] };
    return {
      status: "accepted",
      changes: isTagsChanged ? { ...changes, tags: tagsToSave } : changes,
    };
  };

  return {
    values,
    edit,
    tags,
    setTags,
    tagDraft,
    setTagDraft,
    refusals,
    isChanged: isTagsChanged || hasHeaderChanges(opened.values, values),
    submit,
  };
}

export type KifuHeaderInput = ReturnType<typeof useKifuHeaderForm>;
