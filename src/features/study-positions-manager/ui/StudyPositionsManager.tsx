import { useRef, useState, type KeyboardEvent } from "react";

import { useCommandHandlers } from "@/entities/keybinding";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";
import { isUnmodified } from "@/shared/lib/keyEvent";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import Modal from "@/shared/ui/Modal";
import ModalHead from "@/shared/ui/ModalHead";

import { usePositionFilters } from "@/features/study-positions-manager/model/usePositionFilters";
import { usePositionSelection } from "@/features/study-positions-manager/model/usePositionSelection";
import { useRevealSelectedRow } from "@/features/study-positions-manager/model/useRevealSelectedRow";
import type { PositionTask } from "@/features/study-positions-manager/ui/PositionActions";
import PositionDetail from "@/features/study-positions-manager/ui/PositionDetail";
import PositionList from "@/features/study-positions-manager/ui/PositionList";
import PositionListTools from "@/features/study-positions-manager/ui/PositionListTools";
import StateTabNav from "@/features/study-positions-manager/ui/StateTabNav";

import "@/features/study-positions-manager/ui/StudyPositionsManagerModal.scss";

const isTextField = (target: EventTarget) =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

type Props = {
  /** 偽の間は、状態を残したまま、何も表示しない */
  isOpen: boolean;
};

export default function StudyPositionsManager({ isOpen }: Props) {
  const { closeModal, openModal } = useURLParams();
  const {
    state: { positions },
    deletePosition,
  } = useStudyPositions();

  const filters = usePositionFilters(positions);
  const { index, selected, select, move } = usePositionSelection(filters.visible);
  const [isTagPanelOpen, setIsTagPanelOpen] = useState(false);
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);

  const rootRef = useRef<HTMLElement>(null);
  const listRef = useRevealSelectedRow(index);

  const openTask = (task: PositionTask, sfen: string) =>
    openModal(task, { sfen, returnTo: "study-positions" });

  const taskOnSelected = (task: PositionTask) => ({
    run: () => {
      if (selected) openTask(task, selected.sfen);
    },
    canRun: () => selected !== null,
  });

  useCommandHandlers(
    "studyPositions",
    {
      "studyPositions.next": { run: () => move(1) },
      "studyPositions.previous": { run: () => move(-1) },
      "studyPositions.searchPosition": taskOnSelected("position-search"),
      "studyPositions.edit": taskOnSelected("study-position-save"),
    },
    rootRef,
  );

  const handleKeyDown = (e: KeyboardEvent) => {
    if (isTextField(e.target) || !isUnmodified(e)) return;
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    move(e.key === "ArrowDown" ? 1 : -1);
  };

  if (!isOpen) return null;

  return (
    <Modal
      onClose={closeModal}
      label="課題局面"
      variant="workspace"
      size="xl"
      scroll="none"
      closeOnEsc
      closeOnOverlay
      showCloseButton
    >
      <section
        className="sp-manager"
        ref={rootRef}
        onKeyDown={handleKeyDown}
        tabIndex={-1}
        data-initial-focus
        aria-label="課題局面"
      >
        <ModalHead title="課題局面" closable />

        <div className="sp-manager__body">
          <div className="sp-manager__left">
            <StateTabNav
              value={filters.state}
              onChange={filters.setState}
              counts={filters.stateCounts}
              totalCount={positions.length}
            />
            <PositionListTools
              filters={filters}
              isTagPanelOpen={isTagPanelOpen}
              onTagPanelOpenChange={setIsTagPanelOpen}
              isSortMenuOpen={isSortMenuOpen}
              onSortMenuOpenChange={setIsSortMenuOpen}
            />
            <PositionList
              listRef={listRef}
              positions={filters.visible}
              selectedId={selected?.id ?? null}
              onSelect={select}
              isNothingSaved={positions.length === 0}
              onClearFilters={filters.clearAll}
            />
          </div>

          <div className="sp-manager__right">
            <PositionDetail position={selected} onOpenTask={openTask} onDelete={deletePosition} />
          </div>
        </div>
      </section>
    </Modal>
  );
}
