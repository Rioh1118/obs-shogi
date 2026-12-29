import { useEffect, useRef } from "react";
import {
  KifuNameFields,
  NewKifuForm,
  SaveDirField,
  useFileTree,
  useNewKifuFile,
} from "@/entities/file-tree";
import FormField from "@/shared/ui/Form/FormField";
import Textarea from "@/shared/ui/Form/Textarea";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import { useKifuText } from "@/features/create-file/model/useKifuText";
import ImportedKifuSummary from "@/features/create-file/ui/ImportedKifuSummary";
import "@/features/create-file/ui/KifuImportForm.scss";

const HOW_TO_FIX = "KIF / KI2 / CSA / JKF のいずれかを、先頭から末尾まで貼り付けてください。";
const ID_PREFIX = "kifu-import";

type Props = {
  onCreated: (absPath: string) => void;
  onCancel: () => void;
  hidden?: boolean;
  /** 表示した時点で、貼り付ける入力欄にフォーカスを移動するかどうか */
  focusOnShow?: boolean;
  dirPath: string;
  onSubmittingChange?: (submitting: boolean) => void;
  /** 棋譜のテキストを貼り付けているかどうかが変わった時点で呼び出す */
  onDirtyChange?: (dirty: boolean) => void;
};

function KifuImportForm({
  onCreated,
  onCancel,
  hidden = false,
  focusOnShow = true,
  dirPath,
  onSubmittingChange,
  onDirtyChange,
}: Props) {
  const { importKifuFile } = useFileTree();
  const file = useNewKifuFile({
    memory: "create_file",
    initialDir: dirPath,
    onCreated,
    onCreatingChange: onSubmittingChange,
  });
  const { text, setText, read } = useKifuText();

  const textRef = useRef<HTMLTextAreaElement>(null);
  const isDirty = read !== null;

  const submit = async () => {
    if (!read?.readable) return;
    await file.create((dir, { fileName }) => importKifuFile(dir, fileName, text.trim()));
  };

  useEffect(() => {
    if (hidden || !focusOnShow) return;
    requestAnimationFrame(() => textRef.current?.focus());
  }, [hidden, focusOnShow]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  return (
    <div className="kifu-import" hidden={hidden}>
      <NewKifuForm
        file={file}
        hasContent={read?.readable === true}
        onSubmit={submit}
        onCancel={onCancel}
      >
        <FormField>
          <Textarea
            label="棋譜テキスト"
            id={`${ID_PREFIX}-raw`}
            ref={textRef}
            placeholder=".kif / .ki2 / .csa / .jkf を貼り付け"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </FormField>

        {read?.readable && (
          <ImportedKifuSummary format={read.format} moves={read.moves} jkf={read.jkf} />
        )}
        {read && !read.readable && (
          <InlineNotice
            tier="danger"
            title="棋譜として読めませんでした"
            body={`${read.message}${HOW_TO_FIX}`}
          />
        )}

        <FormField horizontal>
          <KifuNameFields file={file} idPrefix={ID_PREFIX} />
          <SaveDirField file={file} idPrefix={ID_PREFIX} />
        </FormField>
      </NewKifuForm>
    </div>
  );
}

export default KifuImportForm;
