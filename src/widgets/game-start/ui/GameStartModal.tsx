import { useMemo, useState, type KeyboardEvent } from "react";

import { useAnalysisStatus } from "@/entities/analysis";
import { readRecentSaveDirs, rememberSaveDir, useAppConfig } from "@/entities/app-config";
import { useEnginePresets } from "@/entities/engine-presets";
import { useFileTree, usePickFolder } from "@/entities/file-tree";
import { separatorOf } from "@/entities/file-tree/lib/path";
import { absoluteDir } from "@/entities/file-tree/lib/relativeDir";
import FolderField from "@/shared/ui/Form/FolderField";
import { FOLDER_GONE_MESSAGE } from "@/shared/ui/Form/folderFieldText";
import { useGame } from "@/entities/game";
import { useGameSession, type Side, type StartRefusal } from "@/entities/game-session";
import { HANDICAP_PRESETS } from "@/entities/kifu/model/handicap";
import { recordFileNamePreview, useGameRecord } from "@/features/game-record";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { getBaseName } from "@/shared/lib/path";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { moveRovingFocus } from "@/shared/lib/rovingFocus";
import { GOTE_LABEL, SENTE_LABEL } from "@/shared/lib/turn";
import Button from "@/shared/ui/Button/Button";
import NumberField from "@/shared/ui/Form/NumberField";
import Select from "@/shared/ui/Form/Select";
import TextInput from "@/shared/ui/Form/TextInput";
import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";
import NoticeBand from "@/shared/ui/notification/NoticeBand";

import { startNotice } from "@/widgets/game-start/lib/notices";
import {
  initialForm,
  memoryOf,
  readMemory,
  RECORD_FORMATS,
  type GameStartForm,
  type RecordFormat,
} from "@/widgets/game-start/lib/form";
import { folderExists, folderOptions } from "@/widgets/game-start/lib/recordFolder";
import {
  HUMAN_PLAYER,
  playerSpecOf,
  playablePresets,
  playerProblem,
  swappedPlayers,
  type PlayerChoice,
} from "@/widgets/game-start/lib/player";
import {
  currentPositionText,
  startFromCurrent,
  startFromHandicap,
  startProblemMessage,
  type StartResult,
} from "@/widgets/game-start/lib/startPosition";
import {
  steppedTimeField,
  TIME_CHIPS,
  TIME_PROBLEM_MESSAGES,
  timeProblem,
  toTimeLimit,
  withTimeField,
  type TimeField,
} from "@/widgets/game-start/lib/timeControl";
import "@/widgets/game-start/ui/GameStartModal.scss";

const TITLE = "対局を始める";
const NO_KIFU_TEXT = "今の局面から始めるには、棋譜を開いてください";
const IN_TRIAL_TEXT = "検討盤の局面からは対局を始められません。棋譜盤に戻ってください。";
const HUMAN_VALUE = "human";
const START_OPTIONS = [
  ["current", "今の局面"],
  ["handicap", "手合割"],
] as const;
const SIDE_LABELS: Record<Side, string> = { black: SENTE_LABEL, white: GOTE_LABEL };
const SIDES: readonly Side[] = ["black", "white"];

/** 押した時に断られた理由。進行の断りは帯と同じ文にする */
const REFUSAL_TEXT: Record<StartRefusal | "recording", string> = {
  recording:
    "前の対局の記録先を作成しているか、削除しています。少し待ってから、もう一度始めてください。",
  held: "対局中です。いまの対局を中断か投了で終わらせてから始めてください。",
  "events-unavailable":
    "対局の知らせを受け取る準備ができていないので、始められません。アプリを再起動してください。",
};

const TIME_FIELDS: readonly { field: TimeField; label: string; unit: string; group: string }[] = [
  { field: "mainHours", label: "持ち時間（時間）", unit: "時間", group: "main" },
  { field: "mainMinutes", label: "持ち時間（分）", unit: "分", group: "main" },
  { field: "byoyomiSeconds", label: "秒読み（秒）", unit: "秒", group: "byoyomi" },
  { field: "incrementSeconds", label: "加算（秒）", unit: "秒", group: "increment" },
];

function GameStartDialog() {
  const { closeModal } = useURLParams();
  const { config, setGameStartConfig } = useAppConfig();
  const { state: presetsState } = useEnginePresets();
  const { fileTree } = useFileTree();
  const { state: game, view: gameView } = useGame();
  const { view, startRefusal, closeSession } = useGameSession();
  const { startRecordedGame } = useGameRecord();
  const { state: analysis } = useAnalysisStatus();
  const { notify } = useNotify();

  const presets = presetsState.presets;
  const hasKifu = game.jkf !== null && game.cursor !== null;
  // 検討盤の局面は棋譜の局面ではないので、棋譜の位置から組む「今の局面」とは食い違う（trial-board.md の AC-T5）
  const inTrial = gameView.trial !== null;
  const canStartFromCurrent = hasKifu && !inTrial;

  const [form, setForm] = useState<GameStartForm>(() =>
    initialForm(readMemory(config?.game_start), {
      hasKifu: canStartFromCurrent,
      presets,
      tree: fileTree,
    }),
  );
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const update = (patch: Partial<GameStartForm>) =>
    setForm((current) => ({ ...current, ...patch }));

  const handleStartKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = moveRovingFocus(e, "radio");
    if (next !== null) update({ start: START_OPTIONS[next][0] });
  };

  // 盤の局面が変わったときだけ判定し直す。判定は棋譜の開始局面から組み直すので、描くたびに呼ばない
  const { jkf, cursor, loadedAbsPath } = game;
  const current = useMemo<StartResult | null>(
    () => (jkf !== null && cursor !== null ? startFromCurrent(jkf, cursor) : null),
    [jkf, cursor],
  );
  const positionText = useMemo(
    () =>
      jkf !== null && cursor !== null
        ? currentPositionText(
            jkf,
            cursor,
            loadedAbsPath ? getBaseName(loadedAbsPath) : "開いている棋譜",
          )
        : null,
    [jkf, cursor, loadedAbsPath],
  );

  const start =
    form.start === "handicap"
      ? startFromHandicap(form.handicap)
      : canStartFromCurrent && current?.ok
        ? current.start
        : null;
  const positionProblem =
    form.start === "current" && canStartFromCurrent && current !== null && !current.ok
      ? startProblemMessage(current.problem)
      : null;

  const playerProblems = {
    black: playerProblem(form.players.black, presets),
    white: playerProblem(form.players.white, presets),
  };
  const timeIssue = timeProblem(form.time);
  const folderGone = !folderExists(form.folder, fileTree);
  const folderProblem = folderGone ? FOLDER_GONE_MESSAGE : null;
  const pickFolder = usePickFolder("フォルダ");

  const hasEnginePlayer = SIDES.some((side) => form.players[side].choice.kind === "engine");
  const notice = startNotice(view, { running: analysis.isAnalyzing, hasEnginePlayer });

  /** 押せるときだけ組める、進行への要求と記録先。どれかの断りが立っていれば `null` */
  const ready = (() => {
    const black = playerSpecOf(form.players.black, presets);
    const white = playerSpecOf(form.players.white, presets);
    if (notice?.blocks || start === null || black === null || white === null) return null;
    if (playerProblems.black || playerProblems.white || timeIssue || folderGone || !fileTree)
      return null;
    const limit = toTimeLimit(form.time);
    return {
      request: {
        settings: {
          black,
          white,
          blackTime: limit,
          whiteTime: limit,
          startSfen: start.startSfen,
          initialMoves: start.initialMoves,
        },
      },
      target: {
        folder: absoluteDir(fileTree.path, form.folder),
        format: form.format,
        startsFrom: start.startsFrom,
      },
    };
  })();

  const handleStart = async () => {
    if (busy || ready === null) return;
    setBusy(true);
    setFailure(null);

    // 前の対局のエンジンを終了できていなければ、もう一度終了してから始める（帯の warn）
    if (notice?.kind === "closeFailed") {
      const closed = await closeSession();
      if (!closed.success) {
        setFailure(
          `前の対局のエンジンを終了できませんでした（${closed.error}）。アプリを再起動してから始めてください。`,
        );
        setBusy(false);
        return;
      }
    }

    // 閉じる前に断りを見る。閉じた後に断られると、出す場所が無い
    const refusal = await startRefusal();
    if (refusal !== null) {
      setFailure(REFUSAL_TEXT[refusal]);
      setBusy(false);
      return;
    }

    // 押した時に記憶する。書けなくても対局は始める。記録先は最近使った場所にも足す
    // （記録先の棋譜を作れた時でなく押した時に足す。作れなかったときも、選んだフォルダは残っている）
    const saved = await setGameStartConfig({
      game_start: memoryOf(form),
      save_dir_recent: rememberSaveDir(config?.save_dir_recent, form.folder),
    });
    if (!saved.success) {
      notify({
        presentation: "toast",
        tier: "warning",
        title: "対局の設定を保存できませんでした",
        body: `次に開いたときは前回の値が入りません（${saved.error}）。`,
      });
    }

    // 始めている間（V0）と始められなかったこと（V4）は対局のタブが出す（AC-P14）
    closeModal({ skipReturn: true, also: { dock: "play" } });
    startRecordedGame(ready.request, ready.target).then(
      (later) => {
        if (later !== null) {
          notify({
            presentation: "toast",
            tier: "danger",
            title: "対局を始められませんでした",
            body:
              later.undiscardedPath === null
                ? REFUSAL_TEXT[later.refusal]
                : `${REFUSAL_TEXT[later.refusal]}作成した棋譜を削除できませんでした（${later.undiscardedPath}）。`,
          });
        }
      },
      (error: unknown) => {
        notify({
          presentation: "toast",
          tier: "danger",
          title: "対局を始められませんでした",
          body: `記録先の棋譜を組めませんでした（${String(error)}）。棋譜は作成していません。`,
        });
      },
    );
  };

  const engineOptions = useMemo(
    () =>
      playablePresets(presets).map((preset) => ({
        value: preset.id,
        label: preset.label,
      })),
    [presets],
  );

  const playerOptions = (choice: PlayerChoice) => {
    const engines = engineOptions;
    const options = [{ value: HUMAN_VALUE, label: "人" }, ...engines];
    // 開いている間に使えなくなったプリセットは、選んでいたことが分かるように残す
    if (choice.kind === "engine" && !engines.some((option) => option.value === choice.presetId)) {
      options.push({ value: choice.presetId, label: `${choice.label}（使えません）` });
    }
    return options;
  };

  const setPlayer = (side: Side, value: string) => {
    const preset = presets.find((candidate) => candidate.id === value);
    const choice: PlayerChoice =
      value === HUMAN_VALUE || preset === undefined
        ? HUMAN_PLAYER
        : { kind: "engine", presetId: preset.id, label: preset.label };
    update({ players: { ...form.players, [side]: { ...form.players[side], choice } } });
  };

  const setName = (side: Side, humanName: string) =>
    update({ players: { ...form.players, [side]: { ...form.players[side], humanName } } });

  const setTime = (next: GameStartForm["time"] | null) => {
    if (next !== null) update({ time: next, chip: null });
  };

  const previewPlayer = (side: Side) => {
    const { choice, humanName } = form.players[side];
    return choice.kind === "human"
      ? { kind: "human" as const, name: humanName }
      : { kind: "engine" as const, name: choice.label, enginePath: "" };
  };
  const preview = recordFileNamePreview(
    previewPlayer("black"),
    previewPlayer("white"),
    form.format,
  );

  return (
    <Modal
      onClose={() => {
        if (!busy) closeModal();
      }}
      label={TITLE}
      size="md"
      anchor="top"
      className="game-start-modal"
      closeOnEsc={!busy}
      closeOnOverlay={false}
    >
      <div className="game-start">
        <ModalHead title={TITLE} />

        {notice && <NoticeBand tier={notice.tier} title={notice.title} text={notice.text} />}

        <div className="game-start__body">
          <section className="game-start__section" aria-labelledby="game-start-position">
            <h3 className="game-start__heading" id="game-start-position">
              開始局面
            </h3>
            <div className="game-start__content">
              <div
                className="game-start__seg"
                role="radiogroup"
                aria-label="開始局面"
                onKeyDown={handleStartKeyDown}
              >
                {START_OPTIONS.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={form.start === value}
                    tabIndex={form.start === value ? 0 : -1}
                    className={
                      form.start === value
                        ? "game-start__seg-item game-start__seg-item--on"
                        : "game-start__seg-item"
                    }
                    disabled={value === "current" && !canStartFromCurrent}
                    onClick={() => update({ start: value })}
                    data-initial-focus={form.start === value ? "" : undefined}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {form.start === "handicap" && (
                <div className="game-start__inline-field">
                  <Select
                    label="手合割"
                    id="game-start-handicap"
                    options={HANDICAP_PRESETS}
                    value={form.handicap}
                    onChange={(handicap) => update({ handicap })}
                  />
                </div>
              )}
              {!hasKifu && <p className="game-start__note">{NO_KIFU_TEXT}</p>}
              {hasKifu && inTrial && <p className="game-start__note">{IN_TRIAL_TEXT}</p>}
              {form.start === "current" && canStartFromCurrent && positionText && (
                <p className="game-start__note">{positionText}</p>
              )}
              {positionProblem && (
                <p className="game-start__refusal" role="alert">
                  {positionProblem}
                </p>
              )}
            </div>
          </section>

          <section className="game-start__section" aria-labelledby="game-start-players">
            <h3 className="game-start__heading" id="game-start-players">
              対局者
            </h3>
            <div className="game-start__content">
              {SIDES.map((side) => {
                const player = form.players[side];
                const problem = playerProblems[side];
                return (
                  <div className="game-start__player" key={side}>
                    <div className="game-start__player-row">
                      <Select
                        label={SIDE_LABELS[side]}
                        id={`game-start-${side}`}
                        options={playerOptions(player.choice)}
                        value={
                          player.choice.kind === "human" ? HUMAN_VALUE : player.choice.presetId
                        }
                        onChange={(value) => setPlayer(side, value)}
                      />
                      {player.choice.kind === "human" && (
                        <div className="game-start__name">
                          <TextInput
                            label={`${SIDE_LABELS[side]}の名前`}
                            id={`game-start-${side}-name`}
                            placeholder="名前（任意）"
                            value={player.humanName}
                            onChange={(event) => setName(side, event.target.value)}
                            aria-invalid={problem ? true : undefined}
                            aria-describedby={problem ? `game-start-${side}-problem` : undefined}
                          />
                        </div>
                      )}
                    </div>
                    {problem && (
                      <p
                        className="game-start__refusal"
                        id={`game-start-${side}-problem`}
                        role="alert"
                      >
                        {problem}
                      </p>
                    )}
                  </div>
                );
              })}
              <div>
                <Button size="sm" onClick={() => update({ players: swappedPlayers(form.players) })}>
                  先後を入れ替える
                </Button>
              </div>
            </div>
          </section>

          <section className="game-start__section" aria-labelledby="game-start-time">
            <h3 className="game-start__heading" id="game-start-time">
              持ち時間
            </h3>
            <div className="game-start__content">
              <div className="game-start__seg" role="group" aria-label="持ち時間のチップ">
                {TIME_CHIPS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={form.chip === chip.id}
                    className={
                      form.chip === chip.id
                        ? "game-start__seg-item game-start__seg-item--on"
                        : "game-start__seg-item"
                    }
                    onClick={() => update({ time: chip.value, chip: chip.id })}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <div className="game-start__time">
                {(["main", "byoyomi", "increment"] as const).map((group) => (
                  <div className="game-start__time-group" key={group}>
                    <span className="game-start__time-label" aria-hidden="true">
                      {group === "main" ? "持ち時間" : group === "byoyomi" ? "秒読み" : "加算"}
                    </span>
                    {TIME_FIELDS.filter((entry) => entry.group === group).map((entry) => (
                      <NumberField
                        key={entry.field}
                        id={`game-start-${entry.field}`}
                        label={entry.label}
                        unit={entry.unit}
                        value={form.time[entry.field]}
                        invalid={timeIssue !== null}
                        describedBy={timeIssue ? "game-start-time-problem" : undefined}
                        onChange={(text) => setTime(withTimeField(form.time, entry.field, text))}
                        onStep={(delta) => setTime(steppedTimeField(form.time, entry.field, delta))}
                      />
                    ))}
                  </div>
                ))}
              </div>
              {timeIssue && (
                <p className="game-start__refusal" id="game-start-time-problem" role="alert">
                  {TIME_PROBLEM_MESSAGES[timeIssue]}
                </p>
              )}
            </div>
          </section>

          <section className="game-start__section" aria-labelledby="game-start-record">
            <h3 className="game-start__heading" id="game-start-record">
              記録先
            </h3>
            <div className="game-start__content">
              <div className="game-start__record-row">
                <div className="game-start__folder">
                  <FolderField
                    label="フォルダ"
                    id="game-start-folder"
                    value={form.folder}
                    folders={folderOptions(fileTree)}
                    recent={readRecentSaveDirs(config?.save_dir_recent)}
                    separator={separatorOf(fileTree?.path ?? "")}
                    onChange={(folder) => update({ folder })}
                    disabled={busy || fileTree === null}
                    problem={folderProblem}
                    onPick={pickFolder}
                  />
                </div>
                <Select<RecordFormat>
                  label="形式"
                  id="game-start-format"
                  options={RECORD_FORMATS.map((format) => ({ value: format, label: format }))}
                  value={form.format}
                  onChange={(format) => update({ format })}
                />
              </div>
              <p className="game-start__note">
                <code className="game-start__file-name">{preview}</code> を作成します。年月日_時刻
                には「対局を始める」を押したときの日時が入ります。
              </p>
            </div>
          </section>
        </div>

        <ModalFoot
          start={
            failure && (
              <p className="game-start__failure" role="alert">
                {failure}
              </p>
            )
          }
        >
          <Button onClick={() => closeModal()} disabled={busy}>
            キャンセル
          </Button>
          <Button
            tone="primary"
            onClick={() => void handleStart()}
            disabled={busy || ready === null}
          >
            {TITLE}
          </Button>
        </ModalFoot>
      </div>
    </Modal>
  );
}

/**
 * 開始のダイアログ「対局を始める」（`docs/spec/features/game-play.md` の「開始のダイアログ」）。
 *
 * 押すと、記憶を書き、`startRecordedGame` を待たずにダイアログを閉じて対局のタブを開く。始まりきるまで数十秒かかる。
 * 始めている間と始められなかったことはタブが出す。閉じた後に進行が断ったときと、棋譜を組めずに投げたときは、
 * 進行の姿が動かずタブに出ないので通知で知らせる。
 */
export default function GameStartModal() {
  const { params } = useURLParams();
  // 開いている間だけ中身を作る。開くたびに記憶から詰め直す
  const isOpen = params.modal === "game-start";
  return isOpen ? <GameStartDialog /> : null;
}
