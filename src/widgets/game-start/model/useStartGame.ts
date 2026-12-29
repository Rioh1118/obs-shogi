import { useState } from "react";
import { rememberSaveDir, useAppConfig } from "@/entities/app-config";
import { useGameSession } from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { memoryOf, type GameStartForm } from "@/widgets/game-start/lib/form";
import { REFUSAL_TEXT } from "@/widgets/game-start/lib/notices";
import type { RecordedStart } from "@/widgets/game-start/lib/startRequest";

/**
 * 対局を開始する操作を返す。モーダルを閉じるのは、開始を拒否されなかった場合だけである。
 *
 * 開始を中止した理由は `failure` に設定する。設定の保存の失敗と、モーダルを閉じた後の失敗は、通知で表示する。
 */
export function useStartGame(): {
  busy: boolean;
  failure: string | null;
  /** `closesPrevious` が true の場合は、開始する前に、直前の対局のエンジンをもう一度終了する。 */
  startGame: (
    form: GameStartForm,
    recordedStart: RecordedStart,
    closesPrevious: boolean,
  ) => Promise<void>;
} {
  const { closeModal } = useURLParams();
  const { config, setGameStartConfig } = useAppConfig();
  const { startRefusal, closeSession } = useGameSession();
  const { startRecordedGame } = useGameRecord();
  const { notify } = useNotify();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const failureBeforeStart = async (closesPrevious: boolean): Promise<string | null> => {
    if (closesPrevious) {
      const closed = await closeSession();
      if (!closed.success) {
        return `前の対局のエンジンを終了できませんでした（${closed.error}）。アプリを再起動してから始めてください。`;
      }
    }
    const refusal = await startRefusal();
    return refusal && REFUSAL_TEXT[refusal];
  };

  const remember = async (form: GameStartForm) => {
    const saved = await setGameStartConfig({
      game_start: memoryOf(form),
      save_dir_recent: rememberSaveDir(config?.save_dir_recent, form.folder),
    });
    if (saved.success) return;
    notify({
      presentation: "toast",
      tier: "warning",
      title: "対局の設定を保存できませんでした",
      body: `次に開いたときは前回の値が入りません（${saved.error}）。`,
    });
  };

  const notifyNotStarted = (body: string) =>
    notify({ presentation: "toast", tier: "danger", title: "対局を始められませんでした", body });

  const startGame = async (
    form: GameStartForm,
    { request, target }: RecordedStart,
    closesPrevious: boolean,
  ) => {
    setBusy(true);
    setFailure(null);

    const refused = await failureBeforeStart(closesPrevious);
    if (refused !== null) {
      setFailure(refused);
      setBusy(false);
      return;
    }

    await remember(form);
    closeModal({ skipReturn: true, also: { dock: "play" } });
    startRecordedGame(request, target).then(
      (later) => {
        if (later === null) return;
        const left =
          later.undiscardedPath === null
            ? ""
            : `作成した棋譜を削除できませんでした（${later.undiscardedPath}）。`;
        notifyNotStarted(`${REFUSAL_TEXT[later.refusal]}${left}`);
      },
      (error: unknown) =>
        notifyNotStarted(
          `記録先の棋譜を組めませんでした（${String(error)}）。棋譜は作成していません。`,
        ),
    );
  };

  return { busy, failure, startGame };
}
