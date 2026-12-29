import { useLayoutEffect, useRef, useState } from "react";
import { pickFailedMessage } from "@/shared/ui/Form/folderFieldText";

/** OS のダイアログで選択した結果。`cancelled` は値を変更しない。`refused` は値を変更しないで、`message` を表示する */
export type FolderPickOutcome =
  { kind: "cancelled" } | { kind: "chosen"; value: string } | { kind: "refused"; message: string };

type Options = {
  label: string;
  value: string;
  disabled: boolean;
  onPick: (value: string) => Promise<FolderPickOutcome>;
  onChange: (value: string) => void;
  /** 結果を適用した後に呼び出す。結果を破棄した場合は呼び出さない */
  onSettled: () => void;
};

/**
 * OS のダイアログでフォルダを選択する処理の、実行と結果。
 *
 * 結果を返す前に、`value` か `disabled` が変わった場合、`discard` を呼び出した場合、アンマウントした場合は、結果を破棄する。
 */
export function useFolderPick({ label, value, disabled, onPick, onChange, onSettled }: Options) {
  const [isPicking, setIsPicking] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const latestRunRef = useRef(0);

  useLayoutEffect(
    () => () => {
      latestRunRef.current += 1;
    },
    [value, disabled],
  );

  const discard = () => {
    latestRunRef.current += 1;
    setRefusal(null);
  };

  const pick = async () => {
    discard();
    const run = latestRunRef.current;
    setIsPicking(true);
    let outcome: FolderPickOutcome;
    try {
      outcome = await onPick(value);
    } catch (error) {
      outcome = { kind: "refused", message: pickFailedMessage(label, String(error)) };
    }
    setIsPicking(false);
    if (run !== latestRunRef.current) return;
    if (outcome.kind === "chosen") onChange(outcome.value);
    if (outcome.kind === "refused") setRefusal(outcome.message);
    onSettled();
  };

  return { isPicking, refusal, pick, discard };
}
