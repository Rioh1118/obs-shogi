import Button from "@/shared/ui/Button/Button";
import type { AiFolderFormState } from "@/features/settings/model/useAiFolderForm";
import { SField, SInput } from "@/features/settings/ui/kit";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";

type Props = {
  form: AiFolderFormState;
};

export function AiFolderForm({ form }: Props) {
  return (
    <SField label="名前" inline>
      <div className="engineFolder__createRow">
        <SInput
          ref={form.inputRef}
          value={form.draft}
          invalid={!!form.error}
          onChange={(e) => form.changeDraft(e.target.value)}
          placeholder="名前を入力"
          onKeyDown={(e) => {
            // 変換を確定する Enter は日本語入力のもの。作成しない
            if (e.key === "Enter" && !isImeComposing(e.nativeEvent) && isUnmodified(e)) {
              void form.submit();
            }
          }}
        />
        <Button onClick={form.submit} isLoading={form.isCreating} disabled={!form.draft.trim()}>
          作成
        </Button>
        <span className="engineFolder__createExample">例: Suisho / 研究用A</span>
      </div>
      {/* 中身と同時に DOM へ入れると VoiceOver が live region の変化として読まないので常設する */}
      <p className="engineFolder__createError" role="alert">
        {form.error ?? ""}
      </p>
    </SField>
  );
}
