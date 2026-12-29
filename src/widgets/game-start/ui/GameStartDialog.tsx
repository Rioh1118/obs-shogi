import { useState } from "react";
import { useAnalysisStatus } from "@/entities/analysis";
import { useAppConfig } from "@/entities/app-config";
import { useEnginePresets } from "@/entities/engine-presets";
import { useFileTree } from "@/entities/file-tree";
import { SIDES, useGameSession } from "@/entities/game-session";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import Button from "@/shared/ui/Button/Button";
import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";
import NoticeBand from "@/shared/ui/notification/NoticeBand";
import { initialForm, readMemory, type GameStartForm } from "@/widgets/game-start/lib/form";
import { startNotice } from "@/widgets/game-start/lib/notices";
import {
  startFromHandicap,
  startProblemMessage,
  type StartResult,
} from "@/widgets/game-start/lib/startPosition";
import { formProblems, recordedStartOf } from "@/widgets/game-start/lib/startRequest";
import { useCurrentPosition } from "@/widgets/game-start/model/useCurrentPosition";
import { useStartGame } from "@/widgets/game-start/model/useStartGame";
import PlayersSection from "@/widgets/game-start/ui/PlayersSection";
import PositionSection from "@/widgets/game-start/ui/PositionSection";
import RecordSection from "@/widgets/game-start/ui/RecordSection";
import TimeSection from "@/widgets/game-start/ui/TimeSection";
import "@/widgets/game-start/ui/GameStartModal.scss";

const TITLE = "対局を始める";

export default function GameStartDialog() {
  const { closeModal } = useURLParams();
  const { config } = useAppConfig();
  const { presets } = useEnginePresets().state;
  const { fileTree } = useFileTree();
  const { view: session } = useGameSession();
  const { state: analysis } = useAnalysisStatus();
  const current = useCurrentPosition();
  const { busy, failure, startGame } = useStartGame();
  const [form, setForm] = useState<GameStartForm>(() =>
    initialForm(readMemory(config?.game_start), {
      hasKifu: current.usable,
      presets,
      tree: fileTree,
    }),
  );

  const chosen = ((): StartResult | null => {
    if (form.start === "handicap") return { ok: true, start: startFromHandicap(form.handicap) };
    return current.usable ? current.result : null;
  })();
  const positionNote = form.start === "current" || !current.usable ? current.note : null;
  const positionProblem = chosen && !chosen.ok ? startProblemMessage(chosen.problem) : null;
  const problems = formProblems(form, presets, fileTree);

  const notice = startNotice(session, {
    running: analysis.isAnalyzing,
    hasEnginePlayer: SIDES.some((side) => form.players[side].choice.kind === "engine"),
  });
  const recordedStart = notice?.blocks
    ? null
    : recordedStartOf(form, chosen?.ok ? chosen.start : null, presets, fileTree);

  const handleChange = (patch: Partial<GameStartForm>) =>
    setForm((latest) => ({ ...latest, ...patch }));

  const handleClose = () => closeModal();

  const handleStart = () => {
    if (recordedStart) void startGame(form, recordedStart, notice?.kind === "closeFailed");
  };

  return (
    <Modal
      onClose={handleClose}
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
          <PositionSection
            start={form.start}
            handicap={form.handicap}
            currentUsable={current.usable}
            note={positionNote}
            problem={positionProblem}
            onChange={handleChange}
          />
          <PlayersSection
            players={form.players}
            presets={presets}
            problems={problems.players}
            onChange={(players) => handleChange({ players })}
          />
          <TimeSection
            time={form.time}
            chip={form.chip}
            problem={problems.time}
            onChange={handleChange}
          />
          <RecordSection
            folder={form.folder}
            format={form.format}
            players={form.players}
            problem={problems.folder}
            busy={busy}
            onChange={handleChange}
          />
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
          <Button onClick={handleClose} disabled={busy}>
            キャンセル
          </Button>
          <Button tone="primary" onClick={handleStart} disabled={busy || recordedStart === null}>
            {TITLE}
          </Button>
        </ModalFoot>
      </div>
    </Modal>
  );
}
