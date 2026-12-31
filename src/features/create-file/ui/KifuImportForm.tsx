import { useEffect, useRef } from "react";
import { KifuFileFields, NewKifuForm, useFileTree, useNewKifuFile } from "@/entities/file-tree";
import { useKifuText } from "@/features/create-file/model/useKifuText";
import ImportedKifuSummary from "@/features/create-file/ui/ImportedKifuSummary";
import "@/features/create-file/ui/KifuImportForm.scss";

const ID_PREFIX = "kifu-import";
const TEXT_ID = `${ID_PREFIX}-raw`;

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
      <div className="kifu-import__source">
        <div className="kifu-import__source-head">
          <label htmlFor={TEXT_ID}>棋譜のテキスト</label>
          <span id={`${TEXT_ID}-formats`} className="kifu-import__formats">
            KIF、KI2、CSA、JKF
          </span>
        </div>
        <textarea
          className="form__textarea kifu-import__text"
          id={TEXT_ID}
          ref={textRef}
          aria-describedby={`${TEXT_ID}-formats`}
          placeholder="棋譜のテキストを貼り付けてください"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>

      <NewKifuForm
        file={file}
        hasContent={read?.readable === true}
        onSubmit={submit}
        onCancel={onCancel}
      >
        <KifuFileFields file={file} idPrefix={ID_PREFIX} />

        <section>
          <h3 className="kifu-import__result-title">読み取った内容</h3>
          <div role="status">
            {read === null && (
              <p className="kifu-import__empty">貼り付けると、対局者と手数を表示します。</p>
            )}
            {read?.readable && (
              <ImportedKifuSummary format={read.format} moves={read.moves} jkf={read.jkf} />
            )}
            {read && !read.readable && (
              <>
                <p className="kifu-import__unreadable">棋譜として読み取れませんでした</p>
                <p className="kifu-import__cause">
                  {read.message}
                  棋譜の全体を貼り付けてください。
                </p>
              </>
            )}
          </div>
        </section>
      </NewKifuForm>
    </div>
  );
}

export default KifuImportForm;
