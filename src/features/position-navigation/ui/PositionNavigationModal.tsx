import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { JKFPlayer } from "json-kifu-format";
import PositionPreviewPane from "@/entities/position/ui/PositionPreviewPane";
import BranchList from "./BranchList";
import "./PositionNavigationModal.scss";
import { buildNextOptions } from "@/entities/kifu/lib/buildNextOptions";
import { buildPreviewData } from "@/entities/position/lib/buildPreviewData";
import { descendTo } from "@/entities/kifu/model/cursor";
import { useGame } from "@/entities/game";
import { useCommandHandlers, useCommandKey } from "@/entities/keybinding";
import { pairHint } from "../lib/shortcutHints";
import { isUnmodified } from "@/shared/lib/keyEvent";
import { buildPlayer } from "@/entities/kifu/lib/buildPlayer";
import type { CursorPath } from "@/entities/kifu/model/cursor";
import { branchLabel, type BranchOption } from "@/entities/kifu/model/branch";
import type { NavigationState } from "@/features/position-navigation/model/types";

/**
 * プレビュー用に棋譜を辿る。辿れなければ null。
 *
 * 盤上で再生できない手を含む棋譜（正規化に失敗して未正規化のまま開いたもの）では
 * `goto` が throw する。呼び出し側はレンダ中なので、拾わないと
 * `ModalLayerContent` を包む `AppErrorBoundary`（`pages/AppModalLayer.tsx`）が受け、
 * モーダルの層が丸ごと `AppErrorBoundary` の既定の画面に置き換わる。
 * **ここで拾うのは、どの手が再現できないかを名指しした文言を出すため。**
 *
 * 棋譜を複製せず共有してよいのは、ここが読むだけで `player.kifu` を書かないため。
 */
function buildPreviewPlayer(player: JKFPlayer, cursor: CursorPath): JKFPlayer | null {
  try {
    return buildPlayer(player.kifu, cursor);
  } catch {
    return null;
  }
}

function PositionNavigationModal() {
  const { params, closeModal } = useURLParams();
  const isOpen = params.modal === "navigation";
  const rootRef = useRef<HTMLDivElement>(null);

  const { state: gameState, view: gameView, applyCursor } = useGame();

  const [nav, setNav] = useState<NavigationState>({
    previewCursor: { tesuu: 0, forkPointers: [] },
    selectedOptionIndex: 0,
  });

  const { previewData, options, unreachable } = useMemo(() => {
    if (!isOpen || !gameView.player) {
      return { previewData: null, options: [] as BranchOption[], unreachable: false };
    }

    const player = buildPreviewPlayer(gameView.player, nav.previewCursor);
    if (!player) {
      return {
        previewData: null,
        options: [] as BranchOption[],
        unreachable: true,
      };
    }

    return {
      previewData: buildPreviewData(player, player.getTesuuPointer(nav.previewCursor.tesuu)),
      options: buildNextOptions(player),
      unreachable: false,
    };
  }, [isOpen, gameView.player, nav.previewCursor]);

  const moveSelection = useCallback(
    (delta: number) => {
      setNav((prev) => ({
        ...prev,
        selectedOptionIndex: Math.max(
          0,
          Math.min(options.length - 1, prev.selectedOptionIndex + delta),
        ),
      }));
    },
    [options.length],
  );

  const handleNext = useCallback(() => {
    if (options.length === 0) return;

    setNav((prev) => {
      const nextTe = prev.previewCursor.tesuu + 1;
      const sel = options[prev.selectedOptionIndex];
      if (!sel) return prev;

      return {
        previewCursor: descendTo(prev.previewCursor, nextTe, sel.isMainLine ? null : sel.forkIndex),
        selectedOptionIndex: 0,
      };
    });
  }, [options]);

  const handlePrevious = useCallback(() => {
    setNav((prev) => {
      if (prev.previewCursor.tesuu <= 0) return prev;
      return {
        previewCursor: {
          ...prev.previewCursor,
          tesuu: prev.previewCursor.tesuu - 1,
        },
        selectedOptionIndex: 0,
      };
    });
  }, []);

  const handleConfirm = useCallback(() => {
    // 辿れない棋譜では `applyCursor` が catch してエラーを残すだけになる。閉じずにここで止める。
    // 判定は上の memo が出した `unreachable` を使う。ここで辿り直すと、
    // 「辿り着けるか」の答えが2箇所にでき、画面には「再現できません」と出ているのに
    // Enter だけ通る、という食い違いが起きうる。
    if (!gameView.player || unreachable) return;

    applyCursor(nav.previewCursor);
    closeModal();
  }, [applyCursor, closeModal, gameView.player, nav.previewCursor, unreachable]);

  // 開いたときと盤が動いたときに、盤の位置から nav を作り直す。**閉じている間は何もしない。**
  // この部品は `AppModalLayer` が常にマウントしているので、
  // 閉じていても走らせると盤を1手進めるたびに `setNav` が呼ばれる
  // （`nav` は閉じている間は誰も読まない）
  useEffect(() => {
    if (!isOpen) return;

    const cur = gameView.player ? gameState.cursor : null;
    setNav({
      previewCursor: {
        tesuu: cur?.tesuu ?? 0,
        forkPointers: cur?.forkPointers ?? [],
      },
      selectedOptionIndex: 0,
    });
  }, [isOpen, gameView.player, gameState.cursor]);

  useCommandHandlers(
    "positionNavigation",
    {
      "positionNavigation.forward": { run: handleNext },
      "positionNavigation.back": { run: handlePrevious },
      "positionNavigation.nextCandidate": { run: () => moveSelection(1) },
      "positionNavigation.previousCandidate": { run: () => moveSelection(-1) },
    },
    rootRef,
  );
  const moveHint = pairHint(
    { key: useCommandKey("positionNavigation.back"), label: "手順移動" },
    { key: useCommandKey("positionNavigation.forward"), label: "分岐移動" },
  );
  const candidateHint = pairHint(
    { key: useCommandKey("positionNavigation.nextCandidate"), label: "分岐選択" },
    { key: useCommandKey("positionNavigation.previousCandidate"), label: "分岐選択" },
  );

  useEffect(() => {
    if (!isOpen) return;

    // 固定のキー。**扱ったキーだけ止める。** 無条件に止めると Tab の既定動作まで消え、
    // `Modal` の閉じ込めが「端での折り返し」しか効かないダイアログになる。
    // Escape は `Modal` が扱うので、ここでは拾わない（ハンドラを2つ持たない）
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isUnmodified(e)) return;
      const fixedKeys: Partial<Record<string, () => void>> = {
        ArrowRight: handleNext,
        ArrowLeft: handlePrevious,
        ArrowDown: () => moveSelection(1),
        ArrowUp: () => moveSelection(-1),
        Enter: handleConfirm,
      };
      const run = fixedKeys[e.key];
      if (!run) return;
      e.preventDefault();
      run();
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, handleNext, handlePrevious, moveSelection, handleConfirm]);

  if (!isOpen) return null;

  // 番号の出どころは候補そのもの。表示順の添字から作ると、並びが変わったときに食い違う
  const selectedBranch = options[nav.selectedOptionIndex];

  return (
    <Modal
      onClose={closeModal}
      label="局面ナビゲーション"
      variant="workspace"
      size="xl"
      scroll="none"
    >
      <div className="position-navigation-modal" ref={rootRef}>
        {/* **手番はここに出さない。** 盤のプレビュー（`PositionPreviewPane`）が出しており、
            2箇所に置くと綴りが割れる */}
        <ModalHead title="局面ナビゲーション" description="nvim風操作で高速ナビゲーション">
          <span>{previewData?.tesuu ?? 0}手目</span>
          <span>選択:{selectedBranch ? branchLabel(selectedBranch.forkIndex) : "—"}</span>
        </ModalHead>

        <main className="position-navigation-modal__content">
          <div className="position-navigation-modal__grid">
            <div className="position-navigation-modal__preview">
              <PositionPreviewPane previewData={previewData} />
            </div>

            {unreachable ? (
              <div className="branch-list">
                <p className="branch-list__empty">
                  この棋譜は{nav.previewCursor.tesuu}
                  手目を盤上で再現できません。ここから先へは進めません。
                </p>
              </div>
            ) : (
              <BranchList
                branches={options}
                selectedIndex={nav.selectedOptionIndex}
                onSelectIndex={(idx) => setNav((s) => ({ ...s, selectedOptionIndex: idx }))}
              />
            )}
          </div>
        </main>

        <ModalFoot
          start={
            <div className="position-navigation-modal__shortcuts">
              {moveHint && <span>{moveHint}</span>}
              {candidateHint && <span>{candidateHint}</span>}
              <span>[Enter] 確定</span>
              <span>[Esc] キャンセル</span>
            </div>
          }
        />
      </div>
    </Modal>
  );
}

export default PositionNavigationModal;
