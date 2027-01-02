import { useLayoutEffect, useRef, useState } from "react";
import { useAnalysisStatus } from "@/entities/analysis";
import { useAppConfig } from "@/entities/app-config";
import { useEnginePresets } from "@/entities/engine-presets";
import { useFileTree } from "@/entities/file-tree";
import { useShowHandicapOnBoard } from "@/entities/game";
import { SIDES, useGameSession } from "@/entities/game-session";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import Button from "@/shared/ui/Button/Button";
import { SidePanel } from "@/shared/ui/side-panel/SidePanel";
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
import StartNotice from "@/widgets/game-start/ui/StartNotice";
import TimeSection from "@/widgets/game-start/ui/TimeSection";
import "@/widgets/game-start/ui/GameStart.scss";

const TITLE = "対局を始める";

export default function OpenedGameStart() {
  const panelRef = useRef<HTMLElement>(null);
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

  useShowHandicapOnBoard(form.start === "handicap" ? form.handicap : null);

  useLayoutEffect(() => {
    panelRef.current
      ?.querySelector<HTMLElement>("#game-start-position")
      ?.focus({ preventScroll: true });
  }, []);

  const handleClose = () => closeModal();

  const closeUnlessBusy = () => {
    if (!busy) closeModal();
  };

  const handleStart = () => {
    if (recordedStart) void startGame(form, recordedStart, notice?.kind === "closeFailed");
  };

  return (
    <SidePanel
      title={TITLE}
      holdsWorkspace
      actions={
        <>
          <Button onClick={handleClose} disabled={busy}>
            キャンセル
          </Button>
          <Button
            tone="primary"
            onClick={handleStart}
            isLoading={busy}
            disabled={recordedStart === null}
          >
            {TITLE}
          </Button>
        </>
      }
      onClose={closeUnlessBusy}
      panelRef={panelRef}
    >
      <div className="game-start">
        {failure && <StartNotice tone="danger" title="対局を始められませんでした" text={failure} />}
        {notice && !failure && (
          <StartNotice tone={notice.tier} title={notice.title} text={notice.text} />
        )}
        <PositionSection
          start={form.start}
          handicap={form.handicap}
          current={current}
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
    </SidePanel>
  );
}
