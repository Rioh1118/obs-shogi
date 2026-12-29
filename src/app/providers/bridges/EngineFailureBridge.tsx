import { useEffect, useMemo } from "react";
import { engineFailureNoticeOf, useEngine } from "@/entities/engine";
import { useEngineSettingsAction } from "@/app/providers/bridges/useEngineSettingsAction";
import { useLatestCallback } from "@/app/providers/bridges/useLatestCallback";
import { useStandingNotice, type StandingNotice } from "@/app/providers/bridges/useStandingNotice";

function useSlowStartNotice(): StandingNotice | null {
  const { slowStart, cancelStart } = useEngine();
  const openSettings = useEngineSettingsAction();
  const stopStarting = useLatestCallback(cancelStart);

  return useMemo(() => {
    if (!slowStart) return null;
    return {
      tier: "warning",
      presentation: "banner",
      title: "エンジンの準備に時間が掛かっています",
      body:
        "評価関数の読み込みに時間が掛かるエンジンでは、このまま待てば使えるようになります。" +
        "中止するときは「起動を中止」を押してください。",
      actions: [{ label: "起動を中止", run: stopStarting }, openSettings],
    };
  }, [slowStart, openSettings, stopStarting]);
}

function useFailureNotice(): StandingNotice | null {
  const { state, presetIncomplete, initialize } = useEngine();
  const openSettings = useEngineSettingsAction();
  const startAgain = useLatestCallback(initialize);

  const failure = engineFailureNoticeOf({ ...state, presetIncomplete });
  const { tier, title, body, retry, startFailure } = failure ?? {};

  return useMemo(() => {
    if (!tier || !title || !body) return null;
    const retryAction = { label: startFailure ? "もう一度起動" : "再起動", run: startAgain };
    return {
      tier,
      presentation: "banner",
      title,
      body,
      actions: retry ? [retryAction, openSettings] : [openSettings],
    };
  }, [tier, title, body, retry, startFailure, openSettings, startAgain]);
}

export function EngineFailureBridge() {
  const { state } = useEngine();
  const error = state.phase === "error" ? state.error : null;

  useStandingNotice("engine-slow-start", useSlowStartNotice());
  useStandingNotice("engine-failure", useFailureNotice(), error);

  useEffect(() => {
    if (error) console.error("[engine] 起動に失敗した", error.kind, error.message);
  }, [error]);

  return null;
}
