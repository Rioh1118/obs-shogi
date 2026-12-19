import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  FsErrorView,
  isResolvedByConflictDialog,
  useFileTree,
  useSaveDir,
  type FsError,
} from "@/entities/file-tree";
import { KIFU_FORMAT_OPTIONS } from "@/entities/kifu/model/kifu";
import Form from "@/shared/ui/Form/Form";
import FormField from "@/shared/ui/Form/FormField";
import Textarea from "@/shared/ui/Form/Textarea";
import TextInput from "@/shared/ui/Form/TextInput";
import Select from "@/shared/ui/Form/Select";
import FolderField from "@/shared/ui/Form/FolderField";
import Button from "@/shared/ui/Button/Button";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import { useKifuImportDraft } from "@/features/create-file/model/useKifuImportDraft";
import ImportedKifuSummary from "@/features/create-file/ui/ImportedKifuSummary";
import "@/features/create-file/ui/KifuImportForm.scss";

/**
 * 貼り直せば直るかもしれないことを、このタブの言葉で添える
 *
 * **読めたかを判定する側（`readKifuText`）に混ぜない。** 同じ失敗はファイルを開く
 * 経路でも起きるので、出典に「貼り付けてください」と書くと、貼ってもいない利用者へ
 * 貼り直しを求めることになる。
 */
const HOW_TO_FIX = "KIF / KI2 / CSA / JKF のいずれかを、先頭から末尾まで貼り付けてください。";

function KifuImportForm({
  onCreated,
  onCancel,
  hidden = false,
  focusOnShow = true,
  dirPath,
  onSubmittingChange,
  onDirtyChange,
}: {
  /** 取り込めたとき。作られた絶対パスを渡す。親のモーダルは**確認を通さずに**閉じる（捨てるものが無い） */
  onCreated: (absPath: string) => void;
  /**
   * 利用者が「キャンセル」を押した
   *
   * **親のモーダルの `requestClose` を通す。** 直に閉じると、隣のタブで組みかけの局面を持っていても
   * 確認を1つも通らずに消える（閉じる経路は Esc・覆い・両方のタブの取り消しで4つある）。
   */
  onCancel: () => void;
  /** 親のモーダルが別のタブを出しているあいだ。**外さずに隠す**ので、貼りかけの棋譜は残る */
  hidden?: boolean;
  /**
   * 出たときに貼る欄へフォーカスを移すか
   *
   * 親のモーダルは、矢印でタブを移したときに偽にする。移すと、続けて押した矢印が欄のカーソルを動かし、
   * タブの並びへ戻れない
   */
  focusOnShow?: boolean;
  /** ツリーから開いたときの保存先。ようこそ画面から開くと来ない */
  dirPath: string;
  /**
   * 取り込み中かどうかを親のモーダルへ知らせる
   *
   * 親のモーダルはこのあいだタブを沈め、閉じる経路も止める。知らせないと、送信の途中で
   * このタブが外れて**失敗を出す場所ごと消える**。
   */
  onSubmittingChange?: (submitting: boolean) => void;
  /**
   * 貼りかけを親のモーダルへ知らせる
   *
   * 閉じるときの確認は親のモーダルが出す（状態遷移表の直交軸「捨てるもの」）。
   * 捨てるものは隣のタブの組みかけにもあり、**両方を数えられるのは親のモーダルだけ**。
   */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { importKifuFile } = useFileTree();

  /**
   * 貼りかけと、作るファイルの指定
   *
   * **このタブは判定を持たない。** 棋譜として読めたか・書き込む名前・捨てるものがあるかは
   * 下書きの側が答える（組むタブの `usePositionDraft` と同じ役）。
   * ここが決めるのは、その答えをどう言葉にして、どこに置くかだけ。
   */
  const {
    rawContent,
    setRawContent,
    fileName,
    setFileName,
    format,
    setFormat,
    read,
    fullFileName,
    isDirty,
  } = useKifuImportDraft();

  const [submitError, setSubmitError] = useState<FsError | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const rawRef = useRef<HTMLTextAreaElement>(null);
  const saveDir = useSaveDir("create_file", dirPath);
  const { targetDir, remember } = saveDir;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    const name = fullFileName;
    const text = rawContent.trim();

    if (!name || !text || !targetDir) return;
    if (!read?.readable) return;
    // 取り込みは書き込みとツリーの読み直しを通る。押しても画面が変わらない間に
    // もう一度押すと、1回目は成功して2回目が already_exists になる
    if (isSubmitting) return;

    setSubmitError(null);
    setIsSubmitting(true);
    onSubmittingChange?.(true);
    try {
      const result = await importKifuFile(targetDir, name, text);
      if (result.success) {
        void remember();
        onCreated(result.data);
        return;
      }

      // 衝突は別名を選ぶ対話が引き取る。ここで描くと対話の背後に二重に出る
      if (!isResolvedByConflictDialog(result.error.code)) {
        setSubmitError(result.error);
      }
    } finally {
      setIsSubmitting(false);
      onSubmittingChange?.(false);
    }
  };

  // **見えてから焦点を移す。** タブは隠れていても木に在るので、マウントの時点は
  // 「このタブが見えている時点」ではない。`display: none` の中で `focus()` を
  // 呼んでも何も起きず、そのあとタブで出てきても焦点を動かす経路が他に無い
  useEffect(() => {
    if (hidden || !focusOnShow) return;
    // 次のフレームまで待つ。親の `Modal` は開いた直後に焦点を引き戻すので、
    // 同じターンで移すと奪われる
    requestAnimationFrame(() => rawRef.current?.focus());
  }, [hidden, focusOnShow]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // 開発者向けの手掛かりはコンソールへ出す。開発中に追うためのもので、利用者から原因を
  // 受け取る経路ではない。**配布ビルドには残らない** —— 棋譜のパースは webview の中だけで走り、
  // `tauri-plugin-log` は Rust のログしか受けない
  useEffect(() => {
    if (read && !read.readable && read.cause) {
      console.error("[create-file] 貼られた棋譜を読めなかった", read.cause);
    }
  }, [read]);

  return (
    /*
      **貼る欄を高くしない。** このタブで要るのは「貼れたか」と「棋譜として読めたか」で、
      棋譜の中身をここで読む用途は無い（読むのは作ったあとの盤）。モーダルの高さを貼る欄に
      配ると、確認したい1行（読めたか）がモーダルの下端まで遠ざかる。

      欄は貼る欄の下に横一列。**見出しを置かない** —— モーダルの題が「棋譜を作成」を名乗り、
      タブが「インポート」を名乗っているので、3つ目を足すとこのタブが何なのかを
      3箇所で言うことになる。
    */
    <div className="kifu-import" hidden={hidden}>
      <Form
        onSubmit={handleSubmit}
        foot={
          <>
            {/* 組むタブと同じ語。**同じ `requestClose` を通る同じ操作**なので、
                タブごとに別の語を当てると、戻り先が違うように読める */}
            <Button onClick={onCancel} disabled={isSubmitting}>
              キャンセル
            </Button>
            <Button
              type="submit"
              tone="primary"
              isLoading={isSubmitting}
              disabled={!fullFileName || !read?.readable || !targetDir}
            >
              {isSubmitting ? "作成中…" : "作成"}
            </Button>
          </>
        }
      >
        <FormField>
          <Textarea
            label="棋譜テキスト"
            id="kifu-import-raw"
            ref={rawRef}
            placeholder=".kif / .ki2 / .csa / .jkf を貼り付け"
            value={rawContent}
            onChange={(e) => setRawContent(e.target.value)}
          />
        </FormField>

        {/*
          **貼る欄の下に出す。** 直すのは貼ったテキストなので、そこから目を離させない。
          **未入力では何も出さない** —— 貼る前に「貼ってください」と
          言う場所は、貼る欄そのものの placeholder が既に持っている
        */}
        {read?.readable && (
          <ImportedKifuSummary format={read.format} moves={read.moves} jkf={read.jkf} />
        )}
        {read && !read.readable && (
          /*
            tier は `danger` —— 同じテキストをもう一度貼っても直らず、
            直し方は棋譜ごとに違う。**ボタンは付けない**（押して直るものが無い）。
            このタブで何をすればよいかは、判定の側でなくここが足す
          */
          <InlineNotice
            tier="danger"
            title="棋譜として読めませんでした"
            body={`${read.message}${HOW_TO_FIX}`}
          />
        )}

        {/* 3つとも短いので横に並べる。`--horizontal` は入る数だけ列を作るので、
            モーダルが細ければ勝手に縦へ落ちる */}
        <FormField horizontal>
          <TextInput
            label="ファイル名"
            id="kifu-import-file-name"
            placeholder="45角戦法"
            value={fileName}
            onChange={(e) => setFileName(e.target.value)}
            required
          />
          <Select
            label="形式"
            id="kifu-import-format"
            options={KIFU_FORMAT_OPTIONS}
            value={format}
            onChange={setFormat}
          />
          <FolderField
            label="保存先"
            id="kifu-import-dir"
            value={saveDir.dir ?? ""}
            folders={saveDir.folders}
            recent={saveDir.recent}
            separator={saveDir.separator}
            onChange={saveDir.setDir}
            loading={saveDir.loading}
            disabled={isSubmitting}
            problem={saveDir.problem}
            onPick={saveDir.pick}
          />
        </FormField>

        {/* 押した場所の隣に出す。入力欄は残すので、名前を直してそのまま押し直せる */}
        {submitError && (
          <FormField>
            <FsErrorView error={submitError} />
          </FormField>
        )}
      </Form>
    </div>
  );
}

export default KifuImportForm;
