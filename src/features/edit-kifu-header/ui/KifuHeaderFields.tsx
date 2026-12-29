import {
  CSA_UNWRITABLE_FIELDS,
  KIFU_HEADER_FIELDS,
  type KifuHeaderField,
} from "@/entities/kifu/lib/kifuHeaderFields";
import { TagsInput } from "@/shared/ui/Form/TagsInput";
import TextInput from "@/shared/ui/Form/TextInput";
import { headerInputId } from "@/features/edit-kifu-header/lib/headerInputId";
import { headerLabel } from "@/features/edit-kifu-header/lib/headerLabels";
import type { KifuHeaderInput } from "@/features/edit-kifu-header/model/useKifuHeaderForm";

const DATE_TIME_EXAMPLE = "2024/08/31 10:00";

const PLACEHOLDERS: Partial<Record<KifuHeaderField, string>> = {
  startTime: DATE_TIME_EXAMPLE,
  endTime: DATE_TIME_EXAMPLE,
};

type Props = {
  form: KifuHeaderInput;
  handicap: boolean;
  savesAsCsa: boolean;
  disabled: boolean;
};

export default function KifuHeaderFields({ form, handicap, savesAsCsa, disabled }: Props) {
  return (
    <div className="kifu-header__fields">
      {KIFU_HEADER_FIELDS.map((field, index) => {
        const id = headerInputId(field);
        const refusal = form.refusals[field];
        const refusalId = `${id}-refusal`;
        return (
          <div className="kifu-header__row" key={field}>
            <TextInput
              label={headerLabel(field, handicap)}
              id={id}
              value={form.values[field]}
              onChange={(e) => form.edit(field, e.target.value)}
              placeholder={PLACEHOLDERS[field]}
              disabled={disabled || (savesAsCsa && CSA_UNWRITABLE_FIELDS.has(field))}
              aria-invalid={refusal ? true : undefined}
              aria-describedby={refusal ? refusalId : undefined}
              data-initial-focus={index === 0 ? "" : undefined}
            />
            {refusal && (
              <p className="kifu-header__refusal" id={refusalId}>
                {refusal}
              </p>
            )}
          </div>
        );
      })}
      <div className="kifu-header__row">
        <TagsInput
          label="タグ"
          id="kifu-header-tags"
          tags={form.tags}
          onChange={form.setTags}
          draft={form.tagDraft}
          onDraftChange={form.setTagDraft}
          disabled={disabled || savesAsCsa}
          layout="side"
        />
      </div>
    </div>
  );
}
