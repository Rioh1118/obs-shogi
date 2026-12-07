import { useEffect, useRef, useState } from "react";

import { useFileTree } from "@/entities/file-tree";
import { useGame } from "@/entities/game";
import { useCommandHandlers, useCommandKey, withKey } from "@/entities/keybinding";
import { writesToFileSettled } from "@/entities/kifu/api/write";
import {
  CSA_UNWRITABLE_FIELDS,
  KIFU_HEADER_FIELDS,
  applyKifuHeaderChanges,
  readKifuHeaderFields,
  type KifuHeaderChanges,
  type KifuHeaderField,
  type KifuHeaderForm,
  type KifuHeaderValues,
} from "@/entities/kifu/lib/kifuHeaderFields";
import { getBaseName } from "@/shared/lib/path";
import { useUnsavedInput } from "@/shared/lib/pendingWork";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { MAX_TAGS, sameTags, tagsWithDraft } from "@/shared/lib/tags";
import Button from "@/shared/ui/Button/Button";
import { TagsInput } from "@/shared/ui/Form/TagsInput";
import TextInput from "@/shared/ui/Form/TextInput";
import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";
import NoticeBand from "@/shared/ui/notification/NoticeBand";

import { checkHeaderInput, hasHeaderChanges } from "../lib/headerInput";
import "./KifuHeaderModal.scss";

const TITLE = "棋譜の情報を編集";
const CSA_NOTICE = "CSA の棋譜には、省略名・表題・タグを保存できません。";
const DATE_TIME_EXAMPLE = "2024/08/31 10:00";

function fieldLabel(field: KifuHeaderField, handicap: boolean): string {
  const [first, second] = handicap ? ["下手", "上手"] : ["先手", "後手"];
  switch (field) {
    case "sente":
      return first;
    case "senteShort":
      return `${first}の省略名`;
    case "gote":
      return second;
    case "goteShort":
      return `${second}の省略名`;
    case "event":
      return "棋戦";
    case "title":
      return "表題";
    case "opening":
      return "戦型";
    case "startTime":
      return "開始日時";
    case "endTime":
      return "終了日時";
    case "timeLimit":
      return "持ち時間";
    case "place":
      return "対局場所";
  }
}

const inputId = (field: KifuHeaderField) => `kifu-header-${field}`;
const refusalId = (field: KifuHeaderField) => `kifu-header-${field}-refusal`;

/**
 * 開いている棋譜の情報（ヘッダ）を直して保存するダイアログ。
 *
 * 仕様は `docs/spec/features/kifu-metadata.md` の「ダイアログ「棋譜の情報を編集」」。
 */
export default function KifuHeaderModal() {
  const { params, closeModal } = useURLParams();
  const isOpen = params.modal === "kifu-header";

  const { state, rewriteHeader } = useGame();
  const { kifuFormat } = useFileTree();
  const savesAsCsa = kifuFormat === "csa";
  const saveKey = useCommandKey("kifuHeader.save");

  const [opened, setOpened] = useState<KifuHeaderForm | null>(null);
  const [values, setValues] = useState<KifuHeaderValues | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  /** タグの欄に打ちかけの文字。保存のときにタグとして足す（判断 M27） */
  const [tagDraft, setTagDraft] = useState("");
  const [refusals, setRefusals] = useState<Partial<Record<KifuHeaderField, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [filledOpen, setFilledOpen] = useState(false);

  // 開くたびに、いまの棋譜で詰め直す。`AppModalLayer` が常にマウントしているので、
  // 詰め直さないと前回の入力が残る
  if (isOpen !== filledOpen) {
    setFilledOpen(isOpen);
    if (isOpen && state.jkf) {
      const form = readKifuHeaderFields(state.jkf);
      setOpened(form);
      setValues(form.values);
      setTags(form.tags);
      setTagDraft("");
      setRefusals({});
      setFailure(null);
      setIsSaving(false);
    }
  }

  // 「変えた」は打ちかけの文字を足した並びで決める。空白だけの文字や、もうあるタグと同じ文字は足さないので数えない
  const tagsToSave = tagsWithDraft(tags, tagDraft, MAX_TAGS);
  const tagsChanged = opened !== null && !sameTags(opened.tags, tagsToSave);
  const changed =
    opened !== null && values !== null && (hasHeaderChanges(opened.values, values) || tagsChanged);
  useUnsavedInput(isOpen && changed ? "棋譜の情報" : null);

  // 書き込みを待った後は、その間に描き直された `rewriteHeader` を呼ぶ。
  // 押した時点の関数は押した時点の棋譜を閉じ込めているので、待つ間に入ったコメントを消す
  const rewriteRef = useRef(rewriteHeader);
  useEffect(() => {
    rewriteRef.current = rewriteHeader;
  });

  const rootRef = useRef<HTMLDivElement>(null);

  const handleSave = async () => {
    if (isSaving || !opened || !values) return;
    // 打ちかけの文字は、押した時点で画面でもタグに変える。断られても、書けなくてもタグのまま残す
    setTags(tagsToSave);
    setTagDraft("");
    const { changes: fieldChanges, refusals: refused } = checkHeaderInput(
      opened.values,
      values,
      savesAsCsa,
    );
    const changes: KifuHeaderChanges = tagsChanged
      ? { ...fieldChanges, tags: tagsToSave }
      : fieldChanges;
    setFailure(null);

    if (refused.length > 0) {
      setRefusals(Object.fromEntries(refused));
      rootRef.current?.querySelector<HTMLInputElement>(`#${inputId(refused[0][0])}`)?.focus();
      return;
    }
    setRefusals({});
    if (Object.keys(changes).length === 0) {
      closeModal();
      return;
    }

    setIsSaving(true);
    if (state.loadedAbsPath) await writesToFileSettled(state.loadedAbsPath);
    const saved = await rewriteRef.current((jkf) => applyKifuHeaderChanges(jkf, changes));
    if (saved.success) {
      // 閉じるまで「保存中…」のままにする。解くと、閉じる前の描画で欄が一瞬押せる
      closeModal();
      return;
    }
    setFailure(
      `棋譜の情報を保存できませんでした（${saved.error}）。もう一度「保存」を押してください。`,
    );
    setIsSaving(false);
  };

  useCommandHandlers(
    "kifuHeader",
    { "kifuHeader.save": { run: () => void handleSave() } },
    rootRef,
  );

  if (!isOpen || !opened || !values) return null;

  const edit = (field: KifuHeaderField, value: string) => {
    setValues((v) => (v ? { ...v, [field]: value } : v));
    setRefusals((r) => {
      if (!(field in r)) return r;
      const { [field]: _dropped, ...rest } = r;
      return rest;
    });
  };

  const fileName = state.loadedAbsPath ? getBaseName(state.loadedAbsPath) : null;

  return (
    <Modal
      onClose={closeModal}
      label={TITLE}
      size="md"
      closeOnEsc={!isSaving}
      closeOnOverlay={false}
    >
      <div className="kifu-header" ref={rootRef}>
        <ModalHead title={TITLE} description={fileName} />

        {savesAsCsa && <NoticeBand tier="info" title={CSA_NOTICE} />}

        <div className="kifu-header__body">
          <div className="kifu-header__fields">
            {KIFU_HEADER_FIELDS.map((field, at) => {
              const refusal = refusals[field];
              const isDateTime = field === "startTime" || field === "endTime";
              return (
                <div className="kifu-header__row" key={field}>
                  <TextInput
                    label={fieldLabel(field, opened.handicap)}
                    id={inputId(field)}
                    value={values[field]}
                    onChange={(e) => edit(field, e.target.value)}
                    placeholder={isDateTime ? DATE_TIME_EXAMPLE : undefined}
                    disabled={isSaving || (savesAsCsa && CSA_UNWRITABLE_FIELDS.has(field))}
                    aria-invalid={refusal ? true : undefined}
                    aria-describedby={refusal ? refusalId(field) : undefined}
                    data-initial-focus={at === 0 ? "" : undefined}
                  />
                  {refusal && (
                    <p className="kifu-header__refusal" id={refusalId(field)}>
                      {refusal}
                    </p>
                  )}
                </div>
              );
            })}
            <div className="kifu-header__row">
              <TagsInput
                label="タグ"
                id="kifu-header-tags"
                tags={tags}
                onChange={setTags}
                draft={tagDraft}
                onDraftChange={setTagDraft}
                disabled={isSaving || savesAsCsa}
                layout="side"
              />
            </div>
          </div>

          {opened.otherFields.length > 0 && (
            <section className="kifu-header__others" aria-labelledby="kifu-header-others">
              <h3 className="kifu-header__others-head" id="kifu-header-others">
                そのほかの欄
                {savesAsCsa && (
                  <span className="kifu-header__others-note">保存すると残りません</span>
                )}
              </h3>
              <dl className="kifu-header__others-list">
                {opened.otherFields.map(([key, value]) => (
                  <div className="kifu-header__other" key={key}>
                    <dt>{key}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>

        <ModalFoot
          start={
            failure && (
              <p className="kifu-header__failure" role="alert">
                {failure}
              </p>
            )
          }
        >
          <Button onClick={() => closeModal()} disabled={isSaving}>
            キャンセル
          </Button>
          <Button
            tone="primary"
            onClick={() => void handleSave()}
            disabled={isSaving}
            title={saveKey ? withKey("保存", saveKey) : undefined}
          >
            {isSaving ? "保存中…" : "保存"}
          </Button>
        </ModalFoot>
      </div>
    </Modal>
  );
}
