import { Color } from "@/shared/lib/shogi/values";
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { DEFAULT_HANDICAP, type HandicapPreset } from "@/entities/kifu/model/handicap";
import { inspectPosition } from "@/entities/position/lib/inspectPosition";
import {
  pieceAt,
  stateFromPreset,
  stateFromSfen,
  type Square,
} from "@/entities/position/lib/positionDraft";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import { usePositionDraft } from "@/features/position-editor/model/usePositionDraft";
import EditorBoard from "@/features/position-editor/ui/EditorBoard";
import EditorGhost from "@/features/position-editor/ui/EditorGhost";
import EditorCreateForm from "@/features/position-editor/ui/EditorCreateForm";
import EditorNotice from "@/features/position-editor/ui/EditorNotice";
import EditorSeed from "@/features/position-editor/ui/EditorSeed";
import EditorStand from "@/features/position-editor/ui/EditorStand";
import EditorStudyPicker from "@/features/position-editor/ui/EditorStudyPicker";
import EditorTurn from "@/features/position-editor/ui/EditorTurn";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import "@/features/position-editor/ui/PositionEditor.scss";

/** 組むタブのどちらのパネルが出ているか。インポートのタブは親のモーダル（`create-file`）が持つ */
export type EditorFace = "board" | "study";

type PositionEditorProps = {
  /** いま出ているパネル。**親のモーダルが1つの変数で持つ**ので、ここでは受け取るだけ */
  face: EditorFace;
  onFaceChange: (face: EditorFace) => void;
  /**
   * 親のモーダルが別のタブを出しているあいだ
   *
   * **外さずに隠す。** 外すと組みかけが確認を1つも通さずに消える
   * （状態遷移表の I×X9「組んだものは残る」）。掴んだままにもしない ——
   * 隠れているあいだに掴みが残ると、戻ってきた盤が B1/B2 で始まる。
   */
  hidden?: boolean;
  /**
   * 作成中かどうかを親のモーダルへ知らせる
   *
   * 親のモーダルはこのあいだタブを沈める（状態遷移表の W は X9 を受け付けない）。
   * 沈めないと、送信の途中でタブが外れて**失敗が出る場所ごと消える**。
   */
  onSubmittingChange?: (submitting: boolean) => void;
  /** ツリーから開いたときの保存先。ようこそ画面から開くと来ない */
  initialDir?: string;
  /** 作成が通ったとき。作られた絶対パスを渡す。棋譜を開くのとモーダルを閉じるのは親のモーダルの仕事 */
  onCreated?: (absPath: string) => void;
  /**
   * 組みかけかどうかを親のモーダルへ知らせる
   *
   * 閉じるときの確認は親のモーダルが出す。閉じる経路は4つ（Esc・覆いの押下・両方のタブの
   * 「キャンセル」）あり、そのうち2つはタブの外にある。加えて捨てるものは組みかけだけでなく
   * **隣のタブの貼りかけもある**ので、数えられるのは両方を見ている親のモーダルだけ。
   */
  onDirtyChange?: (dirty: boolean) => void;
  /** 「キャンセル」。**親のモーダルの `requestClose` を通す**（直に閉じない） */
  onClose?: () => void;
  /** 種にできる課題局面。provider はこのタブから読まない */
  studyPositions?: StudyPosition[];
};

/**
 * 初期局面を組むタブ
 *
 * 置き場は盤と駒台2つの3つだけ。駒箱を持たないので、駒の顔ぶれは種が決める
 * （`docs/spec/features/position-edit.md` の「置き場は3つだけ」）。
 * 3つに閉じると、玉3枚・駒余り・歩19枚が構造的に作れない。
 *
 * 駒台は盤の左右に置き、後手を盤の上端、先手を下端に揃える（対局中の盤と同じ位置）。
 * 中央に揃えると、どちらの駒台かが位置から読めなくなる。
 *
 * 開いた瞬間は平手。**空盤から始めない** —— 駒箱が無いので、空盤に置くと
 * そこから駒を1枚も足せない。
 */
function PositionEditor({
  face,
  onFaceChange,
  hidden = false,
  studyPositions = [],
  initialDir,
  onCreated = () => undefined,
  onDirtyChange,
  onClose = () => undefined,
  onSubmittingChange,
}: PositionEditorProps) {
  const {
    state,
    held,
    pressSquare,
    pressStand,
    flipSquare,
    toggleTurn,
    release,
    loadSeed,
    isDirty,
  } = usePositionDraft(() => stateFromPreset(DEFAULT_HANDICAP));

  // 作成中か。フォームが送信の始めと終わりに切り替え、フォームのボタンと Esc の優先順と
  // 盤のパネルの沈め方が読む。読み手の共通の親がこのタブなので、旗はフォームでなくここに置く
  const [isSubmitting, setIsSubmitting] = useState(false);

  /**
   * 組みかけを捨てて種を載せ替える確認
   *
   * このタブが出すのは種の載せ替えの確認だけ。閉じるときの確認は親のモーダルが出す
   * （`onDirtyChange` の doc）。
   * **組みかけのときだけ出す** —— 聞きすぎると、聞かれること自体が意味を失う。
   */
  const [pending, setPending] = useState<{ subtitle: string; run: () => void } | null>(null);

  // ホバーは局面ではなく見ている場所。`usePositionDraft` に混ぜると、
  // ポインタを動かすたびに組みかけの判定が走る
  const [hovered, setHovered] = useState<Square | null>(null);

  // 最後に載せた手合割。課題局面を載せたら `null`。組みかけになっても残す
  // （`EditorSeed` の `handicap` の doc）ので、局面そのものからは引けない
  const [handicap, setHandicap] = useState<HandicapPreset | null>(DEFAULT_HANDICAP);

  // 局面が変わったときだけ数え直す。`inspectPosition` は局面を SFEN にして oxshogi に渡すので、
  // ポインタを動かすたびに走らせない
  const inspection = useMemo(() => inspectPosition(state), [state]);

  const heldPiece =
    held === null
      ? null
      : held.from === "hand"
        ? { kind: held.kind, color: held.color }
        : pieceAt(state, held.sq);

  const onStudyFace = face === "study";

  /**
   * 出口に書く手合割。並べ替えたら `null`
   *
   * 画面に出す名前（`handicap`）とは意味が違うので分ける。
   * 種を選ぶ行が出すのは「何をもとに組んだか」で、載せた手合割の名前は直した後も残す。
   * こちらが答えるのは「`initial` に `{preset}` と書いてよいか」で、
   * 1升でも動かしたら**盤面そのものを書かないと直した配置が黙って落ちる**。
   *
   * 画面には出さない。出口が変わったことを名前に添えると、
   * 種を選ぶ行が「いま何が載っているか」と「何が書かれるか」の2つを名乗ることになる。
   */
  const handicapForOutput = isDirty ? null : handicap;

  const reportSubmitting = useCallback(
    (submitting: boolean) => {
      setIsSubmitting(submitting);
      onSubmittingChange?.(submitting);
    },
    [onSubmittingChange],
  );

  /** 組みかけなら確認してから実行する */
  const confirmIfDirty = useCallback(
    (subtitle: string, run: () => void) => {
      if (!isDirty) {
        run();
        return;
      }
      setPending({ subtitle, run });
    },
    [isDirty],
  );

  const pickHandicap = useCallback(
    (preset: HandicapPreset) => {
      confirmIfDirty("別の手合割を載せると、いま組んでいる局面は削除されます。", () => {
        loadSeed(stateFromPreset(preset));
        setHandicap(preset);
      });
    },
    [confirmIfDirty, loadSeed],
  );

  /**
   * 掴んでいる駒を離して、課題局面のパネルへ移る。
   *
   * 掴んだまま移れると `face === "study"` かつ `held !== null` という、
   * 状態の表に無い組み合わせができる。そこで Esc を押すと優先順2（離す）が
   * 優先順3（盤へ戻る）より先に効くのに、**掴んでいること自体が画面に出ていない**
   * （ゴーストは盤のパネルでしか描かない）ので、押しても何も起きないように見える。
   */
  const openStudyPositions = useCallback(() => {
    release();
    onFaceChange("study");
  }, [release, onFaceChange]);

  const pickStudyPosition = useCallback(
    (position: StudyPosition) => {
      const seed = stateFromSfen(position.sfen);
      // 読めない SFEN は種にしない。黙って盤へ戻すと、種が変わっていないのに
      // 別の局面が載ったように見える。一覧に留めれば、その行が選べないことが画面から読める
      if (!seed) return;

      confirmIfDirty("この課題局面を載せると、いま組んでいる局面は削除されます。", () => {
        loadSeed(seed);
        setHandicap(null);
        onFaceChange("board");
      });
    },
    [confirmIfDirty, loadSeed, onFaceChange],
  );

  /**
   * Esc を、優先順の高いものから1つだけ処理する。
   *
   * 優先順が1つずれると、組んだものが黙って消えるか、逆に何も組んでいないのに毎回確認が出て、
   * 確認そのものが読まれなくなる。優先順の表は `docs/state-transitions/position-editor.md`。
   *
   * このハンドラが持つのは優先順0〜3だけ。親のモーダルを閉じる優先順4・5は
   * 親の `Modal` の `onClose` が受け持つ。ここで処理した Esc は `preventDefault()` で降ろす。
   * **`stopPropagation()` は使わない**（`document` まで届かないと
   * `defaultPrevented` の判定に到達せず、処理するものが無いときも無反応になる）。
   *
   * ハンドラを DOM の要素側に置くのは、タブのコンテナが焦点を持っているあいだだけ処理したいため。
   * `document` に足すと、組むタブが出ていないモーダル（インポートのタブ）でも Escape を拾ってしまう。
   *
   * そのためにタブのコンテナは焦点を持てる（下の `tabIndex={-1}`）。升も駒台も焦点を持てないので、
   * 押したときブラウザは最も近い焦点を持てる祖先へ焦点を移す。タブのコンテナが焦点を持てないと、
   * その祖先は `Modal` のカード、つまりこのタブの外になり、合成イベントの経路に載らない。
   * 組みかけにできる操作（盤を押す・手番を変える）はどれもこのタブの中にあるので、
   * コンテナが焦点を持てさえすれば、処理すべきときには必ず経路に載る。
   */
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      // 変換中の Escape は「変換を取り消す」であって、Esc として処理する合図ではない
      if (event.key !== "Escape" || isImeComposing(event.nativeEvent) || !isUnmodified(event))
        return;

      // 優先順0: 作成中。止められないので無視する
      if (isSubmitting) {
        event.preventDefault();
        return;
      }
      // 優先順1: 確認が出ている。降ろさずに通す。
      //
      // React の合成イベントは DOM ではなく React の木を伝うので、確認（`#modal-root` へ
      // portal している）の中で押した Escape もここへ届く。ここで降ろすと、
      // 確認自身のモーダルが `document` で受け取るときには既に `defaultPrevented` で、
      // **Esc では確認が閉じられなくなる**（残る出口はオーバーレイの押下だけ）。
      // 重なったモーダルのうち最上位だけが閉じる仕組みは `Modal` の `isTop()` が持っている
      if (pending !== null) return;
      // 優先順2: 掴んでいる駒を離す
      if (held !== null) {
        event.preventDefault();
        release();
        return;
      }
      // 優先順3: 課題局面のパネルから盤のパネルへ戻る
      if (face === "study") {
        event.preventDefault();
        onFaceChange("board");
        return;
      }
      // 優先順4・5 はここでは見ない。**親の `Modal` の `onClose` が受け持つ** ——
      // 閉じる経路は Esc だけでなく覆いの押下と「キャンセル」もあり、そのうち2つは
      // このハンドラを通らない。優先順を3箇所に写すと、写し忘れた経路から組みかけが消える
    },
    [isSubmitting, pending, held, face, release, onFaceChange],
  );

  const handleConfirm = () => {
    if (pending === null) return;
    setPending(null);
    pending.run();
  };

  // 隠れているあいだは掴みを持ち越さない（状態遷移表の B1/B2 × X9「掴みを離す」）
  useEffect(() => {
    if (hidden) release();
  }, [hidden, release]);

  // 閉じるときの確認（状態遷移表の優先順4）は親のモーダルが出すので、組みかけかどうかだけを渡す。
  // ここで自分の分だけを見て確認を出すと、2つ捨てるときに1つしか名指せない
  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  return (
    <div className="pos-editor" tabIndex={-1} hidden={hidden} onKeyDown={handleKeyDown}>
      {/*
        課題局面のパネルは盤と入れ替えるが、**フォームは外さずに隠す。**
        外すと、ファイル名も先手名もタグも、一覧を覗いて戻っただけで消える
      */}
      {onStudyFace && (
        <EditorStudyPicker
          positions={studyPositions}
          onPick={pickStudyPosition}
          onBack={() => onFaceChange("board")}
        />
      )}
      {/*
        作成中は組む側を止める。**止まっていることを見せて止める** ——
        受け付けないだけだと「押しても何も起きない」（不変条件2）になる。
        `inert` は焦点も拾わないので、Tab で沈んだ盤に入り込むこともない
      */}
      <div
        className={`pos-editor__main${isSubmitting ? " is-busy" : ""}`}
        inert={isSubmitting}
        hidden={onStudyFace}
      >
        <EditorSeed
          handicap={handicap}
          onPickHandicap={pickHandicap}
          onOpenStudyPositions={openStudyPositions}
        />

        <div className="pos-editor__position">
          <div className="pos-editor__table">
            <EditorStand
              state={state}
              color={Color.White}
              held={held}
              hovered={hovered}
              onPressStand={pressStand}
            />
            <EditorTurn color={state.color} onToggle={toggleTurn} />
            <EditorBoard
              state={state}
              held={held}
              hovered={hovered}
              illegalSquares={inspection.illegalSquares}
              onPressSquare={pressSquare}
              onFlipSquare={flipSquare}
              onHoverSquare={setHovered}
            />
            <EditorStand
              state={state}
              color={Color.Black}
              held={held}
              hovered={hovered}
              onPressStand={pressStand}
            />
          </div>
        </div>

        {/* **盤のパネルの中に置く。** 外に置くと、掴んだままパネルを移ったときに
            課題局面の一覧の上へ駒が1つ浮いたまま残る */}
        {heldPiece && <EditorGhost kind={heldPiece.kind} color={heldPiece.color} />}
      </div>

      <div className="pos-editor__side" hidden={onStudyFace}>
        <EditorNotice issues={inspection.issues} />
        <EditorCreateForm
          state={state}
          handicap={handicapForOutput}
          initialDir={initialDir}
          onCreated={onCreated}
          onCancel={onClose}
          isSubmitting={isSubmitting}
          onSubmittingChange={reportSubmitting}
        />
      </div>

      {pending && (
        <ConfirmDialog
          title="組んだ局面は保存されません。"
          subtitle={pending.subtitle}
          confirmLabel="捨てる"
          // フォームの「キャンセル」（モーダルごと閉じる）と同じ語にしない。**戻り先が違う** ——
          // こちらは組みかけの盤へ帰るだけ。同じ語だと、どちらを押しても
          // 同じところへ戻ると読める
          cancelLabel="組み続ける"
          onConfirm={handleConfirm}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}

export default PositionEditor;
