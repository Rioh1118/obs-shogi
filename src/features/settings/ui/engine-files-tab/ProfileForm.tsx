import Button from "@/shared/ui/Button/Button";
import type { ProfileFormState } from "@/features/settings/model/useProfileForm";
import { SInput } from "@/features/settings/ui/kit";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";

type Props = {
  form: ProfileFormState;
};

export function ProfileForm({ form }: Props) {
  return (
    <>
      <div className="engineFolder__createRow">
        <SInput
          ref={form.inputRef}
          value={form.draft}
          invalid={!!form.error}
          onChange={(e) => form.changeDraft(e.target.value)}
          aria-label="作成するフォルダの名前"
          placeholder="名前（例: Suisho）"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !isImeComposing(e.nativeEvent) && isUnmodified(e)) {
              void form.submit();
            }
          }}
        />
        <Button onClick={form.submit} isLoading={form.isCreating} disabled={!form.draft.trim()}>
          作成
        </Button>
      </div>
      {/* VoiceOver は、文と同時に追加した `role="alert"` の要素を読み上げないので、要素を常に配置する。 */}
      <p className="engineFolder__createError" role="alert">
        {form.error ?? ""}
      </p>
    </>
  );
}
