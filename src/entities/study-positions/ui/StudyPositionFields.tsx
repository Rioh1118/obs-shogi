import type { StudyPositionForm } from "@/entities/study-positions/lib/studyPositionForm";
import StudyPositionStateSegment from "@/entities/study-positions/ui/StudyPositionStateSegment";
import { MAX_TAGS } from "@/shared/lib/tags";
import { TagsInput } from "@/shared/ui/Form/TagsInput";
import Textarea from "@/shared/ui/Form/Textarea";
import TextInput from "@/shared/ui/Form/TextInput";
import "@/entities/study-positions/ui/StudyPositionFields.scss";

type Props = {
  form: StudyPositionForm;
  onChange: (patch: Partial<StudyPositionForm>) => void;
  /** 保存または削除が失敗した理由。ない場合は `null` */
  error: string | null;
  disabled: boolean;
};

/** 課題局面の4つの入力欄。失敗した理由は、入力欄の上に表示する。 */
export default function StudyPositionFields({ form, onChange, error, disabled }: Props) {
  return (
    <div className="study-fields">
      {error && (
        <p className="study-fields__error" role="alert">
          {error}
        </p>
      )}

      <TextInput
        label="タイトル"
        id="study-position-label"
        value={form.label}
        onChange={(e) => onChange({ label: e.target.value })}
        disabled={disabled}
      />

      <div className="form__field">
        <span className="form__label">状態</span>
        <div>
          <StudyPositionStateSegment
            value={form.state}
            onChange={(state) => onChange({ state })}
            disabled={disabled}
          />
        </div>
      </div>

      <TagsInput
        label={`タグ（${MAX_TAGS}個まで）`}
        id="study-position-tags"
        tags={form.tags}
        onChange={(tags) => onChange({ tags })}
        draft={form.tagDraft}
        onDraftChange={(tagDraft) => onChange({ tagDraft })}
        placeholder="Enter で追加"
        disabled={disabled}
      />

      <Textarea
        label="メモ"
        id="study-position-description"
        value={form.description}
        onChange={(e) => onChange({ description: e.target.value })}
        rows={6}
        disabled={disabled}
      />
    </div>
  );
}
