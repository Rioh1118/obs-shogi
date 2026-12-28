import { useEffect, useMemo, useRef } from "react";
import { useEnginePresets } from "@/entities/engine-presets";
import type { NotifyAction, NotifyRequest } from "@/shared/lib/notification/types";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import {
  PRESETS_LOAD_FAILED,
  PRESETS_SAVE_NOTICES,
  presetsLoadNoticeView,
  type PresetsFileNoticeView,
  type PresetsNoticeAction,
} from "@/app/providers/bridges/presetsFileNotice";
import { useEngineSettingsAction } from "@/app/providers/bridges/useEngineSettingsAction";

const PRESETS_LOAD_NOTICE = "presets-load-notice";
const PRESETS_UNREADABLE = "presets-unreadable";
const PRESETS_SAVE_FAILURE = "presets-save-failure";
const PRESETS_LOAD_FAILURE = "presets-load-failure";

type NoticeActions = Record<PresetsNoticeAction, NotifyAction>;

function noticeRequest(
  view: PresetsFileNoticeView,
  dismissKey: string,
  actions: NoticeActions,
): NotifyRequest {
  if (view.presentation === "toast") {
    return {
      tier: view.tier,
      presentation: "toast",
      autoDismiss: true,
      title: view.title,
      body: view.body,
    };
  }
  return {
    tier: view.tier,
    presentation: "banner",
    dismissKey,
    title: view.title,
    body: view.body,
    actions: [actions[view.action]],
  };
}

export function PresetsFileBridge() {
  const { state, reload } = useEnginePresets();
  const { notify, dismissByKey } = useNotify();
  const openSettings = useEngineSettingsAction();

  const readAgain = useRef(reload);
  useEffect(() => {
    readAgain.current = reload;
  }, [reload]);
  const actions = useMemo<NoticeActions>(
    () => ({
      reload: { label: "もう一度読み込む", run: () => readAgain.current() },
      settings: openSettings,
    }),
    [openSettings],
  );

  const { loadNotice, loadSeq, unreadableCount, saveFailure, status } = state;

  useEffect(() => {
    if (!loadNotice) return;
    console.warn("[presets] 読み込みで起きたこと", loadNotice);
    notify(noticeRequest(presetsLoadNoticeView(loadNotice), PRESETS_LOAD_NOTICE, actions));
    return () => dismissByKey(PRESETS_LOAD_NOTICE);
  }, [loadNotice, loadSeq, actions, notify, dismissByKey]);

  useEffect(() => {
    if (status !== "error") return;
    notify(noticeRequest(PRESETS_LOAD_FAILED, PRESETS_LOAD_FAILURE, actions));
    return () => dismissByKey(PRESETS_LOAD_FAILURE);
  }, [status, actions, notify, dismissByKey]);

  useEffect(() => {
    if (unreadableCount === 0) return;
    notify({
      tier: "warning",
      presentation: "toast",
      dismissKey: PRESETS_UNREADABLE,
      title: `読めなかったプリセットが ${unreadableCount} 件あります`,
      body: "ファイルには残してあります。",
    });
    return () => dismissByKey(PRESETS_UNREADABLE);
  }, [unreadableCount, loadSeq, notify, dismissByKey]);

  useEffect(() => {
    if (!saveFailure) return;
    notify(noticeRequest(PRESETS_SAVE_NOTICES[saveFailure.kind], PRESETS_SAVE_FAILURE, actions));
    return () => dismissByKey(PRESETS_SAVE_FAILURE);
  }, [saveFailure, actions, notify, dismissByKey]);

  return null;
}
