import { memo, useCallback, useState } from "react";
import { useLocation } from "react-router";
import { useFileTree } from "@/entities/file-tree";
import { isRaisedFromModal } from "@/features/file-conflict/lib/isRaisedFromModal";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { Ok } from "@/shared/lib/result";
import {
  AppErrorBoundary,
  BOUNDARY_LABELS,
  type ErrorBoundaryView,
} from "@/shared/ui/AppErrorBoundary";
import { ErrorFallbackAction, RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { FloatingErrorFallback } from "@/shared/ui/error-fallback/FloatingErrorFallback";
import CreateFileModal from "@/features/create-file/ui/CreateFileModal";
import { useOpenCreatedKifu } from "@/features/create-file/model/useOpenCreatedKifu";
import SfenKifuCreateModal from "@/features/create-file/ui/SfenKifuCreateModal";
import FileConflictDialog from "@/features/file-conflict/ui/FileConflictDialog";
import { FileSearchModal } from "@/features/file-search";
import KifuHeaderModal from "@/features/edit-kifu-header/ui/KifuHeaderModal";
import { KifuReadErrorDialog } from "@/features/kifu-read-error";
import PositionSearchModal from "@/features/position-search/ui/PositionSearchModal";
import SettingsModal from "@/features/settings/ui/SettingsModal";
import StudyPositionSaveModal from "@/features/study-position-save/ui/StudyPositionSaveModal";
import StudyPositionsManagerModal from "@/features/study-positions-manager/ui/StudyPositionsManagerModal";
import { GameStartModal } from "@/widgets/game-start";
import GameOverModal from "@/widgets/play-view/ui/GameOverModal";

/**
 * この層を包む境界に渡す鍵。
 *
 * 入力を param ごとに数え上げない。URL で開くモーダルは `modal` だけでなく
 * `tab` / `dir` / `sfen` / `returnTo` も読むので、名前で並べる形は足し忘れる規則になる。
 * `location.key` は遷移のたびに1つ変わるので、いま読んでいる param も、あとで増える param も、
 * 同じ URL へ開き直した操作もまとめて拾える。
 *
 * URL を持たない2枚（`FileConflictDialog` / `KifuReadErrorDialog`）の入力だけは別に並べる。
 * この2枚が落ちると、原因を消す関数（`clearKifuError` / `closeConflict`）もunmount された側に居るので、
 * 鍵が動かなければそのセッションではどのモーダルも二度と出ない。
 *
 * **URL を持たない入力をここに足すときは、鍵にも足すこと。**
 */
function useModalLayerResetKeys(): readonly unknown[] {
  const { conflict, kifuError } = useFileTree();
  const { key } = useLocation();
  return [key, conflict, kifuError];
}

/**
 * モーダルの層が unmount されている間に出す箱。**浮かせて出す。**
 *
 * 流れの中の箱で置き換えると `.app-layout` の grid の1行目を取り、本体が
 * 暗黙の3行目へ押し出されて `overflow: hidden` に切られる（`ModalLayerContent` の doc）。
 *
 * 立っている知らせを捨てる出口を持つのはここ。消す関数（`clearKifuError` /
 * `closeConflict`）はunmount された側にしか無いので、境界の外に居るこの部品が呼ぶ。
 * 出口を押した結果を出す `dropped` も、押されるまで存在しない state なのでここが持つ。
 */
function ModalLayerErrorFallback(view: ErrorBoundaryView) {
  const { conflict, kifuError, closeConflict, clearKifuError } = useFileTree();
  const [dropped, setDropped] = useState<string | null>(null);

  /**
   * まだ画面に出したい知らせが立っているか。
   *
   * 立っている知らせそのものが落ちる原因のことがある。そのときは鍵が動いても直らない。
   * 解けた瞬間に同じ値をもう一度描いて落ちるので、**別のモーダルを開く操作が、
   * そのまま行き止まりを踏む操作になる。**
   */
  const hasStandingNotice = conflict !== null || kifuError !== null;

  /**
   * 出口のボタンの語。出口が捨てるものは、知らせによって重さが違う。
   *
   * `kifuError` は知らせるだけなので、捨てても失うのは説明だけ。
   * `conflict` は待っているファイル操作そのもの（作成・取り込み・リネーム・移動の要求）で、
   * 捨てるとその操作は実行されずに消える。だから綴りで「待っている操作」を名指しする
   */
  const dropLabel = conflict !== null ? "待っている操作を取り消す" : "知らせを閉じる";

  const handleDrop = () => {
    setDropped(
      conflict === null
        ? "知らせを閉じました。"
        : "待っていた操作を取り消しました。もう一度やり直してください。",
    );
    closeConflict();
    clearKifuError();
  };

  return (
    <FloatingErrorFallback
      {...view}
      hint={
        hasStandingNotice
          ? `出しかけの知らせが原因のことがあります。「${dropLabel}」を押してから「${RETRY_LABEL}」を押してください。`
          : `別の操作からやり直してから「${RETRY_LABEL}」を押してください。`
      }
      extraActions={
        hasStandingNotice && (
          <ErrorFallbackAction secondary onClick={handleDrop}>
            {dropLabel}
          </ErrorFallbackAction>
        )
      }
      afterAction={dropped && <p className="error-fallback__hint">{dropped}</p>}
    />
  );
}

/**
 * URL で開くモーダル。props を持たないので、ツリーの状態が変わって層が描き直っても描き直らない。
 * 描き直るのは、それぞれが読む URL や盤の値が変わったときだけ
 */
const UrlModals = memo(function UrlModals() {
  return (
    <>
      <CreateFileModal />
      <SfenKifuCreateModal />
      <SettingsModal />
      <PositionSearchModal />
      <StudyPositionSaveModal />
      <StudyPositionsManagerModal />
      <FileSearchModal />
      <KifuHeaderModal />
      <GameStartModal />
      <GameOverModal />
    </>
  );
});

/**
 * 層の中身。**平常時 in-flow の要素を返す部品を、ここに足さないこと。**
 *
 * どれも閉じている間は `null` を返し、開いたときだけ `Modal` が `createPortal` する。
 * だからこの層は `.app-layout`（`grid-template-rows` が1行）の中に置けている。
 * 1つでも素の要素を返すと1行目を取り、本体が暗黙の3行目へ押し出されて
 * `overflow: hidden` に切られる —— 本体を残すための境界が、本体を隠すことになる。
 */
function ModalLayerContent() {
  const { conflict, kifuError, closeConflict, resolveConflictByRename, clearKifuError } =
    useFileTree();
  const { params, closeModal } = useURLParams();
  const openCreatedKifu = useOpenCreatedKifu();

  const fromModal = conflict ? isRaisedFromModal(conflict.request) : false; // 依存を真偽に落とす

  /**
   * 衝突を別名で解決したら、発端のモーダルも閉じる。
   *
   * 閉じないと、ファイルは作られたのに入力がそのまま残ったフォームが下から
   * 出てくる。成功も失敗も出ていないので作られたことに気づけず、もう一度押すと
   * 同じ棋譜の2本目ができる。
   *
   * 発端が「棋譜を作成」なら、別名で作った棋譜を盤に開く（別名でなく作れたときと同じ）。
   * 課題局面から作ったとき（`sfen-kifu-create`）は開かない。種類（`create_file`）は同じなので、
   * 発端は開いているモーダルで見分ける
   */
  const submitRename = useCallback(
    async (nextName: string) => {
      const res = await resolveConflictByRename(nextName);
      if (!res.success) return res;
      if (fromModal) {
        if (params.modal === "create-file" && res.data !== null) openCreatedKifu(res.data);
        closeModal();
      }
      return Ok(undefined);
    },
    [fromModal, params.modal, resolveConflictByRename, openCreatedKifu, closeModal],
  );

  return (
    <>
      <UrlModals />
      <FileConflictDialog
        conflict={conflict}
        onCancel={closeConflict}
        onSubmitRename={submitRename}
      />
      <KifuReadErrorDialog error={kifuError} onDismiss={clearKifuError} />
    </>
  );
}

/**
 * モーダルの層。境界をここに持つ。
 *
 * 包む側（`AppLayout`）に置くと、鍵を読むために作業画面ぜんぶを描くコンポーネントが
 * `FileTreeContext` を購読することになり、ツリーの行を1つ選ぶだけで盤も解析も描き直す。
 */
export default function AppModalLayer() {
  const resetKeys = useModalLayerResetKeys();

  return (
    <AppErrorBoundary
      label={BOUNDARY_LABELS.modal}
      resetKeys={resetKeys}
      fallback={(view) => <ModalLayerErrorFallback {...view} />}
    >
      <ModalLayerContent />
    </AppErrorBoundary>
  );
}
