import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useCommandHandlers } from "@/entities/keybinding";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";
import { titleOf } from "@/features/study-positions-manager/lib/positionTitle";
import { usePositionDeletion } from "@/features/study-positions-manager/model/usePositionDeletion";
import { usePositionFilters } from "@/features/study-positions-manager/model/usePositionFilters";
import { usePositionSelection } from "@/features/study-positions-manager/model/usePositionSelection";
import { useRevealSelectedRow } from "@/features/study-positions-manager/model/useRevealSelectedRow";
import PositionDetail from "@/features/study-positions-manager/ui/PositionDetail";
import type { EditProgress } from "@/features/study-positions-manager/ui/PositionEdit";
import PositionList from "@/features/study-positions-manager/ui/PositionList";
import PositionListTools from "@/features/study-positions-manager/ui/PositionListTools";
import { StudyPositionsMessage } from "@/features/study-positions-manager/ui/StudyPositionsMessage";
import { isUnmodified } from "@/shared/lib/keyEvent";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import Modal from "@/shared/ui/Modal";
import { PageHead } from "@/shared/ui/page-head/PageHead";
import "@/features/study-positions-manager/ui/StudyPositionsManagerModal.scss";

const isTextField = (target: EventTarget) =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

export type KifuListSlot = {
  sfen: string;
  /** 全部の棋譜を表示するかどうか */
  isExpanded: boolean;
  onExpand: () => void;
};

type Props = {
  /** 偽の間は、状態を残したまま、何も表示しない */
  isOpen: boolean;
  /** 選択している局面がある棋譜の一覧を返す */
  renderKifuList: (slot: KifuListSlot) => ReactNode;
};

export default function StudyPositionsManager({ isOpen, renderKifuList }: Props) {
  const { closeModal, openModal } = useURLParams();
  const {
    state: { positions, isLoaded, error },
  } = useStudyPositions();

  const filters = usePositionFilters(positions);
  const { index, selected, select, move } = usePositionSelection(filters.visible);
  const deletion = usePositionDeletion(filters.visible, select);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editProgress, setEditProgress] = useState<EditProgress>("unchanged");
  const [isConfirmingLeave, setIsConfirmingLeave] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const rootRef = useRef<HTMLElement>(null);
  const listRef = useRevealSelectedRow(index);

  const editing = positions.find((p) => p.id === editingId) ?? null;
  const shown = editing ?? selected;
  const isEditing = editing !== null;

  const back = () => closeModal();
  const isSaving = isEditing && editProgress === "saving";
  const closeEdit = () => {
    select(editingId);
    setEditingId(null);
    rootRef.current?.focus();
  };
  const closeByEscape = () => {
    if (isSaving) return;
    if (isEditing) closeEdit();
    else back();
  };
  const leave = () => {
    if (isSaving) return;
    if (isEditing && editProgress === "changed") setIsConfirmingLeave(true);
    else back();
  };

  const clearFilters = () => {
    filters.clearAll();
    rootRef.current?.focus();
  };

  const canOperate = () => selected !== null && !isEditing;
  const withSelected = (run: (position: StudyPosition) => void) => ({
    run: () => {
      if (selected) run(selected);
    },
    canRun: canOperate,
  });

  useCommandHandlers(
    "studyPositions",
    {
      "studyPositions.next": { run: () => move(1), canRun: canOperate },
      "studyPositions.previous": { run: () => move(-1), canRun: canOperate },
      "studyPositions.searchPosition": withSelected((p) => setExpandedId(p.id)),
      "studyPositions.edit": withSelected((p) => setEditingId(p.id)),
    },
    rootRef,
  );

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.target as Node) || e.defaultPrevented) return;
    if (isEditing || isTextField(e.target) || !isUnmodified(e)) return;
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    move(e.key === "ArrowDown" ? 1 : -1);
  };

  if (!isOpen) return null;

  const isFailed = !isLoaded && error !== null;

  return (
    <Modal onClose={closeByEscape} label="課題局面" variant="page">
      <section
        className="sp-manager"
        ref={rootRef}
        onKeyDown={handleKeyDown}
        tabIndex={-1}
        data-initial-focus
        aria-label="課題局面"
      >
        <PageHead title="課題局面" onBack={leave} />

        <div className="sp-manager__body">
          <div className="sp-manager__left" inert={isEditing}>
            <PositionListTools filters={filters} showsCount={isLoaded} />
            <PositionList
              listRef={listRef}
              positions={filters.visible}
              selectedId={shown?.id ?? null}
              onSelect={select}
              isLoading={!isLoaded && !isFailed}
              isFilteredOut={positions.length > 0 && filters.visible.length === 0}
              onClearFilters={clearFilters}
            />
          </div>

          <div className="sp-manager__right">
            {isFailed && (
              <StudyPositionsMessage title="課題局面を読み込めませんでした" onBack={back}>
                <p>保存したファイルは変わっていません。</p>
                <p className="sp-manager__cause">{error}</p>
              </StudyPositionsMessage>
            )}
            {isLoaded && positions.length === 0 && (
              <StudyPositionsMessage title="課題局面がまだありません" onBack={back}>
                <p>作業画面で調べたい局面を表示して、「局面を保存」を押してください。</p>
              </StudyPositionsMessage>
            )}
            {shown && (
              <PositionDetail
                position={shown}
                isEditing={isEditing}
                kifuList={renderKifuList({
                  sfen: shown.sfen,
                  isExpanded: shown.id === expandedId,
                  onExpand: () => setExpandedId(shown.id),
                })}
                onCreateKifu={() =>
                  openModal("create-file", { sfen: shown.sfen, returnTo: "study-positions" })
                }
                onEdit={() => setEditingId(shown.id)}
                onEditProgress={setEditProgress}
                onEditClose={closeEdit}
                onDelete={() => deletion.ask(shown)}
              />
            )}
          </div>
        </div>

        {isConfirmingLeave && (
          <ConfirmDialog
            title="変更を保存していません"
            subtitle="課題局面の変更は、続けると失われます。"
            confirmLabel="保存しないで続ける"
            cancelLabel="編集に戻る"
            onConfirm={back}
            onCancel={() => setIsConfirmingLeave(false)}
          />
        )}
        {deletion.target && (
          <ConfirmDialog
            title={`「${titleOf(deletion.target)}」を削除しますか？`}
            subtitle="課題局面を削除します。元に戻せません。"
            error={deletion.error}
            isLoading={deletion.isDeleting}
            onConfirm={() => void deletion.run()}
            onCancel={deletion.cancel}
          />
        )}
      </section>
    </Modal>
  );
}
