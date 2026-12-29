import { TagsInput } from "@/shared/ui/Form/TagsInput";
import TextInput from "@/shared/ui/Form/TextInput";
import Textarea from "@/shared/ui/Form/Textarea";
import type { StudyPositionForm } from "@/features/study-position-save/lib/studyPositionForm";
import StudyPositionStateSegment from "@/features/study-position-save/ui/StudyPositionStateSegment";

type Props = {
  form: StudyPositionForm;
  onChange: (patch: Partial<StudyPositionForm>) => void;
  disabled: boolean;
};

export default function StudyPositionFields({ form, onChange, disabled }: Props) {
  return (
    <>
      <div className="sp-save__field">
        <TextInput
          label="タイトル"
          id="sp-save-label"
          value={form.label}
          onChange={(e) => onChange({ label: e.target.value })}
          placeholder="例: 角換わり腰掛銀の重要局面"
          disabled={disabled}
        />
      </div>

      <div className="sp-save__field">
        <span className="form__label">{"研究状態"}</span>
        <div>
          <StudyPositionStateSegment
            value={form.state}
            onChange={(state) => onChange({ state })}
            disabled={disabled}
          />
        </div>
      </div>

      <div className="sp-save__field">
        <TagsInput
          label="タグ"
          id="sp-save-tags"
          tags={form.tags}
          onChange={(tags) => onChange({ tags })}
          draft={form.tagDraft}
          onDraftChange={(tagDraft) => onChange({ tagDraft })}
          placeholder="戦法や戦型を入力…"
          disabled={disabled}
        />
      </div>

      <div className="sp-save__field">
        <Textarea
          label="メモ"
          id="sp-save-description"
          value={form.description}
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder="この局面についてのメモ…"
          rows={3}
          disabled={disabled}
        />
      </div>
    </>
  );
}
