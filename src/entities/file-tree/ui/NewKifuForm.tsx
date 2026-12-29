import type { FormEvent, ReactNode } from "react";
import type { NewKifuFile } from "@/entities/file-tree/model/useNewKifuFile";
import FsErrorView from "@/entities/file-tree/ui/FsErrorView";
import Button from "@/shared/ui/Button/Button";
import Form from "@/shared/ui/Form/Form";
import FormField from "@/shared/ui/Form/FormField";

type Props = {
  file: NewKifuFile;
  /** 棋譜の内容を書き込めるかどうか。`false` の間は「作成」を押せない */
  hasContent?: boolean;
  onSubmit: () => Promise<void>;
  onCancel: () => void;
  children: ReactNode;
};

/** 棋譜のファイルを作成するフォーム。入力欄の下に、作成の失敗を表示する。 */
export default function NewKifuForm({
  file,
  hasContent = true,
  onSubmit,
  onCancel,
  children,
}: Props) {
  const { isNamed, isCreating, error } = file;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    return onSubmit();
  };

  return (
    <Form
      onSubmit={handleSubmit}
      foot={
        <>
          <Button onClick={onCancel} disabled={isCreating}>
            キャンセル
          </Button>
          <Button
            type="submit"
            tone="primary"
            isLoading={isCreating}
            disabled={!isNamed || !hasContent}
          >
            {isCreating ? "作成中…" : "作成"}
          </Button>
        </>
      }
    >
      {children}
      {error && (
        <FormField>
          <FsErrorView error={error} />
        </FormField>
      )}
    </Form>
  );
}
