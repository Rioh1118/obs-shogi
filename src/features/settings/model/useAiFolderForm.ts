import { useRef, useState } from "react";

import { describeFsError } from "@/entities/file-tree";
import type { CreateAiFolderResult } from "@/features/settings/model/useAiLibrary";

/**
 * 「評価関数と定跡のフォルダを作成」の欄の状態を持つ。
 *
 * 欄の部品でなくエンジンのフォルダの節が持つ。節を閉じると欄が消えるので、部品に持たせると打った名前が失われる。
 *
 * @param reveal 欄を描かせる（閉じた節を開く）。欄へ運ぶ前に呼ぶ。閉じたままだと運ぶ先も赤字も描かれない
 */
export function useAiFolderForm(
  createAiFolder: (name: string) => Promise<CreateAiFolderResult>,
  reveal: () => void,
) {
  const [draft, setDraft] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  // 名前を直せば通る失敗の文言。打った文字列は残す
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const focusInput = () => {
    reveal();
    inputRef.current?.focus();
  };

  const changeDraft = (value: string) => {
    setDraft(value);
    setError(null);
  };

  const submit = async () => {
    // state では間に合わない。Enter のキーリピートはレンダより速く、同じ名前で並走すると
    // 作れたのに「すでにあります」が出る
    if (inFlightRef.current) return;

    const name = draft.trim();
    if (!name) {
      focusInput();
      return;
    }

    inFlightRef.current = true;
    setIsCreating(true);
    try {
      const result = await createAiFolder(name);

      if (result === "created") {
        setError(null);
        setDraft("");
        return;
      }

      // どちらも名前は悪くない。打った名前も赤字も動かさず、結果は通知か診断が伝える
      if (result === "stale" || result === "diagnosed") return;

      // 打った名前は消さない。消すと、直すのではなく打ち直しになる
      setError(describeFsError(result.code));
      focusInput();
    } finally {
      inFlightRef.current = false;
      setIsCreating(false);
    }
  };

  return { draft, isCreating, error, inputRef, focusInput, changeDraft, submit };
}

export type AiFolderFormState = ReturnType<typeof useAiFolderForm>;
