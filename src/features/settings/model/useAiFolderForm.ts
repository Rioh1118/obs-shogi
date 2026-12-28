import { useRef, useState } from "react";

import { describeFsError } from "@/entities/file-tree";
import type { CreateAiFolderResult } from "@/features/settings/model/useAiLibrary";

/**
 * 評価関数と定跡のフォルダの名前の入力と、作成の状態を管理する。
 *
 * @param reveal 入力欄を表示する関数。入力欄にフォーカスを移動する前に呼び出す
 */
export function useAiFolderForm(
  createAiFolder: (name: string) => Promise<CreateAiFolderResult>,
  reveal: () => void,
) {
  const [draft, setDraft] = useState("");
  const [isCreating, setIsCreating] = useState(false);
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

      if (result === "stale" || result === "diagnosed") return;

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
