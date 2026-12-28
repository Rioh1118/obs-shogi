import { useEffect, useRef } from "react";
import { engineFailureNoticeOf, useEngine } from "@/entities/engine";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { useEngineSettingsAction } from "@/app/providers/bridges/useEngineSettingsAction";

const ENGINE_FAILURE = "engine-failure";

const ENGINE_SLOW_START = "engine-slow-start";

export function EngineFailureBridge() {
  const { state, initialize, cancelStart, presetIncomplete, slowStart } = useEngine();
  const { notify, dismissByKey } = useNotify();
  const openSettings = useEngineSettingsAction();

  const startAgain = useRef(initialize);
  useEffect(() => {
    startAgain.current = initialize;
  }, [initialize]);
  const stopStarting = useRef(cancelStart);
  useEffect(() => {
    stopStarting.current = cancelStart;
  }, [cancelStart]);

  const notice = engineFailureNoticeOf({ ...state, presetIncomplete });
  const error = state.phase === "error" ? state.error : null;
  const tier = notice?.tier;
  const title = notice?.title;
  const body = notice?.body;
  const retry = notice?.retry;
  const startFailure = notice?.startFailure;

  useEffect(() => {
    if (!slowStart) return;
    notify({
      tier: "warning",
      presentation: "banner",
      dismissKey: ENGINE_SLOW_START,
      title: "エンジンの準備に時間が掛かっています",
      body:
        "評価関数の読み込みに時間が掛かるエンジンでは、このまま待てば使えるようになります。" +
        "中止するときは「起動を中止」を押してください。",
      actions: [{ label: "起動を中止", run: () => stopStarting.current() }, openSettings],
    });
    return () => dismissByKey(ENGINE_SLOW_START);
  }, [slowStart, openSettings, notify, dismissByKey]);

  useEffect(() => {
    if (!tier || !title || !body) return;
    if (error) console.error("[engine] 起動に失敗した", error.kind, error.message);

    const startAgainAction = {
      label: startFailure ? "もう一度起動" : "再起動",
      run: async () => {
        await startAgain.current();
      },
    };

    notify({
      tier,
      title,
      body,
      presentation: "banner",
      dismissKey: ENGINE_FAILURE,
      actions: retry ? [startAgainAction, openSettings] : [openSettings],
    });
    return () => dismissByKey(ENGINE_FAILURE);
  }, [tier, title, body, retry, startFailure, error, openSettings, notify, dismissByKey]);

  return null;
}
