import { useCallback, useMemo, useRef, useState } from "react";

import { useCommandKey, withKey } from "@/entities/keybinding";
import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { useGame, type GameContextType } from "@/entities/game";
import { useCommandHandlers } from "@/entities/keybinding";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import PositionPreviewPane from "@/entities/position/ui/PositionPreviewPane";
import type { StudyPosition, StudyPositionState } from "@/entities/study-positions/model/types";

import TextInput from "@/shared/ui/Form/TextInput";
import { TagsInput } from "@/shared/ui/Form/TagsInput";
import Textarea from "@/shared/ui/Form/Textarea";
import Button from "@/shared/ui/Button/Button";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import { getBaseName } from "@/shared/lib/path";
import { MAX_TAGS, tagsWithDraft } from "@/shared/lib/tags";

import StudyPositionStateSegment from "@/features/study-position-save/ui/StudyPositionStateSegment";

import "@/features/study-position-save/ui/StudyPositionSaveModal.scss";

type BoardPosition = {
  sfen: string;
  placeInKifu: { tesuu: number; fileName: string | null } | null;
};

function boardPositionOf(
  { currentSfen, currentTesuu, trial }: GameContextType["view"],
  loadedAbsPath: string | null,
): BoardPosition | null {
  if (currentSfen === null) return null;
  const fileName = loadedAbsPath ? getBaseName(loadedAbsPath) : null;
  return { sfen: currentSfen, placeInKifu: trial ? null : { tesuu: currentTesuu, fileName } };
}

export default function StudyPositionSaveModal() {
  const { params, closeModal } = useURLParams();
  const isOpen = params.modal === "study-position-save";
  const rootRef = useRef<HTMLDivElement>(null);
  const saveKey = useCommandKey("studyPositionSave.save");

  const { state: gameState, view: gameView } = useGame();

  const { findBySfen, addPosition, updatePosition, deletePosition } = useStudyPositions();

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [label, setLabel] = useState("");
  const [studyState, setStudyState] = useState<StudyPositionState>("inbox");
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [description, setDescription] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [existing, setExisting] = useState<StudyPosition | null>(null);
  const [filledOpen, setFilledOpen] = useState(false);
  const [openedPosition, setOpenedPosition] = useState<BoardPosition | null>(null);

  const boardPosition = isOpen
    ? (openedPosition ?? boardPositionOf(gameView, gameState.loadedAbsPath))
    : null;
  if (boardPosition !== openedPosition) setOpenedPosition(boardPosition);

  const sfen = params.sfen ?? boardPosition?.sfen ?? null;
  const listed = isOpen ? findBySfen(sfen) : null;
  const isEdit = !!existing;
  const isPristine =
    label === "" &&
    studyState === "inbox" &&
    tags.length === 0 &&
    tagDraft === "" &&
    description === "";

  const fillForm = (record: StudyPosition | null) => {
    setExisting(record);
    setIsSaving(false);
    setConfirmDelete(false);
    setErrorMsg(null);
    setLabel(record?.label ?? "");
    setStudyState(record?.state ?? "inbox");
    setTags(record?.tags ?? []);
    setTagDraft("");
    setDescription(record?.description ?? "");
  };

  if (isOpen !== filledOpen) {
    setFilledOpen(isOpen);
    if (isOpen) fillForm(listed);
  } else if (
    isOpen &&
    !isSaving &&
    listed?.id !== existing?.id &&
    (existing !== null || isPristine)
  ) {
    fillForm(listed);
  }

  const previewData = useMemo(() => {
    if (!isOpen || !sfen) return null;
    return buildPreviewDataFromSfen(sfen);
  }, [isOpen, sfen]);

  const placeInKifu = params.sfen ? null : boardPosition?.placeInKifu;

  const handleSave = useCallback(async () => {
    if (!sfen || isSaving) return;
    const savedTags = tagsWithDraft(tags, tagDraft, MAX_TAGS);
    setTags(savedTags);
    setTagDraft("");
    setIsSaving(true);
    setErrorMsg(null);
    try {
      if (existing) {
        await updatePosition({
          id: existing.id,
          label,
          state: studyState,
          tags: savedTags,
          description,
        });
      } else {
        await addPosition({
          sfen,
          label,
          state: studyState,
          tags: savedTags,
          description,
        });
      }
      closeModal();
    } catch (e) {
      console.error("[StudyPositionSaveModal] save failed:", e);
      setErrorMsg(e instanceof Error ? e.message : "保存に失敗しました");
      setIsSaving(false);
    }
  }, [
    sfen,
    isSaving,
    existing,
    label,
    studyState,
    tags,
    tagDraft,
    description,
    addPosition,
    updatePosition,
    closeModal,
  ]);

  const handleDelete = useCallback(async () => {
    if (!existing || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await deletePosition(existing.id);
      closeModal();
    } catch (e) {
      console.error("[StudyPositionSaveModal] delete failed:", e);
      setErrorMsg(e instanceof Error ? e.message : "削除に失敗しました");
      setIsSaving(false);
    }
  }, [existing, isSaving, deletePosition, closeModal]);

  useCommandHandlers(
    "studyPositionSave",
    { "studyPositionSave.save": { run: () => void handleSave() } },
    rootRef,
  );

  if (!isOpen) return null;

  const saveLabel = isSaving ? "保存中…" : "保存";

  return (
    <Modal
      onClose={closeModal}
      label={isEdit ? "課題局面を編集" : "局面を保存"}
      variant="workspace"
      size="xl"
      scroll="none"
      closeOnEsc
      closeOnOverlay
      showCloseButton
    >
      <div className="sp-save" ref={rootRef}>
        <ModalHead
          title={isEdit ? "課題局面を編集" : "局面を保存"}
          description={isEdit && "この局面はすでに保存されています"}
          closable
        />

        <div className="sp-save__body">
          <aside className="sp-save__left">
            <p className="sp-save__context">
              {placeInKifu && <span>{`${placeInKifu.tesuu}手目`}</span>}
              {placeInKifu?.fileName && <span>{placeInKifu.fileName}</span>}
            </p>
            <div className="sp-save__preview">
              <PositionPreviewPane previewData={previewData} />
            </div>
          </aside>

          <div className="sp-save__right">
            <div className="sp-save__field">
              <TextInput
                label="タイトル"
                id="sp-save-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="例: 角換わり腰掛銀の重要局面"
                disabled={isSaving}
              />
            </div>

            <div className="sp-save__field">
              <span className="form__label">{"研究状態"}</span>
              <div>
                <StudyPositionStateSegment
                  value={studyState}
                  onChange={setStudyState}
                  disabled={isSaving}
                />
              </div>
            </div>

            <div className="sp-save__field">
              <TagsInput
                label="タグ"
                id="sp-save-tags"
                tags={tags}
                onChange={setTags}
                draft={tagDraft}
                onDraftChange={setTagDraft}
                placeholder="戦法や戦型を入力…"
                disabled={isSaving}
              />
            </div>

            <div className="sp-save__field">
              <Textarea
                label="メモ"
                id="sp-save-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="この局面についてのメモ…"
                rows={3}
                disabled={isSaving}
              />
            </div>
          </div>
        </div>

        {errorMsg && (
          <p className="sp-save__error" role="alert">
            {errorMsg}
          </p>
        )}

        <ModalFoot
          start={
            isEdit && (
              <Button tone="danger" onClick={() => setConfirmDelete(true)} disabled={isSaving}>
                {"削除"}
              </Button>
            )
          }
        >
          <Button onClick={() => closeModal()} disabled={isSaving}>
            {"キャンセル"}
          </Button>
          <Button
            tone="primary"
            onClick={handleSave}
            disabled={!sfen || isSaving}
            title={saveKey ? withKey("保存", saveKey) : undefined}
          >
            {saveLabel}
          </Button>
        </ModalFoot>

        {confirmDelete && existing && (
          <ConfirmDialog
            title={`「${existing.label || "（タイトルなし）"}」を削除しますか？`}
            subtitle="この操作は取り消せません"
            onConfirm={handleDelete}
            onCancel={() => setConfirmDelete(false)}
            isLoading={isSaving}
          />
        )}
      </div>
    </Modal>
  );
}
